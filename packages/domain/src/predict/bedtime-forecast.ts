import { median } from '../stats/maths';
import { HOUR_MS, MINUTE_MS } from '../time/constants';

export const BEDTIME_FLEX_MS = 30 * MINUTE_MS;
export const WINDOW_GIVE = 0.15;

const ROUND_TO_MS = 5 * MINUTE_MS;
const SHORTEST_NAP_MS = 20 * MINUTE_MS;
const MIN_LONGER_NAPS = 2;
const STALE_AFTER_MS = 3 * HOUR_MS;

export interface UsualSleep {
  wakeWindowMs: number;
  napMs: number;
  napLengths: readonly number[];
}

export type SleepState = { kind: 'awake' | 'asleep'; since: number } | null;

export type BedtimeStepKind = 'asleep' | 'awake' | 'bedtime';

export interface ForecastStep {
  kind: BedtimeStepKind;
  at: number;
  ideal: number;
  late: boolean;
}

export interface Forecast {
  steps: ForecastStep[];
  landing: number;
  drift: number;
  likelyWake: number | null;
  wakeBy: number | null;
}

interface Leg {
  kind: 'awake' | 'asleep';
  ms: number;
  min: number;
  max: number;
}

const total = (legs: readonly Leg[]) => legs.reduce((sum, leg) => sum + leg.ms, 0);
const outsideFlex = (landing: number, target: number) => Math.max(0, Math.abs(landing - target) - BEDTIME_FLEX_MS);

function roundAhead(at: number, now: number): number {
  return Math.max(now, Math.round(at / ROUND_TO_MS) * ROUND_TO_MS);
}

export function likelyWakeAt(since: number, now: number, usual: UsualSleep): number | null {
  const elapsed = now - since;
  const longer = usual.napLengths.filter((length) => length > elapsed);
  if (longer.length >= MIN_LONGER_NAPS) return since + median(longer)!;
  return usual.napLengths.length === 0 && elapsed < usual.napMs ? since + usual.napMs : null;
}

function legsAhead(state: NonNullable<SleepState>, naps: number, now: number, usual: UsualSleep): Leg[] {
  const shortest = Math.min(usual.napMs, Math.max(SHORTEST_NAP_MS, usual.napMs / 2));
  const awake: Leg = {
    kind: 'awake',
    ms: usual.wakeWindowMs,
    min: usual.wakeWindowMs * (1 - WINDOW_GIVE),
    max: usual.wakeWindowMs * (1 + WINDOW_GIVE),
  };
  const asleep: Leg = { kind: 'asleep', ms: usual.napMs, min: shortest, max: usual.napMs };
  const elapsed = now - state.since;
  const atLeast = (leg: Leg): Leg => ({
    ...leg,
    ms: Math.max(leg.ms, elapsed),
    min: Math.max(leg.min, elapsed),
    max: Math.max(leg.max, elapsed),
  });
  const rest = Array.from({ length: naps }, () => [asleep, awake]).flat();
  if (state.kind === 'awake') return [atLeast(awake), ...rest];
  const length = (likelyWakeAt(state.since, now, usual) ?? now) - state.since;
  return [atLeast({ kind: 'asleep', ms: length, min: Math.min(shortest, length), max: length }), awake, ...rest];
}

function cutNaps(legs: readonly Leg[], amount: number, running: boolean): Leg[] {
  const order = legs.map((_, index) => index).filter((index) => legs[index]!.kind === 'asleep');
  order.sort((a, b) => (running && a === 0 ? -1 : running && b === 0 ? 1 : b - a));
  const result = [...legs];
  let left = amount;
  for (const index of order) {
    const leg = result[index]!;
    const cut = Math.min(left, leg.ms - leg.min);
    result[index] = { ...leg, ms: leg.ms - cut };
    left -= cut;
  }
  return result;
}

function bendWakeWindows(legs: readonly Leg[], amount: number): Leg[] {
  const room = (leg: Leg) => (leg.kind === 'asleep' ? 0 : amount > 0 ? leg.max - leg.ms : leg.ms - leg.min);
  const available = legs.reduce((sum, leg) => sum + room(leg), 0);
  if (available === 0) return [...legs];
  const share = Math.sign(amount) * Math.min(1, Math.abs(amount) / available);
  return legs.map((leg) => ({ ...leg, ms: leg.ms + room(leg) * share }));
}

function bendTowards(legs: readonly Leg[], start: number, target: number, running: boolean): Leg[] {
  const over = start + total(legs) - target;
  if (Math.abs(over) <= BEDTIME_FLEX_MS) return [...legs];
  if (over < 0) return bendWakeWindows(legs, -over);
  const cut = cutNaps(legs, over, running);
  const stillOver = start + total(cut) - target - BEDTIME_FLEX_MS;
  return stillOver > 0 ? bendWakeWindows(cut, -stillOver) : cut;
}

export function stepsBackFromBedtime(input: {
  bedtimeMs: number;
  nowMs: number;
  wakeWindowMs: number;
  napMs: number;
}): ForecastStep[] {
  const { bedtimeMs, nowMs, wakeWindowMs, napMs } = input;
  const step = (kind: BedtimeStepKind, at: number): ForecastStep => ({ kind, at, ideal: at, late: false });
  const steps = [step('bedtime', bedtimeMs)];
  if (wakeWindowMs + napMs <= 0) return steps;
  for (let at = bedtimeMs - wakeWindowMs - napMs; at > nowMs; at -= wakeWindowMs + napMs) {
    steps.unshift(step('asleep', at), step('awake', at + napMs));
  }
  return steps;
}

function idealAt(stepsToBed: number, target: number, usual: UsualSleep): number {
  const naps = Math.floor(stepsToBed / 2);
  return target - naps * (usual.wakeWindowMs + usual.napMs) - (stepsToBed % 2) * usual.wakeWindowMs;
}

export function isStale(state: SleepState, now: number, usual: UsualSleep): boolean {
  return state === null || (state.kind === 'awake' && now - state.since > usual.wakeWindowMs + STALE_AFTER_MS);
}

export function forecastBedtime(
  state: NonNullable<SleepState>,
  now: number,
  target: number,
  usual: UsualSleep,
): Forecast {
  const running = state.kind === 'asleep';
  const option = (naps: number) => {
    const natural = legsAhead(state, naps, now, usual);
    const legs = bendTowards(natural, state.since, target, running);
    const drift = state.since + total(natural);
    return { natural, legs, drift, missedBy: outsideFlex(state.since + total(legs), target) };
  };
  let best = option(0);
  for (let naps = 1; usual.wakeWindowMs + usual.napMs > 0; naps += 1) {
    const next = option(naps);
    const closer =
      next.missedBy < best.missedBy ||
      (next.missedBy === best.missedBy && Math.abs(next.drift - target) < Math.abs(best.drift - target));
    if (closer) best = next;
    if (next.drift >= target) break;
  }

  const { legs, natural, drift } = best;
  const usualNapAt = state.since + usual.wakeWindowMs;
  let at = state.since;
  const steps = legs.map((leg, index): ForecastStep => {
    at += leg.ms;
    const kind = leg.kind === 'asleep' ? 'awake' : index === legs.length - 1 ? 'bedtime' : 'asleep';
    const late = index === 0 && kind === 'asleep' && now - usualNapAt >= ROUND_TO_MS;
    return {
      kind,
      late,
      at: late ? usualNapAt : roundAhead(at, now),
      ideal: idealAt(legs.length - 1 - index, target, usual),
    };
  });
  const latestWake = target + BEDTIME_FLEX_MS - total(natural.slice(1));
  const wakeBy = Math.floor(latestWake / ROUND_TO_MS) * ROUND_TO_MS;
  return {
    steps,
    landing: steps.at(-1)!.at,
    drift: roundAhead(drift, now),
    likelyWake: running ? likelyWakeAt(state.since, now, usual) : null,
    wakeBy: running && wakeBy > now ? wakeBy : null,
  };
}

export function morningRange(
  usualWake: number,
  target: number,
  usual: Pick<UsualSleep, 'wakeWindowMs' | 'napMs'>,
): { from: number; to: number } {
  const cycle = usual.wakeWindowMs + usual.napMs;
  const daytime = target - usualWake - usual.wakeWindowMs;
  const naps = cycle > 0 ? Math.max(0, Math.round(daytime / cycle)) : 0;
  const ideal = target - usual.wakeWindowMs - naps * cycle;
  return { from: ideal - BEDTIME_FLEX_MS, to: ideal + BEDTIME_FLEX_MS };
}
