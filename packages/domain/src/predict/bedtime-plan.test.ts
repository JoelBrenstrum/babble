import { describe, expect, it } from 'vitest';
import { makeEvent } from '../events/test-events';
import type { BabyEvent } from '../events/types';
import {
  bedtimePlan,
  bedtimePlanBlocks,
  plannedTextShift,
  predictedBesidePlan,
  bedtimePlanView,
  stepsBackFromBedtime,
  typicalDay,
  type BedtimePlan,
  type BedtimeStep,
} from './bedtime-plan';

const M = 60_000;
const TZ = 'UTC';
const NIGHT = { nightStartMinutes: 19 * 60, nightEndMinutes: 7 * 60 };
const at = (day: number, time: string) => `2026-10-0${day}T${time}:00.000Z`;
const ms = (day: number, time: string) => Date.parse(at(day, time));

const sleep = (id: string, startedAt: string, endedAt: string | null) =>
  makeEvent('sleep', { id, startedAt, endedAt, segments: [] });

const NAPS = [
  ['08:35', '09:20'],
  ['10:55', '11:40'],
  ['13:15', '14:00'],
  ['15:35', '16:20'],
] as const;

function days(count: number): BabyEvent[] {
  return Array.from({ length: count }, (_, index) => {
    const day = index + 1;
    return [
      ...NAPS.map(([from, to], nap) => sleep(`nap-${day}-${nap}`, at(day, from), at(day, to))),
      sleep(`night-${day}`, at(day, '19:00'), at(day + 1, '07:00')),
    ];
  }).flat();
}

const simple = (steps: { kind: string; at: string; late: boolean }[]) =>
  steps.map((step) => `${step.late ? 'late ' : ''}${step.kind} ${step.at.slice(11, 16)}`);

describe('stepsBackFromBedtime', () => {
  const plan = (now: string, asleep: boolean) =>
    simple(
      stepsBackFromBedtime({
        bedtimeMs: ms(5, '20:00'),
        nowMs: ms(5, now),
        asleep,
        wakeWindowMs: 95 * M,
        napMs: 45 * M,
      }),
    );

  it('alternates wake windows and naps back from bedtime, keeping what is still ahead', () => {
    expect(plan('15:00', false)).toEqual([
      'asleep 15:20',
      'awake 16:05',
      'asleep 17:40',
      'awake 18:25',
      'bedtime 20:00',
    ]);
  });

  it('leaves only bedtime inside the last wake window', () => {
    expect(plan('19:00', false)).toEqual(['bedtime 20:00']);
  });

  it('flags a nap that should already have started', () => {
    expect(plan('15:30', false)).toEqual([
      'late asleep 15:20',
      'awake 16:05',
      'asleep 17:40',
      'awake 18:25',
      'bedtime 20:00',
    ]);
  });

  it('flags a nap that has run past its wake time', () => {
    expect(plan('16:30', true)).toEqual(['late awake 16:05', 'asleep 17:40', 'awake 18:25', 'bedtime 20:00']);
  });

  it('reaches back to now however short the wake windows and naps are', () => {
    const steps = stepsBackFromBedtime({
      bedtimeMs: ms(5, '20:00'),
      nowMs: ms(5, '07:00'),
      asleep: false,
      wakeWindowMs: 30 * M,
      napMs: 20 * M,
    });
    expect(simple(steps).slice(0, 3)).toEqual(['asleep 07:30', 'awake 07:50', 'asleep 08:20']);
    expect(steps).toHaveLength(31);
  });

  it('says nothing is late while a nap is running on plan', () => {
    expect(plan('15:30', true)).toEqual(['awake 16:05', 'asleep 17:40', 'awake 18:25', 'bedtime 20:00']);
  });
});

describe('typicalDay', () => {
  const options = { timeZone: TZ, night: NIGHT, ageMonths: null };

  it('takes the median daytime wake window and nap, ignoring night sleep', () => {
    expect(typicalDay(days(4), new Date(at(5, '15:00')), options)).toEqual({
      wakeWindowMs: 95 * M,
      napMs: 45 * M,
      learned: true,
    });
  });

  it('falls back to the age guide until enough sleep is logged', () => {
    const few = [sleep('nap', at(4, '10:00'), at(4, '10:30'))];
    expect(typicalDay(few, new Date(at(5, '15:00')), { ...options, ageMonths: 5.5 })).toEqual({
      wakeWindowMs: 150 * M,
      napMs: 75 * M,
      learned: false,
    });
    expect(typicalDay(few, new Date(at(5, '15:00')), options)).toBeNull();
  });
});

describe('bedtimePlan', () => {
  const baby = { timeZone: TZ, night: NIGHT };
  const today = [sleep('today-0', at(5, '08:35'), at(5, '09:20')), sleep('today-1', at(5, '10:55'), at(5, '11:40'))];

  it('plans the rest of today back from the start of night', () => {
    const plan = bedtimePlan([...days(4), ...today], new Date(at(5, '11:50')), baby);
    expect(plan?.bedtime).toBe(at(5, '19:00'));
    expect(simple(plan!.steps)).toEqual([
      'asleep 12:00',
      'awake 12:45',
      'asleep 14:20',
      'awake 15:05',
      'asleep 16:40',
      'awake 17:25',
      'bedtime 19:00',
    ]);
  });

  it('knows when a nap is running', () => {
    const napping = [...days(4), ...today, sleep('running', at(5, '12:05'), null)];
    expect(simple(bedtimePlan(napping, new Date(at(5, '12:10')), baby)!.steps)[0]).toBe('awake 12:45');
  });

  it('treats a paused nap as awake', () => {
    const paused = makeEvent('sleep', {
      id: 'paused',
      startedAt: at(5, '12:05'),
      endedAt: null,
      segments: [{ startedAt: at(5, '12:05'), endedAt: at(5, '12:15') }],
    });
    const plan = bedtimePlan([...days(4), ...today, paused], new Date(at(5, '12:20')), baby)!;
    expect(plan.napStartedAt).toBeNull();
    expect(simple(plan.steps)[0]).toBe('late asleep 12:00');
  });

  it('counts a resumed nap as running', () => {
    const resumed = makeEvent('sleep', {
      id: 'resumed',
      startedAt: at(5, '12:05'),
      endedAt: null,
      segments: [
        { startedAt: at(5, '12:05'), endedAt: at(5, '12:15') },
        { startedAt: at(5, '12:18'), endedAt: null },
      ],
    });
    const plan = bedtimePlan([...days(4), ...today, resumed], new Date(at(5, '12:20')), baby)!;
    expect(plan.napStartedAt).toBe(at(5, '12:05'));
    expect(simple(plan.steps)[0]).toBe('awake 12:45');
  });

  it('keeps the set bedtime when the clocks change before tomorrow night', () => {
    const lateNight = { timeZone: 'America/New_York', night: { nightStartMinutes: 60, nightEndMinutes: 7 * 60 } };
    const before = bedtimePlan([], new Date('2026-03-07T17:00:00Z'), { ...lateNight, birthDate: '2025-09-01' });
    const across = bedtimePlan([], new Date('2026-03-08T16:00:00Z'), { ...lateNight, birthDate: '2025-09-01' });
    expect(before?.bedtime).toBe('2026-03-08T06:00:00.000Z');
    expect(across?.bedtime).toBe('2026-03-09T05:00:00.000Z');
  });

  it('is hidden overnight and for babies too young for a routine', () => {
    expect(bedtimePlan(days(4), new Date(at(5, '02:00')), baby)).toBeNull();
    expect(bedtimePlan(days(4), new Date(at(5, '21:00')), baby)).toBeNull();
    expect(bedtimePlan(days(4), new Date(at(5, '12:00')), { ...baby, birthDate: '2026-09-01' })).toBeNull();
  });
});

describe('bedtimePlanView', () => {
  const baby = { timeZone: TZ, name: 'Olivia' };
  const base = { bedtime: at(5, '20:00'), wakeWindowMs: 95 * M, napMs: 45 * M, learned: true, napStartedAt: null };
  const step = (kind: BedtimeStep['kind'], time: string, late = false): BedtimeStep => ({
    kind,
    at: at(5, time),
    late,
  });
  const afternoon = [
    step('asleep', '15:20'),
    step('awake', '16:05'),
    step('asleep', '17:40'),
    step('awake', '18:25'),
    step('bedtime', '20:00'),
  ];
  const view = (plan: Partial<BedtimePlan>, now: string) =>
    bedtimePlanView({ ...base, steps: afternoon, ...plan }, new Date(at(5, now)), baby)!;

  it('leads with the next step and chains the rest of the day', () => {
    const result = view({}, '14:55');
    expect(result.bedtime).toBe('8:00 pm');
    expect(result.summary).toEqual({
      kind: 'nap',
      late: false,
      title: 'Nap by 3:20 pm',
      sub: 'up 4:05 · nap 5:40 · up 6:25 · bed 8:00',
    });
    expect(result.rows).toEqual([
      {
        kind: 'nap',
        title: 'Asleep for a nap',
        time: '3:20 pm',
        status: 'next',
        tag: 'in 25m',
        hint: 'Start settling around 3:00 pm',
      },
      { kind: 'up', title: 'Up from the nap', time: '4:05 pm', status: null, tag: null, hint: null },
      { kind: 'nap', title: 'Asleep for a nap', time: '5:40 pm', status: null, tag: null, hint: null },
      { kind: 'up', title: 'Up from the nap', time: '6:25 pm', status: null, tag: null, hint: null },
      { kind: 'bed', title: 'Asleep for the night', time: '8:00 pm', status: null, tag: null, hint: null },
    ]);
    expect(result.basis).toBe('1h 35m wake windows and 45m naps, the usual over the last 7 days.');
    expect(result.typical).toBe(false);
  });

  it('words the line above the timeline for each state', () => {
    const line = (plan: Partial<BedtimePlan>, now: string) => {
      const { late, title, sub } = view(plan, now).timeline;
      return `${late ? 'late ' : ''}${title} ${sub}`;
    };
    const morning = Array.from({ length: 3 }, () => [step('asleep', '08:20'), step('awake', '09:05')]).flat();
    expect(line({}, '15:00')).toBe('Planned nap by 3:20 pm, then bed by 8:00 pm');
    expect(line({ steps: [step('asleep', '15:20', true), ...afternoon.slice(1)] }, '15:35')).toBe(
      'late Nap overdue aim was 3:20 pm · bed still 8:00 pm',
    );
    expect(line({ steps: afternoon.slice(1), napStartedAt: at(5, '15:18') }, '15:47')).toBe(
      'Planned up by 4:05 pm, then bed by 8:00 pm',
    );
    expect(line({ steps: [step('awake', '16:05', true), ...afternoon.slice(2)] }, '16:30')).toBe(
      'late Nap running long up was 4:05 pm · bed still 8:00 pm',
    );
    expect(line({ steps: [step('bedtime', '20:00')] }, '18:50')).toBe('Planned bed by 8:00 pm');
    expect(line({ steps: [...morning, ...afternoon] }, '08:05')).toBe('Planned 5 naps, then bed by 8:00 pm');
    expect(line({ learned: false }, '14:55')).toBe('Planned typical for this age · bed by 8:00 pm');
  });

  it('says to settle now once the lead time has passed', () => {
    expect(view({}, '15:10').rows[0]).toMatchObject({ tag: 'in 10m', hint: 'Start settling now' });
  });

  it('says what a late nap can still do', () => {
    const result = view({ steps: [step('asleep', '15:20', true), ...afternoon.slice(1)] }, '15:35');
    expect(result.summary).toEqual({
      kind: 'nap',
      late: true,
      title: 'Nap overdue · aim was 3:20 pm',
      sub: 'A 30m nap still has Olivia up by 4:05 pm',
    });
    expect(result.rows[0]).toMatchObject({ status: 'late', tag: '15m past', hint: result.summary.sub });
    expect(result.rows[1]).toMatchObject({ status: null, tag: null });
  });

  it('shows the running nap above the time to be up by', () => {
    const result = view({ steps: afternoon.slice(1), napStartedAt: at(5, '15:18') }, '15:47');
    expect(result.summary).toMatchObject({ kind: 'up', title: 'Up by 4:05 pm', sub: 'nap 5:40 · up 6:25 · bed 8:00' });
    expect(result.rows.slice(0, 2)).toEqual([
      { kind: 'napping', title: 'Napping now', time: '29m', status: 'running', tag: null, hint: 'Since 3:18 pm' },
      {
        kind: 'up',
        title: 'Up from the nap',
        time: '4:05 pm',
        status: 'next',
        tag: 'in 18m',
        hint: 'Wake Olivia if still asleep',
      },
    ]);
  });

  it('flags a nap that has run past the time to be up', () => {
    const result = view(
      { steps: [step('awake', '16:05', true), ...afternoon.slice(2)], napStartedAt: at(5, '15:18') },
      '16:30',
    );
    expect(result.summary).toMatchObject({
      late: true,
      title: 'Nap running long · up was 4:05 pm',
      sub: 'Wake Olivia to keep bedtime at 8:00 pm',
    });
  });

  it('counts down the last stretch before bed', () => {
    const result = view({ steps: [step('bedtime', '20:00')] }, '18:50');
    expect(result.summary).toEqual({
      kind: 'bed',
      late: false,
      title: 'Bed by 8:00 pm',
      sub: 'Last stretch · 1h 10m to go',
    });
    expect(result.rows[0]).toMatchObject({ tag: 'in 1h 10m', hint: 'Start the bedtime routine around 7:30 pm' });
  });

  it('counts the steps instead of listing them on a long day', () => {
    const morning = [
      step('asleep', '08:20'),
      step('awake', '09:05'),
      step('asleep', '10:40'),
      step('awake', '11:25'),
      step('asleep', '13:00'),
      step('awake', '13:45'),
      ...afternoon,
    ];
    expect(view({ steps: morning }, '08:05').summary.sub).toBe('9 more steps, then bed 8:00 pm');
  });

  it('says when the times are typical for the age', () => {
    const result = view({ learned: false }, '14:55');
    expect(result.summary.sub).toBe('Typical for this age · bed 8:00 pm');
    expect(result.typical).toBe(true);
    expect(result.basis).toBe(
      "Using typical times for this age: 1h 35m wake windows and 45m naps. It switches to Olivia's own once a few days of sleep are logged.",
    );
  });

  it('is null without a plan', () => {
    expect(bedtimePlanView(null, new Date(at(5, '15:00')), baby)).toBeNull();
  });
});

describe('predictedBesidePlan', () => {
  const item = {
    kind: 'sleep' as const,
    startFrac: 0.6,
    endFrac: 0.7,
    opacity: 1,
    label: '',
    tip: { title: '', lines: [] },
  };
  const predicted = { sleep: [item], feeds: [{ ...item, kind: 'feed' as const }] };
  const block = { kind: 'nap' as const, late: false, startFrac: 0.6, endFrac: 0.7, text: '', label: '' };

  it('drops the likely sleeps when the plan is drawn, keeping the likely feeds', () => {
    expect(predictedBesidePlan(predicted, [block])).toEqual({ sleep: [], feeds: predicted.feeds });
  });

  it('keeps the likely sleeps when there is no plan to draw', () => {
    expect(predictedBesidePlan(predicted, [])).toBe(predicted);
    expect(predictedBesidePlan(null, [block])).toBeNull();
  });
});

describe('plannedTextShift', () => {
  const block = { kind: 'nap' as const, late: true, startFrac: 0.6, endFrac: 0.7, text: '', label: '' };

  it('leaves the words at the top of a block the now line has not reached', () => {
    expect(plannedTextShift(block, 0.5)).toBeNull();
    expect(plannedTextShift(block, null)).toBeNull();
  });

  it('moves the words down to the now line when it crosses the block', () => {
    expect(plannedTextShift(block, 0.625)).toBeCloseTo(0.25);
  });

  it('counts a block that starts at the now line as crossed', () => {
    expect(plannedTextShift(block, 0.6)).toBe(0);
    expect(plannedTextShift(block, 0.5995)).toBe(0);
  });

  it('leaves a block the now line has passed', () => {
    expect(plannedTextShift(block, 0.7)).toBeNull();
  });
});

describe('bedtimePlanBlocks', () => {
  const window = { start: new Date(at(5, '00:00')), end: new Date(at(6, '00:00')) };
  const base = { bedtime: at(5, '20:00'), wakeWindowMs: 95 * M, napMs: 45 * M, learned: true, napStartedAt: null };
  const step = (kind: BedtimeStep['kind'], time: string, late = false): BedtimeStep => ({
    kind,
    at: at(5, time),
    late,
  });
  const afternoon = [
    step('asleep', '15:20'),
    step('awake', '16:05'),
    step('asleep', '17:40'),
    step('awake', '18:25'),
    step('bedtime', '20:00'),
  ];
  const hour = (frac: number) => Math.round(frac * 24 * 100) / 100;
  const blocks = (plan: Partial<BedtimePlan>, now: string) =>
    bedtimePlanBlocks({ ...base, steps: afternoon, ...plan }, window, new Date(at(5, now)), TZ).map(
      (block) =>
        `${block.late ? 'late ' : ''}${block.kind} ${hour(block.startFrac)}-${hour(block.endFrac)} ${block.text}`,
    );

  it('draws each planned nap and the night to the end of the day', () => {
    expect(blocks({}, '15:00')).toEqual([
      'nap 15.33-16.08 3:20–4:05',
      'nap 17.67-18.42 5:40–6:25',
      'bed 20-24 Bed by 8:00 pm',
    ]);
  });

  it('keeps an overdue nap in its slot and says how far past it is', () => {
    expect(blocks({ steps: [step('asleep', '15:20', true), ...afternoon.slice(1)] }, '15:35')[0]).toBe(
      'late nap 15.33-16.08 3:20 · 15m past',
    );
  });

  it('draws the rest of a running nap from now to the time to be up', () => {
    expect(blocks({ steps: afternoon.slice(1), napStartedAt: at(5, '15:18') }, '15:47')).toEqual([
      'nap 15.78-16.08 Up by 4:05',
      'nap 17.67-18.42 5:40–6:25',
      'bed 20-24 Bed by 8:00 pm',
    ]);
  });

  it('draws nothing for a nap that has run past the time to be up', () => {
    expect(
      blocks({ steps: [step('awake', '16:05', true), ...afternoon.slice(2)], napStartedAt: at(5, '15:18') }, '16:30'),
    ).toEqual(['nap 17.67-18.42 5:40–6:25', 'bed 20-24 Bed by 8:00 pm']);
  });

  it('describes each block for screen readers', () => {
    const labels = bedtimePlanBlocks({ ...base, steps: afternoon }, window, new Date(at(5, '15:00')), TZ).map(
      (block) => block.label,
    );
    expect(labels).toEqual(['Planned nap 3:20 pm–4:05 pm', 'Planned nap 5:40 pm–6:25 pm', 'Planned bedtime 8:00 pm']);
  });

  it('leaves out what falls outside the day shown, and is empty without a plan', () => {
    const morning = { start: new Date(at(5, '00:00')), end: new Date(at(5, '17:00')) };
    expect(bedtimePlanBlocks({ ...base, steps: afternoon }, morning, new Date(at(5, '15:00')), TZ)).toHaveLength(1);
    expect(bedtimePlanBlocks(null, window, new Date(at(5, '15:00')), TZ)).toEqual([]);
  });
});
