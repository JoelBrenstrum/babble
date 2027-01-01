import type { TypicalWakeWindows } from '../stats/insights';
import { median } from '../stats/maths';
import { HOUR_MS, MINUTE_MS } from '../time/constants';

export const BEDTIME_FLEX_MS = 30 * MINUTE_MS;
export const WINDOW_STRETCH = 0.15;

const ROUND_TO_MS = 5 * MINUTE_MS;
const SHORTEST_NAP_MS = 20 * MINUTE_MS;
const SHORT_NAP_BY_MS = 10 * MINUTE_MS;
const MIN_LONGER_NAPS = 2;
const STALE_AFTER_MS = 3 * HOUR_MS;

export interface UsualSleep {
  wakeWindowMs: number;
  napMs: number;
  napLengths: readonly number[];
  windows?: TypicalWakeWindows | null;
}

export type SleepState = { kind: 'awake' | 'asleep'; since: number } | null;

export type BedtimeStepKind = 'asleep' | 'awake' | 'bedtime';

export interface ForecastStep {
  kind: BedtimeStepKind;
  at: number;
  ideal: number;
  late: boolean;
  shiftMs: number;
}

export interface Forecast {
  steps: ForecastStep[];
  untouched: ForecastStep[];
  landing: number;
  drift: number;
  likelyWake: number | null;
  wakeBy: number | null;
}

interface Leg {
  kind: 'awake' | 'asleep';
  order: number;
  ms: number;
  min: number;
  max: number;
}

const sum = (values: readonly number[]) => values.reduce((total, value) => total + value, 0);
const total = (legs: readonly Leg[]) => sum(legs.map((leg) => leg.ms));
const asleepMs = (legs: readonly Leg[]) => total(legs.filter((leg) => leg.kind === 'asleep'));
const napCount = (legs: readonly Leg[]) => legs.filter((leg) => leg.kind === 'asleep').length;

function roundAhead(at: number, now: number): number {
  return Math.max(now, Math.round(at / ROUND_TO_MS) * ROUND_TO_MS);
}

export function shortNapLimit(napsInDay: number): number {
  if (napsInDay >= 5) return 2;
  return napsInDay >= 3 ? 1 : 0;
}

export function wakeWindowFor(usual: UsualSleep, order: number, beforeBed: boolean): number {
  const own = usual.windows?.byOrder[order - 1] ?? usual.wakeWindowMs;
  return beforeBed ? (usual.windows?.beforeBed ?? own) : own;
}

export function wakeWindowsFor(usual: UsualSleep, naps: number): number[] {
  return Array.from({ length: naps + 1 }, (_, index) => wakeWindowFor(usual, index + 1, index === naps));
}

export function likelyWakeAt(since: number, now: number, usual: UsualSleep): number | null {
  const elapsed = now - since;
  const longer = usual.napLengths.filter((length) => length > elapsed);
  if (longer.length >= MIN_LONGER_NAPS) return since + median(longer)!;
  return usual.napLengths.length === 0 && elapsed < usual.napMs ? since + usual.napMs : null;
}

function legsAhead(
  state: NonNullable<SleepState>,
  naps: number,
  now: number,
  usual: UsualSleep,
  napsDone: number,
): Leg[] {
  const shortest = Math.min(usual.napMs, Math.max(SHORTEST_NAP_MS, usual.napMs / 2));
  const firstWindow = napsDone + (state.kind === 'awake' ? 1 : 2);
  const awake = (index: number): Leg => {
    const ms = wakeWindowFor(usual, firstWindow + index, index === naps);
    return { kind: 'awake', order: firstWindow + index, ms, min: ms, max: ms * (1 + WINDOW_STRETCH) };
  };
  const nap = (order: number): Leg => ({ kind: 'asleep', order, ms: usual.napMs, min: shortest, max: usual.napMs });
  const elapsed = now - state.since;
  const atLeast = (leg: Leg): Leg => ({
    ...leg,
    ms: Math.max(leg.ms, elapsed),
    min: Math.max(leg.min, elapsed),
    max: Math.max(leg.max, elapsed),
  });
  const rest = Array.from({ length: naps }, (_, index) => [nap(firstWindow + index), awake(index + 1)]).flat();
  if (state.kind === 'awake') return [atLeast(awake(0)), ...rest];
  const length = (likelyWakeAt(state.since, now, usual) ?? now) - state.since;
  const running = { ...nap(napsDone + 1), ms: length, min: Math.min(shortest, length), max: length };
  return [atLeast(running), awake(0), ...rest];
}

function cutNaps(
  legs: readonly Leg[],
  amount: number,
  usual: UsualSleep,
  running: boolean,
  napsSoFar: readonly number[],
): Leg[] {
  const limit = shortNapLimit(napsSoFar.length + napCount(legs));
  const short = new Set(
    napsSoFar.flatMap((length, index) => (length <= usual.napMs - SHORT_NAP_BY_MS ? [index + 1] : [])),
  );
  const order = legs.map((_, index) => index).filter((index) => legs[index]!.kind === 'asleep');
  order.sort((a, b) => (running && a === 0 ? -1 : running && b === 0 ? 1 : b - a));
  const result = [...legs];
  let left = amount;
  for (const index of order) {
    const leg = result[index]!;
    const mayBeShort = short.size < limit && !short.has(leg.order - 1) && !short.has(leg.order + 1);
    const min = mayBeShort ? leg.min : Math.max(leg.min, Math.min(leg.ms, usual.napMs));
    const cut = Math.min(left, leg.ms - min);
    result[index] = { ...leg, ms: leg.ms - cut };
    if (cut > 0 && leg.ms - cut < usual.napMs) short.add(leg.order);
    left -= cut;
  }
  return result;
}

function stretchWakeWindows(legs: readonly Leg[], amount: number): Leg[] {
  const result = [...legs];
  const room = (leg: Leg) => (leg.kind === 'asleep' ? 0 : leg.max - leg.ms);
  let left = amount;
  for (const _ of legs) {
    const open = result.map((_leg, index) => index).filter((index) => room(result[index]!) > 0);
    const weights = sum(open.map((index) => result[index]!.order));
    const share = left;
    for (const index of open) {
      const leg = result[index]!;
      const change = Math.min(room(leg), (share * leg.order) / weights);
      result[index] = { ...leg, ms: leg.ms + change };
      left -= change;
    }
  }
  return result;
}

export function stepsBackFromBedtime(input: UsualSleep & { bedtimeMs: number; nowMs: number }): ForecastStep[] {
  const { bedtimeMs, nowMs, wakeWindowMs, napMs, windows } = input;
  const step = (kind: BedtimeStepKind, at: number): ForecastStep => ({ kind, at, ideal: at, late: false, shiftMs: 0 });
  const steps = [step('bedtime', bedtimeMs)];
  if (wakeWindowMs + napMs <= 0) return steps;
  for (let at = bedtimeMs - (windows?.beforeBed ?? wakeWindowMs) - napMs; at > nowMs; at -= wakeWindowMs + napMs) {
    steps.unshift(step('asleep', at), step('awake', at + napMs));
  }
  return steps;
}

export function isStale(state: SleepState, now: number, usual: UsualSleep): boolean {
  return state === null || (state.kind === 'awake' && now - state.since > usual.wakeWindowMs + STALE_AFTER_MS);
}

export function forecastBedtime(
  state: NonNullable<SleepState>,
  now: number,
  target: number,
  usual: UsualSleep,
  napsSoFar: readonly number[] = [],
): Forecast {
  const running = state.kind === 'asleep';
  const landingOf = (legs: readonly Leg[]) => state.since + total(legs);
  const miss = (legs: readonly Leg[]) => Math.abs(landingOf(legs) - target);

  const days = [legsAhead(state, 0, now, usual, napsSoFar.length)];
  while (usual.wakeWindowMs + usual.napMs > 0 && landingOf(days.at(-1)!) < target) {
    days.push(legsAhead(state, days.length, now, usual, napsSoFar.length));
  }
  const natural = days.reduce((best, legs) => (miss(legs) < miss(best) ? legs : best));

  const bend = (legs: Leg[]): Leg[] => {
    const over = landingOf(legs) - target;
    if (Math.abs(over) <= BEDTIME_FLEX_MS) return legs;
    return over < 0
      ? stretchWakeWindows(legs, -over - BEDTIME_FLEX_MS)
      : cutNaps(legs, over - BEDTIME_FLEX_MS, usual, running, napsSoFar);
  };
  const option = (from: Leg[]) => {
    const legs = bend(from);
    const shifts = legs.map((leg, index) => leg.ms - from[index]!.ms);
    return {
      from,
      legs,
      missedBy: Math.round(Math.max(0, miss(legs) - BEDTIME_FLEX_MS) / MINUTE_MS),
      sleepLost: Math.max(0, asleepMs(natural) - asleepMs(legs)),
      change: sum(shifts.map(Math.abs)) + Math.abs(napCount(from) - napCount(natural)) * usual.napMs,
    };
  };
  const best =
    miss(natural) <= BEDTIME_FLEX_MS
      ? option(natural)
      : days
          .map(option)
          .reduce((a, b) =>
            (b.missedBy - a.missedBy || b.sleepLost - a.sleepLost || b.change - a.change) < 0 ? b : a,
          );

  const stepsFrom = (legs: readonly Leg[], usualLegs: readonly Leg[]): ForecastStep[] => {
    const usualNapAt = state.since + wakeWindowFor(usual, legs[0]!.order, legs.length === 1);
    let at = state.since;
    return legs.map((leg, index): ForecastStep => {
      at += leg.ms;
      const kind = leg.kind === 'asleep' ? 'awake' : index === legs.length - 1 ? 'bedtime' : 'asleep';
      const late =
        index === 0 && kind === 'asleep' && now - usualNapAt >= ROUND_TO_MS && roundAhead(at, now) - now < ROUND_TO_MS;
      return {
        kind,
        late,
        at: late ? usualNapAt : roundAhead(at, now),
        ideal: target - total(usualLegs.slice(index + 1)),
        shiftMs: leg.ms - usualLegs[index]!.ms,
      };
    });
  };
  const steps = stepsFrom(best.legs, best.from);
  const untouched = stepsFrom(natural, natural);
  const latestWake = target + BEDTIME_FLEX_MS - total(best.from.slice(1));
  const wakeBy = Math.floor(latestWake / ROUND_TO_MS) * ROUND_TO_MS;
  return {
    steps,
    untouched,
    landing: steps.at(-1)!.at,
    drift: untouched.at(-1)!.at,
    likelyWake: running ? likelyWakeAt(state.since, now, usual) : null,
    wakeBy: running && wakeBy > now ? wakeBy : null,
  };
}

export function morningRange(usualWake: number, target: number, usual: UsualSleep): { from: number; to: number } {
  const wakeFor = (naps: number) => target - sum(wakeWindowsFor(usual, naps)) - naps * usual.napMs;
  let ideal = wakeFor(0);
  for (let naps = 1; usual.wakeWindowMs + usual.napMs > 0 && ideal > usualWake; naps += 1) {
    const next = wakeFor(naps);
    if (Math.abs(next - usualWake) > Math.abs(ideal - usualWake)) break;
    ideal = next;
  }
  return { from: ideal - BEDTIME_FLEX_MS, to: ideal + BEDTIME_FLEX_MS };
}
