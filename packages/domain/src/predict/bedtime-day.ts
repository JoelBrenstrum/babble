import { napTimeline } from '../events/sleep-stretches';
import type { BabyEvent } from '../events/types';
import { DAY_MS, MINUTE_MS } from '../time/constants';
import { BEDTIME_FLEX_MS, WINDOW_STRETCH, wakeWindowsFor, type UsualSleep } from './bedtime-forecast';

const SAME_NAP_GAP_MS = 15 * MINUTE_MS;
const FIVE_MINUTES_MS = 5 * MINUTE_MS;
const MAX_NAPS = 8;

const nearestFive = (ms: number) => Math.round(ms / FIVE_MINUTES_MS) * FIVE_MINUTES_MS;

export interface SleepSpan {
  start: number;
  end: number | null;
  asleepMs: number;
}

export interface DaySleeps {
  woke: number | null;
  naps: SleepSpan[];
  bed: number | null;
}

export interface IdealDay {
  wake: number;
  naps: { start: number; end: number }[];
  bed: number;
}

export function sleepSpans(events: readonly BabyEvent[], now: Date): SleepSpan[] {
  const spans = events
    .flatMap((event): SleepSpan[] => {
      if (event.type !== 'sleep' || event.deletedAt) return [];
      const { intervals, paused } = napTimeline(event, now);
      const running = event.endedAt === null && !paused;
      return [
        {
          start: Date.parse(event.startedAt),
          end: running ? null : intervals.at(-1)!.end.getTime(),
          asleepMs: intervals.reduce((total, { start, end }) => total + end.getTime() - start.getTime(), 0),
        },
      ];
    })
    .filter((span) => span.start <= now.getTime())
    .sort((a, b) => a.start - b.start);
  const merged: SleepSpan[] = [];
  for (const span of spans) {
    const previous = merged.at(-1);
    if (previous?.end && span.start - previous.end < SAME_NAP_GAP_MS) {
      previous.end = span.end && Math.max(previous.end, span.end);
      previous.asleepMs += span.asleepMs;
    } else merged.push({ ...span });
  }
  return merged;
}

export function daySleeps(
  spans: readonly SleepSpan[],
  day: { morningMs: number; bedtimeMs: number; isNight: (at: number) => boolean; over: boolean },
): DaySleeps {
  const { morningMs, bedtimeMs, isNight, over } = day;
  const lastNight = spans.filter(
    (span) =>
      span.start < morningMs && span.end !== null && span.end > bedtimeMs - DAY_MS && isNightSleep(span, isNight),
  );
  const today = spans.filter((span) => span.start >= morningMs && span.start < morningMs + DAY_MS);
  const bedIndex = over
    ? today.findIndex(
        (span) => span.end === null || span.start >= bedtimeMs - BEDTIME_FLEX_MS || isNightSleep(span, isNight),
      )
    : -1;
  return {
    woke: lastNight.length > 0 ? Math.max(...lastNight.map((span) => span.end!)) : null,
    naps: bedIndex === -1 ? today : today.slice(0, bedIndex),
    bed: today[bedIndex]?.start ?? null,
  };
}

export function isNightSleep({ start, end }: Omit<SleepSpan, 'asleepMs'>, isNight: (at: number) => boolean): boolean {
  return isNight(start) || (end !== null && isNight((start + end) / 2));
}

export function idealDay(usualWake: number, bedtimeMs: number, usual: UsualSleep): IdealDay {
  const { wakeWindowMs, napMs } = usual;
  const option = (count: number) => {
    const windows = wakeWindowsFor(usual, count);
    const awake = windows.reduce((total, ms) => total + ms, 0);
    const even = (bedtimeMs - usualWake - count * napMs) / awake;
    const scale = Math.min(1 + WINDOW_STRETCH, Math.max(1, even));
    return { windows: windows.map((ms) => ms * scale), scale, wake: bedtimeMs - count * napMs - awake * scale };
  };
  const fit = ({ scale, wake }: ReturnType<typeof option>) =>
    Math.abs(wake - usualWake) + wakeWindowMs * Math.abs(Math.log(scale));
  let best = option(0);
  for (let count = 1; count <= MAX_NAPS; count += 1) {
    const next = option(count);
    if (fit(next) < fit(best)) best = next;
  }
  let at = best.wake;
  const naps = best.windows.slice(0, -1).map((window) => {
    const start = nearestFive(at + window);
    at += window + napMs;
    return { start, end: start + napMs };
  });
  return { wake: nearestFive(best.wake), naps, bed: bedtimeMs };
}

// Keeps the order and leaves out whichever entries of the longer list fit worst, so one extra or skipped nap doesn't
// shift every comparison after it.
export function pairInOrder(times: readonly number[], slots: readonly number[]): (number | null)[] {
  if (times.length > slots.length) {
    const pairs: (number | null)[] = times.map(() => null);
    pairInOrder(slots, times).forEach((time, slot) => {
      if (time !== null) pairs[time] = slot;
    });
    return pairs;
  }
  let best = Array.from({ length: slots.length + 1 }, () => ({ cost: 0, picks: [] as number[] }));
  times.forEach((time, index) => {
    const next = Array.from({ length: slots.length + 1 }, () => ({ cost: Infinity, picks: [] as number[] }));
    for (let used = index + 1; used <= slots.length; used += 1) {
      const before = best[used - 1]!;
      const cost = before.cost + Math.abs(time - slots[used - 1]!);
      next[used] = cost < next[used - 1]!.cost ? { cost, picks: [...before.picks, used - 1] } : next[used - 1]!;
    }
    best = next;
  });
  return best[slots.length]!.picks;
}
