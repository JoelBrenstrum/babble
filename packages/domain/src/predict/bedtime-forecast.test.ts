import { describe, expect, it } from 'vitest';
import {
  forecastBedtime,
  likelyWakeAt,
  morningRange,
  shortNapLimit,
  stepsBackFromBedtime,
  wakeWindowsFor,
  type UsualSleep,
} from './bedtime-forecast';

const M = 60_000;
const ms = (time: string) => Date.parse(`2026-10-05T${time}:00.000Z`);
const clock = (at: number | null) => (at === null ? null : new Date(at).toISOString().slice(11, 16));
const usual = { wakeWindowMs: 95 * M, napMs: 45 * M, napLengths: [45 * M, 45 * M, 45 * M] };
const BED = ms('20:00');
const forecast = (
  kind: 'awake' | 'asleep',
  since: string,
  now: string,
  habits: UsualSleep = usual,
  napMinutes: number[] = [],
) => {
  const result = forecastBedtime(
    { kind, since: ms(since) },
    ms(now),
    BED,
    habits,
    napMinutes.map((minutes) => minutes * M),
  );
  return {
    steps: result.steps.map((step) => `${step.kind} ${clock(step.at)}`),
    landing: clock(result.landing),
    drift: clock(result.drift),
    untouched: result.untouched.map((step) => `${step.kind} ${clock(step.at)}`),
    shifts: result.steps.map((step) => Math.round(step.shiftMs / M)),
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

  it('brings a late day back only as far as the edge of the bedtime window', () => {
    const late = forecast('awake', '16:55', '17:00', usual, [45, 45, 45, 45]);
    expect(late.drift).toBe('20:50');
    expect(late.landing).toBe('20:30');
    expect(late.steps).toEqual(['asleep 18:30', 'awake 18:55', 'bedtime 20:30']);
  });

  it('stretches wake windows when bedtime would be early', () => {
    const early = forecast('awake', '17:45', '17:50');
    expect(early.drift).toBe('19:20');
    expect(early.landing).toBe('19:30');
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

describe('short naps', () => {
  const shortened = (since: string, napMinutes: number[], bed = BED) => {
    const now = ms(since) + 5 * M;
    const result = forecastBedtime(
      { kind: 'awake', since: ms(since) },
      now,
      bed,
      usual,
      napMinutes.map((minutes) => minutes * M),
    );
    return result.steps.filter((step) => step.kind === 'awake' && step.shiftMs < 0).length;
  };

  it('allows two in five naps, one in three or four, and none below that', () => {
    expect([1, 2, 3, 4, 5, 6].map(shortNapLimit)).toEqual([0, 0, 1, 1, 2, 2]);
  });

  it('shortens one of five naps when the day runs late', () => {
    expect(shortened('16:55', [45, 45, 45, 45])).toBe(1);
  });

  it('never plans one straight after another', () => {
    expect(shortened('16:55', [45, 45, 45, 20])).toBe(0);
    expect(shortened('16:55', [45, 45, 20, 45])).toBe(1);
  });

  it('counts the short naps already taken', () => {
    expect(shortened('16:55', [20, 45, 20, 45])).toBe(0);
    expect(shortened('16:55', [20, 45, 45])).toBe(0);
  });

  it('plans none on a day of one or two naps', () => {
    expect(shortened('16:55', [45])).toBe(0);
  });

  it('keeps to the limits from any point in the day', () => {
    for (let minute = 0; minute < 12 * 60; minute += 5) {
      const since = ms('07:00') + minute * M;
      const { steps } = forecastBedtime({ kind: 'awake', since }, since, BED, usual);
      const naps = steps.filter((step) => step.kind === 'awake');
      const short = naps.map((step) => step.shiftMs < 0);
      expect(short.filter(Boolean).length).toBeLessThanOrEqual(shortNapLimit(naps.length));
      expect(short.some((isShort, index) => isShort && short[index + 1])).toBe(false);
    }
  });
});

describe('her own wake windows', () => {
  const windows = { byOrder: [100 * M, 105 * M, null, 110 * M, null], beforeBed: 116 * M };
  const own = { ...usual, windows };

  it('uses the one for each part of the day, and the overall one where there is none', () => {
    expect(wakeWindowsFor(own, 4).map((length) => length / M)).toEqual([100, 105, 95, 110, 116]);
  });

  it('uses the overall one before bed until there are enough bedtimes', () => {
    expect(wakeWindowsFor({ ...own, windows: { ...windows, beforeBed: null } }, 1).at(-1)).toBe(95 * M);
  });

  it('plans each step with the wake window for its place in the day', () => {
    expect(forecast('awake', '07:00', '07:05', own).untouched.slice(0, 3)).toEqual([
      'asleep 08:40',
      'awake 09:25',
      'asleep 11:10',
    ]);
    expect(forecast('awake', '18:05', '18:10', own, [45, 45, 45, 45]).steps).toEqual(['bedtime 20:00']);
  });

  it('stretches the later wake windows more', () => {
    const { shifts, landing, drift } = forecast('awake', '15:05', '15:10', own, [45, 45]);
    expect([drift, landing]).toEqual(['19:20', '19:30']);
    expect(shifts[0]).toBeGreaterThan(0);
    expect(shifts[2]).toBeGreaterThan(shifts[0]!);
    expect(shifts[1]).toBe(0);
  });
});

describe('wake windows', () => {
  it('only ever stay the same or stretch', () => {
    for (let minute = 0; minute < 12 * 60; minute += 5) {
      const since = ms('07:00') + minute * M;
      const { steps } = forecastBedtime({ kind: 'awake', since }, since, BED, usual);
      expect(steps.filter((step) => step.kind !== 'awake').every((step) => step.shiftMs >= 0)).toBe(true);
    }
  });
});

describe('morningRange', () => {
  it('picks the number of naps that suits the usual wake-up', () => {
    const range = morningRange(ms('06:30'), BED, usual);
    expect([clock(range.from), clock(range.to)]).toEqual(['06:15', '07:15']);
  });
});
