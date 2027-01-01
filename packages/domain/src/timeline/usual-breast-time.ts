import { summariseDay } from '../events/day-summary';
import type { BabyEvent } from '../events/types';
import { mean } from '../stats/maths';
import { MINUTE_MS } from '../time/constants';
import { dayWindow, lastDays, shiftDay } from '../time/local-time';
import type { TimeWindow } from '../time/windows';
import { breastFeedUntil, breastMs, sameTimeDaysAgo } from './day-comparison';
import { bucketByDay } from './day-layout';
import type { TimelineBaby } from './timeline-model';

const USUAL_DAYS = 7;
const MIN_USUAL_DAYS = 3;

export interface UsualBreastTime {
  ms: number;
  days: number;
}

export function usualBreastTimeWindow(todayKey: string, baby: TimelineBaby): TimeWindow {
  return {
    start: dayWindow(shiftDay(todayKey, -USUAL_DAYS), baby.timezone, baby.day_start_minutes).start,
    end: dayWindow(todayKey, baby.timezone, baby.day_start_minutes).start,
  };
}

export function usualBreastTime(input: {
  events: readonly BabyEvent[];
  todayKey: string;
  baby: TimelineBaby;
  now: Date;
}): UsualBreastTime | null {
  const { events, todayKey, baby, now } = input;
  const keys = lastDays(shiftDay(todayKey, -1), USUAL_DAYS);
  const totals = bucketByDay(events, keys, baby.timezone, baby.day_start_minutes, now).flatMap((day, index) => {
    if (breastMs(summariseDay(day.events, day.window)) === 0) return [];
    const cutoff = sameTimeDaysAgo(USUAL_DAYS - index, todayKey, baby, now);
    const soFar = day.events.map((event) => breastFeedUntil(event, cutoff));
    return [breastMs(summariseDay(soFar, { start: day.window.start, end: cutoff }))];
  });
  if (totals.length < MIN_USUAL_DAYS) return null;
  const ms = mean(totals, (total) => total) ?? 0;
  return ms >= MINUTE_MS ? { ms, days: totals.length } : null;
}
