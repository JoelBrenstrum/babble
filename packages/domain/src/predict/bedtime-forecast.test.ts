import { describe, expect, it } from 'vitest';
import { forecastBedtime, likelyWakeAt, morningRange, stepsBackFromBedtime } from './bedtime-forecast';

const M = 60_000;
const ms = (time: string) => Date.parse(`2026-10-05T${time}:00.000Z`);
const clock = (at: number | null) => (at === null ? null : new Date(at).toISOString().slice(11, 16));
const usual = { wakeWindowMs: 95 * M, napMs: 45 * M, napLengths: [45 * M, 45 * M, 45 * M] };
const BED = ms('20:00');
const forecast = (kind: 'awake' | 'asleep', since: string, now: string, habits = usual) => {
  const result = forecastBedtime({ kind, since: ms(since) }, ms(now), BED, habits);
  return {
    steps: result.steps.map((step) => `${step.kind} ${clock(step.at)}`),
    landing: clock(result.landing),
    drift: clock(result.drift),
    likelyWake: clock(result.likelyWake),
    wakeBy: clock(result.wakeBy),
  };
};

describe('stepsBackFromBedtime', () => {
  it('alternates wake windows and naps back to now', () => {
    const steps = stepsBackFromBedtime({ bedtimeMs: BED, nowMs: ms('15:00'), ...usual });
    expect(steps.map((step) => `${step.kind} ${clock(step.at)}`)).toEqual([
      'asleep 15:20',
      'awake 16:05',
      'asleep 17:40',
      'awake 18:25',
      'bedtime 20:00',
    ]);
  });
});

describe('likelyWakeAt', () => {
  const mixed = { ...usual, napLengths: [40 * M, 45 * M, 50 * M, 90 * M, 100 * M] };
  const wake = (now: string, habits = mixed) => clock(likelyWakeAt(ms('10:00'), ms(now), habits));

  it('moves to the longer naps once the short ones are passed', () => {
    expect(wake('10:10')).toBe('10:50');
    expect(wake('10:55')).toBe('11:35');
  });

  it('gives no time for a nap longer than usual', () => {
    expect(wake('11:45')).toBeNull();
  });

  it('uses the typical nap before any are logged', () => {
    expect(wake('10:10', { ...usual, napLengths: [] })).toBe('10:45');
    expect(wake('10:50', { ...usual, napLengths: [] })).toBeNull();
  });
});

describe('forecastBedtime', () => {
  it('leaves the day alone when bedtime lands within half an hour', () => {
    expect(forecast('awake', '14:05', '14:10')).toMatchObject({ landing: '20:20', drift: '20:20' });
  });

  it('shortens the last nap to come back towards bedtime', () => {
    const late = forecast('awake', '16:40', '16:45');
    expect(late.drift).toBe('20:35');
    expect(late.steps).toEqual(['asleep 18:15', 'awake 18:40', 'bedtime 20:15']);
  });

  it('stretches wake windows when bedtime would be early', () => {
    const early = forecast('awake', '17:45', '17:50');
    expect(early.drift).toBe('19:20');
    expect(early.landing).toBe('19:35');
  });

  it('plans fewer naps after a long one', () => {
    const naps = (since: string, now: string) =>
      forecast('asleep', since, now).steps.filter((step) => step.startsWith('asleep')).length;
    expect(naps('13:00', '13:10')).toBe(2);
    expect(naps('13:00', '15:30')).toBe(1);
  });

  it('follows a day with no naps at all', () => {
    const skipped = forecast('awake', '15:00', '18:30');
    expect(skipped.steps[0]).toBe('asleep 16:35');
    expect(Date.parse(`2026-10-05T${skipped.landing}:00Z`)).toBeGreaterThan(ms('19:30'));
  });

  it('works back from bedtime to the latest wake-up that still fits', () => {
    expect(forecast('asleep', '15:20', '15:30')).toMatchObject({ likelyWake: '16:05', wakeBy: '16:35' });
  });

  it('lands later when nothing can bring bedtime back', () => {
    const late = forecast('asleep', '18:45', '19:25');
    expect(late.wakeBy).toBeNull();
    expect(Date.parse(`2026-10-05T${late.landing}:00Z`)).toBeGreaterThan(ms('20:30'));
  });

  it('never goes into the past', () => {
    for (let minute = 0; minute < 300; minute += 7) {
      const now = ms('15:00') + minute * M;
      const result = forecastBedtime({ kind: 'awake', since: ms('14:30') }, now, BED, usual);
      expect(result.steps.filter((step) => !step.late).every((step) => step.at >= now)).toBe(true);
    }
  });
});

describe('morningRange', () => {
  it('picks the number of naps that suits the usual wake-up', () => {
    const range = morningRange(ms('06:30'), BED, usual);
    expect([clock(range.from), clock(range.to)]).toEqual(['06:15', '07:15']);
  });
});
