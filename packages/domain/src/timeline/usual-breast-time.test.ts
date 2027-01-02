import { describe, expect, it } from 'vitest';
import { makeEvent } from '../events/test-events';
import { shiftLocalDays } from '../time/local-time';
import { usualBreastTime, usualBreastTimeWindow } from './usual-breast-time';

const baby = { timezone: 'Pacific/Auckland', day_start_minutes: 420, birth_date: '2026-09-01' };
const todayKey = '2026-10-20';
const now = new Date('2026-10-20T03:00:00Z');

const feed = (daysAgo: number, minutesBeforeNow: number, minutes: number) => {
  const startedAt = new Date(
    Date.parse(shiftLocalDays(now.toISOString(), -daysAgo, baby.timezone)) - minutesBeforeNow * 60_000,
  );
  const endedAt = new Date(startedAt.getTime() + minutes * 60_000).toISOString();
  return makeEvent('breast_feed', {
    id: `feed-${daysAgo}-${minutesBeforeNow}`,
    startedAt: startedAt.toISOString(),
    endedAt,
    segments: [{ side: 'left', startedAt: startedAt.toISOString(), endedAt }],
  });
};

const usual = (events: ReturnType<typeof feed>[]) => usualBreastTime({ events, todayKey, baby, now });

describe('usualBreastTimeWindow', () => {
  it('covers the seven days before today', () => {
    expect(usualBreastTimeWindow(todayKey, baby)).toEqual({
      start: new Date('2026-10-12T18:00:00Z'),
      end: new Date('2026-10-19T18:00:00Z'),
    });
  });
});

describe('usualBreastTime', () => {
  it('averages breast time up to this time of day', () => {
    expect(usual([feed(1, 120, 10), feed(1, -60, 40), feed(2, 120, 20), feed(7, 120, 30)])).toEqual({
      ms: 20 * 60_000,
      days: 3,
    });
  });

  it('counts only the part of a feed before this time', () => {
    expect(usual([feed(1, 10, 30), feed(2, 10, 30), feed(3, 10, 30)])?.ms).toBe(10 * 60_000);
  });

  it('counts a day whose breastfeeds all came later as zero', () => {
    expect(usual([feed(1, 120, 30), feed(2, 120, 30), feed(3, -60, 30)])).toEqual({ ms: 20 * 60_000, days: 3 });
  });

  it('leaves out today and days more than a week ago', () => {
    expect(usual([feed(0, 120, 90), feed(1, 120, 10), feed(2, 120, 10), feed(8, 120, 90)])).toBeNull();
  });

  it('needs three days with breast time', () => {
    expect(usual([feed(1, 120, 10), feed(2, 120, 10)])).toBeNull();
  });

  it('has nothing to say when feeds usually come later', () => {
    expect(usual([feed(1, -60, 10), feed(2, -60, 10), feed(3, -60, 10)])).toBeNull();
  });
});
