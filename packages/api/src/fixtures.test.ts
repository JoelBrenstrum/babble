import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { sampleBedtimePlanView, sampleMonthEvents, sampleMonthView, sampleStatsReport } from './fixtures';

const now = new Date('2026-10-13T02:00:00Z');

describe('sample month', () => {
  it('makes a month of sleeps and feeds that ends before now', () => {
    const events = sampleMonthEvents(now);
    expect(events.some((event) => event.type === 'sleep')).toBe(true);
    expect(events.some((event) => event.type === 'breast_feed')).toBe(true);
    expect(events.every((event) => Date.parse(event.endedAt ?? event.startedAt) <= now.getTime())).toBe(true);
  });

  it('is deterministic for a given now', () => {
    const events = sampleMonthEvents(now);
    expect(events).toHaveLength(824);
    expect(events[0]).toMatchObject({
      id: 'month-feed-1',
      type: 'breast_feed',
      startedAt: '2026-09-13T18:40:00.000Z',
      endedAt: '2026-09-13T19:04:00.000Z',
      segments: [
        { side: 'left', startedAt: '2026-09-13T18:40:00.000Z', endedAt: '2026-09-13T18:50:00.000Z' },
        { side: 'right', startedAt: '2026-09-13T18:51:00.000Z', endedAt: '2026-09-13T19:04:00.000Z' },
      ],
    });
    expect(events[100]).toMatchObject({ id: 'month-nappy-101', startedAt: '2026-09-16T16:21:28.544Z' });
    expect(events.at(-1)).toMatchObject({ id: 'month-nappy-825', startedAt: '2026-10-13T01:50:05.023Z' });
    const digest = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
    expect(digest(events)).toBe('2892600a21c8ed00f1a628dcd1ecf19bb1e8c7bf59551d2eb4bd0f943402c2da');
    expect(digest(sampleStatsReport(now))).toBe('2b9878e3ab6973a548d885388b303a9df4b87dac7a5ba608e50998eb97e30a51');
  });

  it('lays out 30 days with a summary for the locked 30-day timeline', () => {
    const view = sampleMonthView(now);
    expect(view.days).toHaveLength(30);
    expect(view.days.at(-1)!.dayKey).toBe(view.todayKey);
    expect(view.week.days).toBe(29);
    expect(view.week.feedsPerDay).toBeGreaterThan(5);
    expect(view.week.nappiesPerDay).toBeGreaterThan(5);
  });

  it('builds stats cards for the locked all-time view', () => {
    expect(sampleStatsReport(now).cards.map((card) => card.key)).toEqual(['sleep', 'feeds', 'breast-time', 'nappies']);
  });
});

describe('sample bedtime plans', () => {
  const summary = (sample: Parameters<typeof sampleBedtimePlanView>[0]) => {
    const { title, sub } = sampleBedtimePlanView(sample).summary;
    return `${title} / ${sub}`;
  };

  it('covers each state of the plan', () => {
    expect(summary('onTrack')).toBe('Nap around 3:20 pm / up 4:05 · nap 5:40 · up 6:25 · bed 8:00');
    expect(summary('napOverdue')).toBe(
      'Ready for a nap · usual time was 3:20 pm / up 4:20 · nap 5:55 · up 6:40 · bed 8:15',
    );
    expect(summary('napRunning')).toBe('Likely awake around 4:05 pm / nap 5:40 · up 6:25 · bed 8:00');
    expect(summary('lateNap')).toBe('Nap around 6:15 pm / Keeps bedtime near 8:15 pm, not 8:35 pm');
    expect(summary('offTarget')).toContain('Bedtime looks later');
    expect(summary('overnight')).toBe('Up around 6:45 am / 6:15–7:15 am suits bedtime around 8:00 pm');
    expect(summary('lastWakeWindow')).toBe('Bed around 8:00 pm / Last stretch · 1h 10m to go');
    expect(summary('morning')).toBe('Nap around 8:20 am / 9 more steps, then bed 8:00 pm');
    expect(summary('typical')).toBe('Nap around 3:00 pm / Typical for this age · bed 8:00 pm');
  });

  it('has eleven steps in the morning and a running nap row while napping', () => {
    expect(sampleBedtimePlanView('morning').rows).toHaveLength(11);
    expect(sampleBedtimePlanView('napRunning').rows[0]).toMatchObject({ status: 'running', time: '29m' });
  });
});
