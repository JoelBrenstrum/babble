import { napTimeline } from '../events/sleep-stretches';
import type { BabyEvent } from '../events/types';
import { formatDuration } from '../format/duration';
import { DEFAULT_NIGHT_END_MINUTES, DEFAULT_NIGHT_START_MINUTES } from '../format/time-of-day';
import { ageInMonths } from '../growth/growth';
import { median } from '../stats/maths';
import { HOUR_MS, MINUTE_MS, MINUTES_PER_DAY } from '../time/constants';
import { dayKeyFor, formatTimeOfDay, localInstant, minutesOfDay, shiftDay } from '../time/local-time';
import { isWithinNight, type NightSettings } from '../time/night';
import { fractionOf, type TimeWindow } from '../time/windows';
import { priorsForAge } from './age-priors';
import { daySleeps, idealDay, isNightSleep, pairInOrder, sleepSpans, type DaySleeps } from './bedtime-day';
import {
  BEDTIME_FLEX_MS,
  forecastBedtime,
  isStale,
  morningRange,
  stepsBackFromBedtime,
  type BedtimeStepKind,
  type Forecast,
  type ForecastStep,
  type SleepState,
  type UsualSleep,
} from './bedtime-forecast';
import { learnRhythm } from './predict-day';
import type { PredictedItem, PredictionBaby } from './predicted-view';
import { isRoutineAge } from './wake-window';

const MIN_SAMPLES = 3;
const MIN_DAYS = 3;
const ROUND_TO_MS = 5 * MINUTE_MS;
const MORNING_LEAD_MS = 2 * HOUR_MS;
const LIE_IN_MS = 3 * HOUR_MS;
const LATE_EVENING_MS = 90 * MINUTE_MS;

export const DEFAULT_WIND_DOWN_MINUTES = 20;

export interface TypicalDay extends UsualSleep {
  morningMinutes: number;
  learned: boolean;
}

export interface BedtimeStep {
  kind: BedtimeStepKind;
  at: string;
  ideal: string | null;
  late: boolean;
}

export interface PastNap {
  startedAt: string;
  endedAt: string | null;
  asleepMs: number;
  ideal: { start: string; end: string } | null;
}

export interface PlannedDay {
  bedtime: string;
  woke: { at: string; ideal: string } | null;
  naps: PastNap[];
  bed: { at: string; ideal: string } | null;
  napCount: number;
  idealNapCount: number;
}

export interface BedtimePlan {
  phase: 'day' | 'night';
  wakeWindowMs: number;
  napMs: number;
  learned: boolean;
  bedtime: string;
  landing: string;
  drift: string;
  logged: boolean;
  napStartedAt: string | null;
  likelyWake: string | null;
  wakeBy: string | null;
  wakeFrom: string | null;
  steps: BedtimeStep[];
  windDownMs: number;
  day: PlannedDay | null;
}

export type BedtimeRowKind = 'nap' | 'up' | 'bed' | 'napping';

export interface BedtimePlanRow {
  kind: BedtimeRowKind;
  title: string;
  time: string;
  status: 'next' | 'late' | 'running' | null;
  tag: string | null;
  hint: string | null;
}

export interface PlannedBlock {
  kind: 'nap' | 'bed';
  late: boolean;
  startFrac: number;
  endFrac: number;
  text: string;
  label: string;
}

export interface BedtimePlanView {
  night: boolean;
  bedtimeLabel: string;
  bedtime: string;
  bedtimeRange: string;
  outlook: { offTarget: boolean; text: string };
  summary: { kind: BedtimeRowKind; late: boolean; title: string; sub: string };
  timeline: { late: boolean; title: string; sub: string };
  rows: BedtimePlanRow[];
  basis: string;
  typical: boolean;
  past: { title: string; rows: BedtimePlanRow[]; note: string | null } | null;
}

const iso = (ms: number) => new Date(ms).toISOString();

function rounded(ms: number): number {
  return Math.max(ROUND_TO_MS, Math.round(ms / ROUND_TO_MS) * ROUND_TO_MS);
}

function offsetFrom(minutes: number, reference: number): number {
  const half = MINUTES_PER_DAY / 2;
  return ((((minutes - reference + half) % MINUTES_PER_DAY) + MINUTES_PER_DAY) % MINUTES_PER_DAY) - half;
}

export function typicalDay(
  events: readonly BabyEvent[],
  now: Date,
  options: { timeZone: string; night: NightSettings; ageMonths: number | null },
): TypicalDay | null {
  const { timeZone, night } = options;
  const rhythm = learnRhythm(events, now, options);
  const atNight = (at: number) => isWithinNight(new Date(at), { timeZone, ...night });
  const priors = options.ageMonths === null ? null : priorsForAge(options.ageMonths);
  const wakeWindows = rhythm.wakeToSleep
    // A wake in the last hours of the night is the morning wake-up, which starts the first wake window.
    .filter((sample) => !(atNight(sample.at) && atNight(sample.at + MORNING_LEAD_MS)))
    .map((sample) => sample.value);
  const sleptAtNight = ({ at, value }: { at: number; value: number }) =>
    isNightSleep({ start: at, end: at + value }, atNight);
  const napSamples = rhythm.sleepLength.filter((sample) => !sleptAtNight(sample));
  const naps = napSamples.map((sample) => sample.value);
  const napDays = new Set(napSamples.map((sample) => dayKeyFor(iso(sample.at), timeZone, 0)));
  const mornings = new Map<string, number>();
  for (const sample of rhythm.sleepLength) {
    const end = new Date(sample.at + sample.value);
    const offset = offsetFrom(minutesOfDay(end, timeZone), night.nightEndMinutes);
    if (!sleptAtNight(sample) || offset * MINUTE_MS < -MORNING_LEAD_MS || offset * MINUTE_MS > LIE_IN_MS) continue;
    const day = dayKeyFor(end.toISOString(), timeZone, 0);
    mornings.set(day, Math.max(offset, mornings.get(day) ?? offset));
  }
  const learned = napDays.size >= MIN_DAYS && wakeWindows.length >= MIN_SAMPLES && naps.length >= MIN_SAMPLES;
  const wakeWindowMs = learned ? median(wakeWindows) : (priors?.wakeToSleep.mid ?? null);
  const napMs = learned ? median(naps) : (priors?.sleepLength.mid ?? null);
  if (wakeWindowMs === null || napMs === null) return null;
  const morningOffset = mornings.size >= MIN_SAMPLES ? median([...mornings.values()])! : 0;
  return {
    wakeWindowMs: rounded(wakeWindowMs),
    napMs: rounded(napMs),
    napLengths: learned ? naps : [],
    morningMinutes: night.nightEndMinutes + Math.round(morningOffset),
    learned,
  };
}

function sleepState(events: readonly BabyEvent[], now: Date): SleepState {
  let wokeAt: number | null = null;
  for (const event of events) {
    if (event.type !== 'sleep' || event.deletedAt) continue;
    const nap = napTimeline(event, now);
    if (event.endedAt === null && !nap.paused) return { kind: 'asleep', since: Date.parse(event.startedAt) };
    const end = event.endedAt ? Date.parse(event.endedAt) : nap.intervals.at(-1)!.end.getTime();
    if (end <= now.getTime()) wokeAt = Math.max(end, wokeAt ?? end);
  }
  return wokeAt === null ? null : { kind: 'awake', since: wokeAt };
}

const isoOrNull = (ms: number | null) => (ms === null ? null : iso(ms));
const toSteps = (steps: readonly ForecastStep[]): BedtimeStep[] =>
  steps.map((step) => ({ ...step, at: iso(step.at), ideal: iso(step.ideal) }));

export function planDay(
  state: SleepState,
  nowMs: number,
  bedtimeMs: number,
  usual: UsualSleep & { learned: boolean },
  windDownMinutes: number = DEFAULT_WIND_DOWN_MINUTES,
): BedtimePlan {
  const known = state !== null && !isStale(state, nowMs, usual) ? state : null;
  const forecast: Forecast = known
    ? forecastBedtime(known, nowMs, bedtimeMs, usual)
    : {
        steps: stepsBackFromBedtime({ bedtimeMs, nowMs, ...usual }),
        landing: bedtimeMs,
        drift: bedtimeMs,
        likelyWake: null,
        wakeBy: null,
      };
  return {
    phase: 'day',
    wakeWindowMs: usual.wakeWindowMs,
    napMs: usual.napMs,
    learned: usual.learned,
    bedtime: iso(bedtimeMs),
    landing: iso(forecast.landing),
    drift: iso(forecast.drift),
    logged: known !== null,
    napStartedAt: known?.kind === 'asleep' ? iso(known.since) : null,
    likelyWake: isoOrNull(forecast.likelyWake),
    wakeBy: isoOrNull(forecast.wakeBy),
    wakeFrom: null,
    steps: toSteps(forecast.steps),
    windDownMs: windDownMinutes * MINUTE_MS,
    day: null,
  };
}

export function planMorning(
  usualWakeMs: number,
  nowMs: number,
  bedtimeMs: number,
  usual: UsualSleep & { learned: boolean },
  windDownMinutes: number = DEFAULT_WIND_DOWN_MINUTES,
): BedtimePlan {
  const likely = Math.max(nowMs, rounded(usualWakeMs));
  const range = morningRange(likely, bedtimeMs, usual);
  const ideal = (range.from + range.to) / 2;
  const wake = Math.max(nowMs, likely > range.to ? ideal : likely);
  const day = planDay({ kind: 'awake', since: wake }, wake, bedtimeMs, usual, windDownMinutes);
  const drift = forecastBedtime({ kind: 'awake', since: likely }, likely, bedtimeMs, usual).drift;
  return {
    ...day,
    phase: 'night',
    drift: iso(drift),
    likelyWake: iso(likely),
    wakeFrom: iso(range.from),
    wakeBy: range.to > nowMs ? iso(range.to) : null,
    steps: [{ kind: 'awake', at: iso(wake), ideal: iso(ideal), late: false }, ...day.steps],
  };
}

export function withDay(
  plan: BedtimePlan,
  sleeps: DaySleeps,
  usualWakeMs: number,
  bedtimeMs: number,
  usual: UsualSleep,
): BedtimePlan {
  if (sleeps.woke === null && sleeps.bed === null && sleeps.naps.length === 0) return plan;
  const ideal = idealDay(usualWakeMs, bedtimeMs, usual);
  const ahead = plan.phase === 'night' ? [] : plan.steps.filter((step) => step.kind === 'asleep');
  const starts = [...sleeps.naps.map((nap) => nap.start), ...ahead.map((step) => Date.parse(step.at))];
  const slots = pairInOrder(
    starts,
    ideal.naps.map((nap) => nap.start),
  ).map((slot) => (slot === null ? null : ideal.naps[slot]!));

  let nap = sleeps.naps.length - 1;
  const steps = plan.steps.map((step): BedtimeStep => {
    if (plan.phase === 'night' || step.kind === 'bedtime') return step;
    if (step.kind === 'asleep') nap += 1;
    const slot = slots[nap];
    return { ...step, ideal: slot ? iso(step.kind === 'asleep' ? slot.start : slot.end) : null };
  });
  return {
    ...plan,
    steps,
    day: {
      bedtime: iso(bedtimeMs),
      woke: sleeps.woke === null ? null : { at: iso(sleeps.woke), ideal: iso(ideal.wake) },
      naps: sleeps.naps.map(({ start, end, asleepMs }, index) => {
        const slot = slots[index];
        return {
          startedAt: iso(start),
          endedAt: isoOrNull(end),
          asleepMs,
          ideal: slot ? { start: iso(slot.start), end: iso(slot.end) } : null,
        };
      }),
      bed: sleeps.bed === null ? null : { at: iso(sleeps.bed), ideal: iso(ideal.bed) },
      napCount: starts.length,
      idealNapCount: ideal.naps.length,
    },
  };
}

export function bedtimePlan(
  events: readonly BabyEvent[],
  now: Date,
  baby: PredictionBaby,
  windDownMinutes: number = DEFAULT_WIND_DOWN_MINUTES,
): BedtimePlan | null {
  const { timeZone } = baby;
  const night = baby.night ?? {
    nightStartMinutes: DEFAULT_NIGHT_START_MINUTES,
    nightEndMinutes: DEFAULT_NIGHT_END_MINUTES,
  };
  const ageMonths = baby.birthDate ? ageInMonths(baby.birthDate, now.toISOString(), timeZone) : null;
  if (!isRoutineAge(ageMonths)) return null;
  const usual = typicalDay(events, now, { timeZone, night, ageMonths });
  if (!usual) return null;
  const atNight = (at: number) => isWithinNight(new Date(at), { timeZone, ...night });
  const plan = planFrom(events, now, { timeZone, night, usual, atNight, windDownMinutes });

  const over = plan.phase === 'night';
  const planKey = dayKeyFor(plan.bedtime, timeZone, 0);
  const bedtimeMs = over
    ? localInstant(shiftDay(planKey, -1), night.nightStartMinutes, timeZone).getTime()
    : Date.parse(plan.bedtime);
  const bedKey = over ? shiftDay(planKey, -1) : planKey;
  const sameDay = localInstant(bedKey, night.nightEndMinutes, timeZone).getTime();
  const morningKey = sameDay < bedtimeMs ? bedKey : shiftDay(bedKey, -1);
  const morningMs = localInstant(morningKey, night.nightEndMinutes, timeZone).getTime();
  const sleeps = daySleeps(sleepSpans(events, now), { morningMs, bedtimeMs, isNight: atNight, over });
  const usualWakeMs = localInstant(morningKey, usual.morningMinutes, timeZone).getTime();
  return withDay(plan, sleeps, usualWakeMs, bedtimeMs, usual);
}

function planFrom(
  events: readonly BabyEvent[],
  now: Date,
  options: {
    timeZone: string;
    night: NightSettings;
    usual: TypicalDay;
    atNight: (at: number) => boolean;
    windDownMinutes: number;
  },
): BedtimePlan {
  const { timeZone, night, usual, atNight, windDownMinutes } = options;
  const nowMs = now.getTime();
  const todayKey = dayKeyFor(now.toISOString(), timeZone, 0);
  const nextAt = (minutes: number, after: number) => {
    const key = dayKeyFor(iso(after), timeZone, 0);
    const today = localInstant(key, minutes, timeZone).getTime();
    return today > after ? today : localInstant(shiftDay(key, 1), minutes, timeZone).getTime();
  };
  const startedTonight = localInstant(todayKey, night.nightStartMinutes, timeZone).getTime();
  const lastStart =
    startedTonight <= nowMs
      ? startedTonight
      : localInstant(shiftDay(todayKey, -1), night.nightStartMinutes, timeZone).getTime();
  const nextStart = nextAt(night.nightStartMinutes, nowMs);
  const nextEnd = nextAt(night.nightEndMinutes, nowMs);
  const state = sleepState(events, now);

  if (state?.kind === 'asleep') {
    const forTheNight = atNight(nowMs) || atNight(state.since) || state.since >= nextStart - BEDTIME_FLEX_MS;
    if (!forTheNight) return planDay(state, nowMs, nextStart, usual, windDownMinutes);
  } else if (!atNight(nowMs) || nextEnd - nowMs <= MORNING_LEAD_MS) {
    return planDay(state, nowMs, nextStart, usual, windDownMinutes);
  } else if (state && state.since <= lastStart && nowMs - lastStart < LATE_EVENING_MS) {
    return planDay(state, nowMs, lastStart, usual, windDownMinutes);
  }

  const sleepingIn = !atNight(nowMs) && nextStart - nowMs > BEDTIME_FLEX_MS;
  if (sleepingIn) return planMorning(nowMs, nowMs, nextStart, usual, windDownMinutes);
  const wakeMs = localInstant(dayKeyFor(iso(nextEnd), timeZone, 0), usual.morningMinutes, timeZone).getTime();
  const bedtimeMs = nextAt(night.nightStartMinutes, Math.max(wakeMs, nextEnd));
  return planMorning(wakeMs, nowMs, bedtimeMs, usual, windDownMinutes);
}

export function planHiddenUntil(plan: BedtimePlan, now: Date, timeZone: string, nightEndMinutes: number): string {
  const after = plan.phase === 'night' ? now.getTime() : Math.max(now.getTime(), Date.parse(plan.bedtime));
  const key = dayKeyFor(iso(after), timeZone, 0);
  const today = localInstant(key, nightEndMinutes, timeZone);
  return (today.getTime() > after ? today : localInstant(shiftDay(key, 1), nightEndMinutes, timeZone)).toISOString();
}

export function isPlanHidden(hiddenUntil: string | null | undefined, now: Date): boolean {
  return Boolean(hiddenUntil && Date.parse(hiddenUntil) > now.getTime());
}

const WIND_DOWN_LINGER_MS = 30 * MINUTE_MS;

export function windDownText(plan: BedtimePlan | null, now: Date, timeZone: string): string | null {
  const next = plan?.steps[0];
  if (!plan || !next || plan.phase === 'night' || !plan.logged || plan.windDownMs === 0) return null;
  if (next.kind !== 'bedtime') return null;
  const at = Date.parse(next.at);
  const nowMs = now.getTime();
  if (nowMs < at - plan.windDownMs || nowMs > at + WIND_DOWN_LINGER_MS) return null;
  return at > nowMs
    ? `Time to wind down · bed around ${formatTimeOfDay(next.at, timeZone)}`
    : 'Time to wind down · bed any time now';
}

const CHAIN_LIMIT = 4;
const IDEAL_SLACK_MS = 10 * MINUTE_MS;

const ROW_KINDS: Record<BedtimeStepKind, BedtimeRowKind> = { asleep: 'nap', awake: 'up', bedtime: 'bed' };
const ROW_TITLES: Record<BedtimeRowKind, string> = {
  nap: 'Asleep for a nap',
  up: 'Up from the nap',
  bed: 'Asleep for the night',
  napping: 'Napping now',
};
const SHORT_NAMES: Record<BedtimeStepKind, string> = { asleep: 'nap', awake: 'up', bedtime: 'bed' };

const isOff = (ms: number) => Math.abs(ms) >= IDEAL_SLACK_MS;
const short = (ms: number) => formatDuration(ms, { seconds: false });
const withoutPeriod = (time: string) => time.slice(0, -3);

export function bedtimePlanView(
  plan: BedtimePlan | null,
  now: Date,
  baby: { timeZone: string; name: string },
): BedtimePlanView | null {
  if (!plan) return null;
  const nowMs = now.getTime();
  const clock = (at: string) => formatTimeOfDay(at, baby.timeZone);
  const bare = (at: string) => withoutPeriod(clock(at));
  const night = plan.phase === 'night';
  const bedtimeMs = Date.parse(plan.bedtime);
  const bedtime = clock(plan.bedtime);
  const landing = clock(plan.landing);
  const drift = clock(plan.drift);
  const edge = (side: number) => iso(bedtimeMs + side * BEDTIME_FLEX_MS);
  const missedBy = (at: string) => Date.parse(at) - bedtimeMs;
  const misses = Math.abs(missedBy(plan.landing)) > BEDTIME_FLEX_MS;
  const drifts = Math.abs(missedBy(plan.drift)) > BEDTIME_FLEX_MS;
  const offTarget = misses || drifts;
  const localDay = (at: string) => dayKeyFor(at, baby.timeZone, 0);
  const tomorrow = localDay(plan.bedtime) > localDay(now.toISOString());
  const day = tomorrow ? 'tomorrow' : 'today';

  const outlook = misses
    ? `Bedtime looks ${missedBy(plan.landing) > 0 ? 'later' : 'earlier'} ${day}, around ${landing}`
    : drifts
      ? `Heading for bedtime around ${drift}. These times bring it back to around ${landing}`
      : `On track for bedtime around ${landing}`;

  const focus = plan.steps[0]!;
  const after = plan.steps.slice(1);
  const focusMs = Date.parse(focus.at);
  const anyTime = focusMs - nowMs < MINUTE_MS;
  const trimmedWake = focus.kind === 'awake' && plan.likelyWake !== null && focusMs < Date.parse(plan.likelyWake);

  const wakeHint = (): string | null => {
    if (trimmedWake) {
      return `Might sleep until ${clock(plan.likelyWake!)}. Up around ${clock(focus.at)} would keep bedtime near ${landing}`;
    }
    if (night && plan.wakeFrom && plan.wakeBy && focusMs >= Date.parse(plan.wakeFrom)) {
      return `Any time from ${clock(plan.wakeFrom)} to ${clock(plan.wakeBy)} suits bedtime around ${bedtime}`;
    }
    if (night || !plan.wakeBy) return null;
    return `Sleeping until ${clock(plan.wakeBy)} still fits bedtime by ${clock(edge(1))}`;
  };

  const hintFor = (step: BedtimeStep): string | null => {
    if (step.kind === 'awake') return wakeHint();
    if (step.late) return 'Later than usual, so the rest of the day has moved along';
    if (step.kind === 'asleep' || plan.windDownMs === 0) return null;
    const windDown = Date.parse(step.at) - plan.windDownMs;
    return windDown > nowMs ? `Wind down from around ${clock(iso(windDown))}` : 'Time to wind down';
  };

  const idealNote = (step: BedtimeStep): string | null =>
    step.ideal && isOff(Date.parse(step.at) - Date.parse(step.ideal)) ? `Ideal is ${clock(step.ideal)}` : null;

  const shortNapNote = (step: BedtimeStep, index: number): string | null => {
    const before = plan.steps[index - 1];
    if (step.kind !== 'awake' || !before || before.late) return null;
    const length = Date.parse(step.at) - Date.parse(before.at);
    return plan.napMs - length >= IDEAL_SLACK_MS ? `A shorter nap, about ${short(length)}` : null;
  };

  const rows: BedtimePlanRow[] = plan.steps.map((step, index) => {
    const kind = ROW_KINDS[step.kind];
    const away = Date.parse(step.at) - nowMs;
    const first = index === 0;
    return {
      kind,
      title:
        first && step.kind === 'awake'
          ? night
            ? 'Up for the day'
            : trimmedWake
              ? 'Up if you can'
              : 'Likely awake'
          : ROW_TITLES[kind],
      time: clock(step.at),
      status: step.late ? 'late' : first ? 'next' : null,
      tag: step.late ? `${short(-away)} past` : first ? (away < MINUTE_MS ? 'any time' : `in ${short(away)}`) : null,
      hint: [first ? hintFor(step) : shortNapNote(step, index), idealNote(step)].filter(Boolean).join(' · ') || null,
    };
  });
  if (plan.napStartedAt) {
    const nap = plan.day?.naps.at(-1);
    const ideal = nap?.ideal?.start;
    const startIsOff = ideal && isOff(Date.parse(nap.startedAt) - Date.parse(ideal));
    rows.unshift({
      kind: 'napping',
      title: ROW_TITLES.napping,
      time: short(Math.max(0, nowMs - Date.parse(plan.napStartedAt))),
      status: 'running',
      tag: null,
      hint: `Since ${clock(plan.napStartedAt)}${startIsOff ? ` · Ideal was ${clock(ideal)}` : ''}`,
    });
  }

  const titles: Record<BedtimeStepKind, string> = {
    asleep: anyTime ? 'Nap any time now' : `Nap around ${clock(focus.at)}`,
    awake: night
      ? `Up around ${clock(focus.at)}`
      : trimmedWake
        ? `Up around ${clock(focus.at)} if you can`
        : anyTime
          ? 'Likely to wake any time now'
          : `Likely awake around ${clock(focus.at)}`,
    bedtime: anyTime ? 'Bed any time now' : `Bed around ${clock(focus.at)}`,
  };
  const title = focus.late ? `Ready for a nap · usual time was ${clock(focus.at)}` : titles[focus.kind];
  const chain =
    after.length > CHAIN_LIMIT
      ? `${after.length - 1} more steps, then bed ${landing}`
      : after.map((step) => `${SHORT_NAMES[step.kind]} ${bare(step.at)}`).join(' · ');
  const shift = misses
    ? `Bedtime looks ${missedBy(plan.landing) > 0 ? 'later' : 'earlier'}, around ${landing}`
    : `Keeps bedtime near ${landing}, not ${drift}`;
  const sub = offTarget
    ? shift
    : night && plan.wakeFrom && plan.wakeBy
      ? `${bare(plan.wakeFrom)}–${clock(plan.wakeBy)} suits bedtime around ${bedtime}`
      : after.length === 0
        ? anyTime
          ? 'Last stretch before bed'
          : `Last stretch · ${short(focusMs - nowMs)} to go`
        : plan.learned
          ? chain
          : `Typical for this age · bed ${landing}`;

  const naps = plan.steps.filter((step) => step.kind === 'asleep').length;
  const verb = focus.kind === 'asleep' ? 'nap' : 'up';
  const timelineSub = misses
    ? `around ${landing}`
    : focus.late
      ? `usual time was ${clock(focus.at)} · bed around ${landing}`
      : !plan.learned
        ? `typical for this age · bed around ${landing}`
        : focus.kind === 'bedtime'
          ? `bed around ${landing}`
          : after.length > CHAIN_LIMIT
            ? `${naps} naps, then bed around ${landing}`
            : `${verb} around ${clock(focus.at)}, then bed around ${landing}`;
  const timelineTitle = misses
    ? `Bedtime looks ${missedBy(plan.landing) > 0 ? 'later' : 'earlier'}`
    : focus.late
      ? 'Ready for a nap'
      : 'Planned';

  const usual = `${short(plan.wakeWindowMs)} wake windows and ${short(plan.napMs)} naps`;
  return {
    night,
    bedtimeLabel: tomorrow ? 'Bedtime tomorrow' : 'Bedtime tonight',
    bedtime,
    bedtimeRange: `${bare(edge(-1))}–${clock(edge(1))} is fine too`,
    outlook: { offTarget, text: outlook },
    summary: { kind: ROW_KINDS[focus.kind], late: focus.late || offTarget, title, sub },
    timeline: { late: focus.late || offTarget, title: timelineTitle, sub: timelineSub },
    rows,
    basis: plan.learned
      ? `A guide, not a rule. Based on ${usual}, the usual over the last 7 days, and it moves as the day does.`
      : `Using typical times for this age: ${usual}. It switches to ${baby.name}'s own once a few days of sleep are logged.`,
    typical: !plan.learned,
    past: pastView(plan, now, baby.timeZone),
  };
}

function pastView(plan: BedtimePlan, now: Date, timeZone: string): BedtimePlanView['past'] {
  const { day } = plan;
  if (!day) return null;
  const clock = (at: string) => formatTimeOfDay(at, timeZone);
  const between = (start: string, end: string) => `${withoutPeriod(clock(start))}–${clock(end)}`;
  const gap = (from: string, to: string) => Date.parse(to) - Date.parse(from);
  const drift = (ideal: string, actual: string) => {
    const ms = gap(ideal, actual);
    return isOff(ms) ? `${short(Math.abs(ms))} ${ms > 0 ? 'late' : 'early'}` : 'on time';
  };
  const moment = (kind: BedtimeRowKind, title: string, { at, ideal }: { at: string; ideal: string }) => ({
    kind,
    title,
    time: clock(at),
    status: null,
    tag: drift(ideal, at),
    hint: `Ideal ${clock(ideal)}`,
  });

  const rows: BedtimePlanRow[] = day.naps.flatMap(({ startedAt, endedAt, asleepMs: slept, ideal }) => {
    if (!endedAt) return [];
    const extra = ideal ? slept - gap(ideal.start, ideal.end) : 0;
    const length = isOff(extra)
      ? `Slept ${short(slept)}, ${short(Math.abs(extra))} ${extra > 0 ? 'longer' : 'shorter'} than ideal`
      : `Slept ${short(slept)}`;
    return {
      kind: 'nap' as const,
      title: ideal ? 'Nap' : 'Extra nap',
      time: between(startedAt, endedAt),
      status: null,
      tag: ideal && drift(ideal.start, startedAt),
      hint: ideal ? `Ideal ${between(ideal.start, ideal.end)} · ${length}` : length,
    };
  });
  if (day.woke) rows.unshift(moment('up', 'Woke up', day.woke));
  if (day.bed) rows.push(moment('bed', ROW_TITLES.bed, day.bed));
  if (rows.length === 0) return null;

  const over = plan.phase === 'night';
  const today = dayKeyFor(day.bedtime, timeZone, 0) === dayKeyFor(now.toISOString(), timeZone, 0);
  const naps = (count: number) => `${count} ${count === 1 ? 'nap' : 'naps'}`;
  const differs = day.woke !== null && day.napCount !== day.idealNapCount;
  return {
    title: over ? `How ${today ? 'today' : 'yesterday'} went` : 'The day so far',
    rows,
    note: differs
      ? `${over ? `${naps(day.napCount)} in all` : `Looks like ${naps(day.napCount)} today`}. The ideal day has ${day.idealNapCount}.`
      : null,
  };
}

export function predictedBesidePlan(
  predicted: { sleep: PredictedItem[]; feeds: PredictedItem[] } | null,
  planned: readonly PlannedBlock[],
): { sleep: PredictedItem[]; feeds: PredictedItem[] } | null {
  return predicted && planned.length > 0 ? { ...predicted, sleep: [] } : predicted;
}

const NOW_SLACK = 0.001;

export function plannedTextShift(block: PlannedBlock, nowFrac: number | null): number | null {
  if (nowFrac === null || nowFrac < block.startFrac - NOW_SLACK || nowFrac >= block.endFrac) return null;
  return Math.max(0, nowFrac - block.startFrac) / (block.endFrac - block.startFrac);
}

interface PlannedSpan extends Omit<PlannedBlock, 'startFrac' | 'endFrac'> {
  start: number;
  end: number;
}

export function bedtimePlanBlocks(
  plan: BedtimePlan | null,
  window: TimeWindow,
  now: Date,
  timeZone: string,
): PlannedBlock[] {
  if (!plan || plan.phase === 'night') return [];
  const nowMs = now.getTime();
  const clock = (at: string) => formatTimeOfDay(at, timeZone);
  const bare = (at: string) => withoutPeriod(clock(at));
  const spans = plan.steps.flatMap((step, index): PlannedSpan[] => {
    const at = Date.parse(step.at);
    const nap = { kind: 'nap' as const, late: step.late };
    if (step.kind === 'bedtime') {
      const text = `Bed around ${clock(step.at)}`;
      return [
        {
          kind: 'bed',
          late: false,
          start: at,
          end: window.end.getTime(),
          text,
          label: `Planned bedtime ${clock(step.at)}`,
        },
      ];
    }
    const up = plan.steps[index + 1];
    if (step.kind === 'asleep' && up) {
      const end = Date.parse(up.at);
      return step.late
        ? [
            {
              ...nap,
              start: at,
              end,
              text: `${bare(step.at)} · ${short(nowMs - at)} past`,
              label: `Planned nap, due at ${clock(step.at)}`,
            },
          ]
        : [
            {
              ...nap,
              start: at,
              end,
              text: `${bare(step.at)}–${bare(up.at)}`,
              label: `Planned nap ${clock(step.at)}–${clock(up.at)}`,
            },
          ];
    }
    if (step.kind === 'awake' && index === 0 && !step.late) {
      return [
        {
          ...nap,
          start: nowMs,
          end: at,
          text: `Up around ${bare(step.at)}`,
          label: `Likely awake around ${clock(step.at)}`,
        },
      ];
    }
    return [];
  });
  return spans
    .filter((span) => span.end > window.start.getTime() && span.start < window.end.getTime())
    .map(({ start, end, ...block }) => ({
      ...block,
      startFrac: fractionOf(window, start),
      endFrac: fractionOf(window, end),
    }));
}
