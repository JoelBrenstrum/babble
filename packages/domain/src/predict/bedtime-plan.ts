import { napTimeline } from '../events/sleep-stretches';
import type { BabyEvent } from '../events/types';
import { formatDuration } from '../format/duration';
import { DEFAULT_NIGHT_END_MINUTES, DEFAULT_NIGHT_START_MINUTES } from '../format/time-of-day';
import { ageInMonths } from '../growth/growth';
import { median } from '../stats/maths';
import { HOUR_MS, MINUTE_MS } from '../time/constants';
import { dayKeyFor, formatTimeOfDay, localInstant, shiftDay } from '../time/local-time';
import { isWithinNight, type NightSettings } from '../time/night';
import { fractionOf, type TimeWindow } from '../time/windows';
import { priorsForAge } from './age-priors';
import { learnRhythm } from './predict-day';
import type { PredictedItem, PredictionBaby } from './predicted-view';
import { isRoutineAge } from './wake-window';

const MIN_SAMPLES = 3;
const ROUND_TO_MS = 5 * MINUTE_MS;
const MORNING_LEAD_MS = 2 * HOUR_MS;

export interface TypicalDay {
  wakeWindowMs: number;
  napMs: number;
  learned: boolean;
}

export type BedtimeStepKind = 'asleep' | 'awake' | 'bedtime';

export interface BedtimeStep {
  kind: BedtimeStepKind;
  at: string;
  late: boolean;
}

export interface BedtimePlan extends TypicalDay {
  bedtime: string;
  napStartedAt: string | null;
  steps: BedtimeStep[];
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
  bedtime: string;
  summary: { kind: BedtimeRowKind; late: boolean; title: string; sub: string };
  timeline: { late: boolean; title: string; sub: string };
  rows: BedtimePlanRow[];
  basis: string;
  typical: boolean;
}

function rounded(ms: number): number {
  return Math.max(ROUND_TO_MS, Math.round(ms / ROUND_TO_MS) * ROUND_TO_MS);
}

export function typicalDay(
  events: readonly BabyEvent[],
  now: Date,
  options: { timeZone: string; night: NightSettings; ageMonths: number | null },
): TypicalDay | null {
  const rhythm = learnRhythm(events, now, options);
  const atNight = (at: number) => isWithinNight(new Date(at), { timeZone: options.timeZone, ...options.night });
  const priors = options.ageMonths === null ? null : priorsForAge(options.ageMonths);
  const wakeWindows = rhythm.wakeToSleep
    // A wake in the last hours of the night is the morning wake-up, which starts the first wake window.
    .filter((sample) => !(atNight(sample.at) && atNight(sample.at + MORNING_LEAD_MS)))
    .map((sample) => sample.value);
  const naps = rhythm.sleepLength
    .filter((sample) => !atNight(sample.at) && !atNight(sample.at + sample.value / 2))
    .map((sample) => sample.value);
  const learned = wakeWindows.length >= MIN_SAMPLES && naps.length >= MIN_SAMPLES;
  const wakeWindowMs = learned ? median(wakeWindows) : (priors?.wakeToSleep.mid ?? null);
  const napMs = learned ? median(naps) : (priors?.sleepLength.mid ?? null);
  if (wakeWindowMs === null || napMs === null) return null;
  return { wakeWindowMs: rounded(wakeWindowMs), napMs: rounded(napMs), learned };
}

export function stepsBackFromBedtime(input: {
  bedtimeMs: number;
  nowMs: number;
  asleep: boolean;
  wakeWindowMs: number;
  napMs: number;
}): BedtimeStep[] {
  const { bedtimeMs, nowMs, asleep, wakeWindowMs, napMs } = input;
  const chain: { kind: BedtimeStepKind; at: number }[] = [{ kind: 'bedtime', at: bedtimeMs }];
  const shortest = Math.min(wakeWindowMs, napMs);
  const limit = shortest > 0 ? Math.ceil((bedtimeMs - nowMs) / shortest) + 1 : 1;
  while (chain[0]!.at > nowMs && chain.length < limit) {
    const next = chain[0]!;
    chain.unshift(
      next.kind === 'awake' ? { kind: 'asleep', at: next.at - napMs } : { kind: 'awake', at: next.at - wakeWindowMs },
    );
  }
  const step = (entry: { kind: BedtimeStepKind; at: number }, late: boolean): BedtimeStep => ({
    kind: entry.kind,
    at: new Date(entry.at).toISOString(),
    late,
  });
  const ahead = chain.filter((entry) => entry.at > nowMs);
  const missed = chain[0]!.at <= nowMs ? chain[0] : undefined;
  const shouldBeAsleep = missed?.kind === 'asleep';
  const behind = missed && missed.kind !== 'bedtime' && shouldBeAsleep !== asleep;
  return [...(behind ? [step(missed, true)] : []), ...ahead.map((entry) => step(entry, false))];
}

export function bedtimePlan(events: readonly BabyEvent[], now: Date, baby: PredictionBaby): BedtimePlan | null {
  const night = baby.night ?? {
    nightStartMinutes: DEFAULT_NIGHT_START_MINUTES,
    nightEndMinutes: DEFAULT_NIGHT_END_MINUTES,
  };
  if (isWithinNight(now, { timeZone: baby.timeZone, ...night })) return null;
  const ageMonths = baby.birthDate ? ageInMonths(baby.birthDate, now.toISOString(), baby.timeZone) : null;
  if (!isRoutineAge(ageMonths)) return null;
  const usual = typicalDay(events, now, { timeZone: baby.timeZone, night, ageMonths });
  if (!usual) return null;

  const todayKey = dayKeyFor(now.toISOString(), baby.timeZone, 0);
  const nightStart = (dayKey: string) => localInstant(dayKey, night.nightStartMinutes, baby.timeZone).getTime();
  const bedtimeMs = nightStart(todayKey) > now.getTime() ? nightStart(todayKey) : nightStart(shiftDay(todayKey, 1));
  const open = events.find((event) => event.type === 'sleep' && event.endedAt === null && !event.deletedAt);
  const nap = open?.type === 'sleep' && !napTimeline(open, now).paused ? open : null;
  return {
    ...usual,
    bedtime: new Date(bedtimeMs).toISOString(),
    napStartedAt: nap?.startedAt ?? null,
    steps: stepsBackFromBedtime({ bedtimeMs, nowMs: now.getTime(), asleep: nap !== null, ...usual }),
  };
}

const SETTLE_LEAD_MS = 20 * MINUTE_MS;
const BEDTIME_ROUTINE_LEAD_MS = 30 * MINUTE_MS;
const WORTHWHILE_NAP_MS = 15 * MINUTE_MS;
const CHAIN_LIMIT = 4;

const ROW_KINDS: Record<BedtimeStepKind, BedtimeRowKind> = { asleep: 'nap', awake: 'up', bedtime: 'bed' };
const ROW_TITLES: Record<BedtimeRowKind, string> = {
  nap: 'Asleep for a nap',
  up: 'Up from the nap',
  bed: 'Asleep for the night',
  napping: 'Napping now',
};
const SHORT_NAMES: Record<BedtimeStepKind, string> = { asleep: 'nap', awake: 'up', bedtime: 'bed' };

const short = (ms: number) => formatDuration(ms, { seconds: false });
const withoutPeriod = (time: string) => time.slice(0, -3);

export function bedtimePlanView(
  plan: BedtimePlan | null,
  now: Date,
  baby: { timeZone: string; name: string },
): BedtimePlanView | null {
  if (!plan) return null;
  const nowMs = now.getTime();
  const clock = (iso: string) => formatTimeOfDay(iso, baby.timeZone);
  const bare = (iso: string) => withoutPeriod(clock(iso));
  const around = (ms: number, lead: number, action: string) =>
    ms - lead > nowMs ? `${action} around ${clock(new Date(ms - lead).toISOString())}` : `${action} now`;
  const bedtime = clock(plan.bedtime);
  const focus = plan.steps[0]!;
  const after = plan.steps.slice(1);

  const hintFor = (step: BedtimeStep): string | null => {
    const at = Date.parse(step.at);
    if (step.late && step.kind === 'asleep') {
      const up = after[0];
      const left = up ? Date.parse(up.at) - nowMs : 0;
      return up && left >= WORTHWHILE_NAP_MS
        ? `A ${short(left)} nap still has ${baby.name} up by ${clock(up.at)}`
        : null;
    }
    if (step.late) return `Wake ${baby.name} to keep bedtime at ${bedtime}`;
    if (step.kind === 'asleep') return around(at, SETTLE_LEAD_MS, 'Start settling');
    if (step.kind === 'bedtime') return around(at, BEDTIME_ROUTINE_LEAD_MS, 'Start the bedtime routine');
    return plan.napStartedAt ? `Wake ${baby.name} if still asleep` : null;
  };

  const rows: BedtimePlanRow[] = plan.steps.map((step, index) => {
    const kind = ROW_KINDS[step.kind];
    const away = Date.parse(step.at) - nowMs;
    const first = index === 0;
    return {
      kind,
      title: ROW_TITLES[kind],
      time: clock(step.at),
      status: step.late ? 'late' : first ? 'next' : null,
      tag: step.late ? `${short(-away)} past` : first ? (away < MINUTE_MS ? 'now' : `in ${short(away)}`) : null,
      hint: first ? hintFor(step) : null,
    };
  });
  if (plan.napStartedAt) {
    rows.unshift({
      kind: 'napping',
      title: ROW_TITLES.napping,
      time: short(Math.max(0, nowMs - Date.parse(plan.napStartedAt))),
      status: 'running',
      tag: null,
      hint: `Since ${clock(plan.napStartedAt)}`,
    });
  }

  const summaryTitle = focus.late
    ? focus.kind === 'asleep'
      ? `Nap overdue · aim was ${clock(focus.at)}`
      : `Nap running long · up was ${clock(focus.at)}`
    : `${focus.kind === 'asleep' ? 'Nap' : focus.kind === 'awake' ? 'Up' : 'Bed'} by ${clock(focus.at)}`;
  const chain =
    after.length > CHAIN_LIMIT
      ? `${after.length - 1} more steps, then bed ${bedtime}`
      : after.map((step) => `${SHORT_NAMES[step.kind]} ${bare(step.at)}`).join(' · ');
  const summarySub =
    (focus.late ? hintFor(focus) : null) ??
    (after.length === 0
      ? `Last stretch · ${short(Math.max(0, Date.parse(focus.at) - nowMs))} to go`
      : plan.learned
        ? chain
        : `Typical for this age · bed ${bedtime}`);

  const naps = plan.steps.filter((step) => step.kind === 'asleep').length;
  const timelineSub = focus.late
    ? `${focus.kind === 'asleep' ? 'aim' : 'up'} was ${clock(focus.at)} · bed still ${bedtime}`
    : !plan.learned
      ? `typical for this age · bed by ${bedtime}`
      : focus.kind === 'bedtime'
        ? `bed by ${bedtime}`
        : after.length > CHAIN_LIMIT
          ? `${naps} naps, then bed by ${bedtime}`
          : `${focus.kind === 'asleep' ? 'nap' : 'up'} by ${clock(focus.at)}, then bed by ${bedtime}`;

  const usual = `${short(plan.wakeWindowMs)} wake windows and ${short(plan.napMs)} naps`;
  return {
    bedtime,
    summary: { kind: ROW_KINDS[focus.kind], late: focus.late, title: summaryTitle, sub: summarySub },
    timeline: {
      late: focus.late,
      title: !focus.late ? 'Planned' : focus.kind === 'asleep' ? 'Nap overdue' : 'Nap running long',
      sub: timelineSub,
    },
    rows,
    basis: plan.learned
      ? `${usual}, the usual over the last 7 days.`
      : `Using typical times for this age: ${usual}. It switches to ${baby.name}'s own once a few days of sleep are logged.`,
    typical: !plan.learned,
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
  if (!plan) return [];
  const nowMs = now.getTime();
  const clock = (iso: string) => formatTimeOfDay(iso, timeZone);
  const bare = (iso: string) => withoutPeriod(clock(iso));
  const spans = plan.steps.flatMap((step, index): PlannedSpan[] => {
    const at = Date.parse(step.at);
    const nap = { kind: 'nap' as const, late: step.late };
    if (step.kind === 'bedtime') {
      const text = `Bed by ${clock(step.at)}`;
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
          text: `Up by ${bare(step.at)}`,
          label: `Planned wake-up by ${clock(step.at)}`,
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
