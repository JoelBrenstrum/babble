import { describe, expect, it } from 'vitest';
import { makeEvent } from '../events/test-events';
import type { BabyEvent } from '../events/types';
import {
  bedtimePlan,
  bedtimePlanBlocks,
  bedtimePlanView,
  isPlanHidden,
  planDay,
  planHiddenUntil,
  planMorning,
  plannedTextShift,
  predictedBesidePlan,
  typicalDay,
  windDownText,
  type BedtimePlan,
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

const simple = (plan: BedtimePlan | null) =>
  plan?.steps.map((step) => `${step.late ? 'late ' : ''}${step.kind} ${step.at.slice(11, 16)}`);

const USUAL = { wakeWindowMs: 95 * M, napMs: 45 * M, napLengths: [45 * M, 45 * M, 45 * M], learned: true };
const FOUR_NAPS = [45 * M, 45 * M, 45 * M, 45 * M];
const BEDTIME = ms(5, '20:00');
const baby = { timeZone: TZ, name: 'Olivia' };
const awake = (since: string, now: string, usual = USUAL) =>
  planDay({ kind: 'awake', since: ms(5, since) }, ms(5, now), BEDTIME, usual);
const napping = (since: string, now: string, usual = USUAL) =>
  planDay({ kind: 'asleep', since: ms(5, since) }, ms(5, now), BEDTIME, usual);
const lateDay = () => planDay({ kind: 'awake', since: ms(5, '16:55') }, ms(5, '17:00'), BEDTIME, USUAL, 20, FOUR_NAPS);
const viewAt = (plan: BedtimePlan, now: string) => bedtimePlanView(plan, new Date(at(5, now)), baby)!;

describe('typicalDay', () => {
  const options = { timeZone: TZ, night: NIGHT, ageMonths: null };

  it('takes the median daytime wake window, nap and morning wake-up, ignoring night sleep', () => {
    expect(typicalDay(days(4), new Date(at(5, '15:00')), options)).toMatchObject({
      wakeWindowMs: 95 * M,
      napMs: 45 * M,
      morningMinutes: 7 * 60,
      learned: true,
    });
  });

  it('learns a morning wake-up away from the end of night', () => {
    const early = days(4).map((event) =>
      event.id.startsWith('night') ? { ...event, endedAt: event.endedAt!.replace('07:00', '06:20') } : event,
    );
    expect(typicalDay(early, new Date(at(5, '15:00')), options)?.morningMinutes).toBe(6 * 60 + 20);
  });

  it('learns the morning wake-up from nights that start a little early', () => {
    const early = days(4).map((event) =>
      event.id.startsWith('night')
        ? {
            ...event,
            startedAt: event.startedAt.replace('19:00', '18:50'),
            endedAt: event.endedAt!.replace('07:00', '06:20'),
          }
        : event,
    );
    expect(typicalDay(early, new Date(at(5, '15:00')), options)?.morningMinutes).toBe(6 * 60 + 20);
  });

  it('keeps the age guide until naps are logged on a few different days', () => {
    const aged = { ...options, ageMonths: 5.5 };
    expect(typicalDay(days(1), new Date(at(2, '08:00')), aged)?.learned).toBe(false);
    expect(typicalDay(days(2), new Date(at(3, '08:00')), aged)?.learned).toBe(false);
    expect(typicalDay(days(3), new Date(at(4, '08:00')), aged)?.learned).toBe(true);
  });

  const windowsOf = (events: BabyEvent[]) =>
    typicalDay(events, new Date(at(5, '15:00')), options)?.windows?.byOrder.map((length) => length && length / M);

  it('learns the wake window before each nap', () => {
    expect(windowsOf(days(4))).toEqual([95, 95, 95, 95, null]);
  });

  it('counts a nap split by a short wake-up as one', () => {
    const split = days(4).flatMap((event) =>
      event.id.endsWith('-0')
        ? [
            { ...event, endedAt: event.startedAt.replace('08:35', '08:50') },
            { ...event, id: `${event.id}b`, startedAt: event.startedAt.replace('08:35', '09:00') },
          ]
        : event,
    );
    expect(windowsOf(split)).toEqual([95, 95, 95, 95, null]);
  });

  it('keeps an early wake-up with the day it starts', () => {
    const early = days(4).map((event) =>
      event.id.startsWith('night') ? { ...event, endedAt: event.endedAt!.replace('07:00', '05:30') } : event,
    );
    expect(windowsOf(early)).toEqual([185, 95, 95, 95, null]);
  });

  it('falls back to the age guide until enough sleep is logged', () => {
    const few = [sleep('nap', at(4, '10:00'), at(4, '10:30'))];
    expect(typicalDay(few, new Date(at(5, '15:00')), { ...options, ageMonths: 5.5 })).toMatchObject({
      wakeWindowMs: 150 * M,
      napMs: 75 * M,
      napLengths: [],
      learned: false,
    });
    expect(typicalDay(few, new Date(at(5, '15:00')), options)).toBeNull();
  });
});

describe('bedtime wording overnight', () => {
  const runningLate = (now: string) => {
    const plan = planMorning(ms(5, '07:00'), Date.parse(now), BEDTIME, USUAL);
    return bedtimePlanView({ ...plan, landing: at(5, '21:00') }, new Date(now), baby)!;
  };

  it('says tomorrow before midnight', () => {
    const view = runningLate(at(4, '23:00'));
    expect(view.bedtimeLabel).toBe('Bedtime tomorrow');
    expect(view.outlook.text).toBe('Bedtime looks later tomorrow, around 9:00 pm');
  });

  it('says tonight once the day of that bedtime has begun', () => {
    const view = runningLate(at(5, '03:00'));
    expect(view.bedtimeLabel).toBe('Bedtime tonight');
    expect(view.outlook.text).toBe('Bedtime looks later today, around 9:00 pm');
  });
});

describe('bedtimePlan', () => {
  const scope = { timeZone: TZ, night: NIGHT };
  const today = [sleep('today-0', at(5, '08:35'), at(5, '09:20')), sleep('today-1', at(5, '10:55'), at(5, '11:40'))];
  const plan = (events: BabyEvent[], day: number, time: string) => bedtimePlan(events, new Date(at(day, time)), scope);

  it('runs the day forward from the last wake-up with the wake window for each nap', () => {
    expect(simple(plan([...days(4), ...today], 5, '11:50'))!.slice(0, 3)).toEqual([
      'asleep 13:15',
      'awake 14:00',
      'asleep 15:35',
    ]);
  });

  it('knows when a nap is running', () => {
    const running = plan([...days(4), ...today, sleep('running', at(5, '13:15'), null)], 5, '13:20')!;
    expect(running.napStartedAt).toBe(at(5, '13:15'));
    expect(running.likelyWake).toBe(at(5, '14:00'));
  });

  it('treats a paused nap as awake since the pause', () => {
    const paused = makeEvent('sleep', {
      id: 'paused',
      startedAt: at(5, '12:05'),
      endedAt: null,
      segments: [{ startedAt: at(5, '12:05'), endedAt: at(5, '12:15') }],
    });
    const result = plan([...days(4), ...today, paused], 5, '12:20')!;
    expect(result.napStartedAt).toBeNull();
    expect(simple(result)![0]).toBe('asleep 13:50');
  });

  it('plans the morning while asleep for the night', () => {
    const asleep = [...days(3), sleep('tonight', at(4, '19:00'), null)];
    const result = plan(asleep, 5, '02:00')!;
    expect(result).toMatchObject({ phase: 'night', bedtime: at(5, '19:00'), likelyWake: at(5, '07:00') });
  });

  it('counts sleep that starts close to bedtime as the night', () => {
    const asleep = [...days(4), sleep('tonight', at(5, '18:40'), null)];
    expect(plan(asleep, 5, '18:50')).toMatchObject({ phase: 'night', bedtime: at(6, '19:00') });
  });

  it('keeps tracking tonight while bedtime runs late', () => {
    const late = [...days(4), sleep('late-nap', at(5, '17:00'), at(5, '18:00'))];
    expect(plan(late, 5, '19:20')).toMatchObject({ phase: 'day', bedtime: at(5, '19:00'), landing: at(5, '20:40') });
  });

  it('starts the day at an early morning wake-up', () => {
    const early = [...days(3), sleep('tonight', at(4, '19:00'), at(5, '06:10'))];
    expect(plan(early, 5, '06:20')).toMatchObject({ phase: 'day', bedtime: at(5, '19:00') });
  });

  it('moves with a lie-in', () => {
    const asleep = [...days(3), sleep('tonight', at(4, '19:00'), null)];
    expect(plan(asleep, 5, '08:10')).toMatchObject({
      phase: 'night',
      bedtime: at(5, '19:00'),
      likelyWake: at(5, '08:10'),
    });
  });

  it('keeps the set bedtime when the clocks change before tomorrow night', () => {
    const lateNight = { timeZone: 'America/New_York', night: { nightStartMinutes: 60, nightEndMinutes: 7 * 60 } };
    const before = bedtimePlan([], new Date('2026-03-07T17:00:00Z'), { ...lateNight, birthDate: '2025-09-01' });
    const across = bedtimePlan([], new Date('2026-03-08T16:00:00Z'), { ...lateNight, birthDate: '2025-09-01' });
    expect(before?.bedtime).toBe('2026-03-08T06:00:00.000Z');
    expect(across?.bedtime).toBe('2026-03-09T05:00:00.000Z');
  });

  it('is hidden for babies too young for a routine', () => {
    expect(bedtimePlan(days(4), new Date(at(5, '12:00')), { ...scope, birthDate: '2026-09-01' })).toBeNull();
  });
});

describe('the whole day', () => {
  const view = (events: BabyEvent[], day: number, time: string) => {
    const now = new Date(at(day, time));
    return bedtimePlanView(bedtimePlan(events, now, { timeZone: TZ, night: NIGHT }), now, baby)!;
  };
  const rows = (events: BabyEvent[], day: number, time: string) =>
    view(events, day, time).past?.rows.map((row) =>
      [row.title, row.time, row.tag, row.hint].filter(Boolean).join(' | '),
    );
  const before = days(4);

  it('shows the wake-up and each nap so far beside the ideal', () => {
    const today = [sleep('a', at(5, '09:05'), at(5, '09:25')), sleep('b', at(5, '11:00'), at(5, '12:00'))];
    expect(rows([...before, ...today], 5, '12:10')).toEqual([
      'Woke up | 7:00 am | on time | Ideal 7:00 am',
      'Nap | 9:05–9:25 am | 30m late | Ideal 8:35–9:20 am · Slept 20m, 25m shorter than ideal',
      'Nap | 11:00–12:00 pm | on time | Ideal 10:55–11:40 am · Slept 1h 00m, 15m longer than ideal',
    ]);
    expect(view([...before, ...today], 5, '12:10').past).toMatchObject({ title: 'The day so far', note: null });
  });

  it('takes the last wake-up after a broken night', () => {
    const night = [
      ...days(3),
      sleep('n1', at(4, '19:00'), at(5, '02:00')),
      sleep('n2', at(5, '02:30'), at(5, '06:10')),
    ];
    expect(rows(night, 5, '06:20')).toEqual(['Woke up | 6:10 am | 50m early | Ideal 7:00 am']);
  });

  it('keeps a running nap with the steps ahead, with its ideal start', () => {
    const running = view([...before, sleep('a', at(5, '09:05'), null)], 5, '09:20');
    expect(running.past?.rows).toHaveLength(1);
    expect(running.rows[0]).toMatchObject({ title: 'Napping now', hint: 'Since 9:05 am · Ideal was 8:35 am' });
  });

  it('counts a nap interrupted for a few minutes once', () => {
    const today = [sleep('a', at(5, '08:30'), at(5, '08:50')), sleep('b', at(5, '08:58'), at(5, '09:20'))];
    expect(rows([...before, ...today], 5, '09:30')).toHaveLength(2);
  });

  it('looks back on the day once the night has started, and on yesterday after midnight', () => {
    const asleep = [...before.filter((event) => event.id !== 'night-4'), sleep('tonight', at(4, '19:25'), null)];
    const evening = view(asleep, 4, '22:00').past!;
    expect(evening.title).toBe('How today went');
    expect(evening.rows).toHaveLength(6);
    expect(evening.rows.at(-1)).toMatchObject({ title: 'Asleep for the night', time: '7:25 pm', tag: '25m late' });
    expect(view(asleep, 5, '02:00').past!.title).toBe('How yesterday went');
  });

  it('points out a day with more or fewer naps than ideal', () => {
    const skipped = before.filter((event) => event.id !== 'nap-4-1');
    const past = view(skipped, 4, '22:00').past!;
    expect(past.note).toBe('3 naps in all. The ideal day has 4.');
    expect(past.rows.filter((row) => row.kind === 'nap').map((row) => row.tag)).toEqual([
      'on time',
      'on time',
      'on time',
    ]);
  });

  it('joins a nap interrupted for a few minutes while it is still running', () => {
    const today = [sleep('a', at(5, '08:35'), at(5, '09:05')), sleep('b', at(5, '09:10'), null)];
    const running = view([...before, ...today], 5, '09:20');
    expect(running.past).toMatchObject({ note: null, rows: [{ title: 'Woke up' }] });
    expect(running.rows[0]!.hint).toBe('Since 9:10 am');
  });

  it('leaves the awake time in a nap out of how long she slept', () => {
    const nap = makeEvent('sleep', {
      id: 'broken',
      startedAt: at(5, '08:30'),
      endedAt: at(5, '09:30'),
      segments: [
        { startedAt: at(5, '08:30'), endedAt: at(5, '08:40') },
        { startedAt: at(5, '09:10'), endedAt: at(5, '09:30') },
      ],
    });
    expect(view([...before, nap], 5, '09:40').past!.rows[1]!.hint).toContain('Slept 30m, 15m shorter than ideal');
  });

  it('counts an early sleep that runs into the night as bedtime', () => {
    const asleep = [...before.filter((event) => event.id !== 'night-4'), sleep('tonight', at(4, '18:20'), null)];
    const rows = view(asleep, 4, '20:00').past!.rows;
    expect(rows.at(-1)).toMatchObject({ title: 'Asleep for the night', tag: '40m early' });
    expect(rows.filter((row) => row.kind === 'nap')).toHaveLength(4);
  });

  it('keeps bedtime when it is the only sleep logged', () => {
    const only = [sleep('tonight', at(4, '19:20'), null)];
    const now = new Date(at(4, '21:00'));
    const plan = bedtimePlan(only, now, { timeZone: TZ, night: NIGHT, birthDate: '2026-04-20' });
    expect(bedtimePlanView(plan, now, baby)!.past?.rows.map((row) => row.title)).toEqual(['Asleep for the night']);
  });

  it('has nothing to look back on when no sleep was logged today', () => {
    expect(view(days(3), 5, '15:00').past).toBeNull();
  });
});

describe('planMorning', () => {
  const morning = (usualWake: string, now = '03:00') => planMorning(ms(5, usualWake), ms(5, now), BEDTIME, USUAL);

  it('works back from bedtime to the range of wake-ups that suit it', () => {
    expect(morning('06:45')).toMatchObject({
      wakeFrom: at(5, '06:15'),
      wakeBy: at(5, '07:15'),
      landing: at(5, '20:00'),
    });
    const view = viewAt(morning('06:45'), '03:00');
    expect(view.summary).toMatchObject({
      title: 'Up around 6:45 am',
      sub: '6:15–7:15 am suits bedtime around 8:00 pm',
    });
    expect(view.night).toBe(true);
  });

  it('suggests starting only as early as bedtime needs', () => {
    const plan = morning('07:40');
    expect(plan.steps[0]).toMatchObject({ at: at(5, '07:15') });
    expect(viewAt(plan, '03:00').rows[0]!.hint).toContain('Might sleep until 7:40 am');
  });

  it('draws nothing on today and has no wind-down', () => {
    const window = { start: new Date(at(5, '00:00')), end: new Date(at(6, '00:00')) };
    expect(bedtimePlanBlocks(morning('06:45'), window, new Date(at(5, '03:00')), TZ)).toEqual([]);
    expect(windDownText(morning('06:45'), new Date(at(5, '03:00')), TZ)).toBeNull();
  });
});

describe('bedtimePlanView', () => {
  it('leads with the next step and chains the rest of the day', () => {
    const view = viewAt(awake('13:45', '15:00'), '15:00');
    expect(view.summary).toEqual({
      kind: 'nap',
      late: false,
      title: 'Nap around 3:20 pm',
      sub: 'up 4:05 · nap 5:40 · up 6:25 · bed 8:00',
    });
    expect(view.outlook).toEqual({ offTarget: false, text: 'On track for bedtime around 8:00 pm' });
    expect(view.bedtimeRange).toBe('7:30–8:30 pm is fine too');
    expect(view.rows.every((row) => row.hint === null)).toBe(true);
  });

  it('compares each step with the ideal worked back from bedtime', () => {
    const view = viewAt(awake('13:45', '15:35'), '15:35');
    expect(view.summary.title).toBe('Ready for a nap · usual time was 3:20 pm');
    expect(view.rows.at(-1)).toMatchObject({ time: '8:15 pm', hint: 'Ideal is 8:00 pm' });
  });

  it('says where bedtime is heading and what would bring it back', () => {
    const view = viewAt(lateDay(), '17:00');
    expect(view.outlook).toEqual({
      offTarget: true,
      text: 'Heading for bedtime around 8:50 pm. These times bring it back to around 8:30 pm',
    });
  });

  it('says what each change is', () => {
    expect(viewAt(lateDay(), '17:00').rows[1]!.hint).toContain('A shorter nap, about 25m');
    const early = awake('17:45', '17:50');
    expect(viewAt(early, '17:50').rows.at(-1)!.hint).toContain('Awake about 10m longer than usual');
  });

  it('shows where the day ends up if nothing changes', () => {
    const view = viewAt(lateDay(), '17:00');
    expect(view.unchanged?.outlook).toEqual({
      offTarget: true,
      text: 'If nothing changes, bedtime lands around 8:50 pm',
    });
    expect(view.unchanged?.rows.at(-1)).toMatchObject({ kind: 'bed', time: '8:50 pm' });
    expect(view.rows.at(-1)).toMatchObject({ kind: 'bed', time: '8:30 pm' });
  });

  it('never asks for an earlier wake-up just because the time was rounded', () => {
    const view = viewAt(napping('15:17', '15:30'), '15:30');
    expect(view.summary.title).toBe('Likely awake around 4:00 pm');
    expect(view.rows[1]!.title).toBe('Likely awake');
    expect(view.unchanged?.rows[1]!.title).toBe('Likely awake');
  });

  it('says when no changes are needed', () => {
    const view = viewAt(awake('13:45', '15:00'), '15:00');
    expect(view.unchanged?.outlook.text).toBe('No changes needed. Bedtime lands around 8:00 pm');
    expect(view.unchanged?.rows).toEqual(view.rows);
  });

  it('has nothing to compare when no sleep was logged', () => {
    expect(viewAt(planDay(null, ms(5, '15:00'), BEDTIME, USUAL), '15:00').unchanged).toBeNull();
  });

  it('says so when bedtime is out of reach', () => {
    const view = viewAt(napping('18:45', '19:25'), '19:25');
    expect(view.outlook.text).toMatch(/^Bedtime looks later today, around/);
    expect(view.timeline).toMatchObject({ late: true, title: 'Bedtime looks later' });
  });

  it('says how long a running nap can go on', () => {
    const view = viewAt(napping('15:18', '15:47'), '15:47');
    expect(view.summary.title).toBe('Likely awake around 4:05 pm');
    expect(view.rows[1]!.hint).toBe('Sleeping until 4:35 pm still fits bedtime by 8:30 pm');
  });

  it('softly suggests an earlier wake-up when that helps', () => {
    const plan = planDay({ kind: 'asleep', since: ms(5, '18:20') }, ms(5, '18:35'), BEDTIME, USUAL, 20, FOUR_NAPS);
    const view = viewAt(plan, '18:35');
    expect(view.summary.title).toMatch(/if you can$/);
    expect(view.rows[1]).toMatchObject({ title: 'Up if you can' });
  });

  it('never tells anyone to wake the baby', () => {
    for (const now of ['15:20', '16:00', '17:00', '18:00', '19:00']) {
      expect(JSON.stringify(viewAt(napping('15:18', now), now))).not.toContain('Wake Olivia');
    }
  });

  it('counts down the last stretch and the wind-down', () => {
    const view = viewAt(awake('18:25', '18:50'), '18:50');
    expect(view.summary.sub).toBe('Last stretch · 1h 10m to go');
    expect(view.rows[0]!.hint).toBe('Wind down from around 7:40 pm');
  });

  it('says when the times are typical for the age, and is never late with nothing logged', () => {
    const plan = planDay(null, ms(5, '15:35'), BEDTIME, { ...USUAL, napLengths: [], learned: false });
    const view = viewAt(plan, '15:35');
    expect(view.summary).toMatchObject({ late: false, sub: 'Typical for this age · bed 8:00 pm' });
    expect(view.typical).toBe(true);
  });

  it('is null without a plan', () => {
    expect(bedtimePlanView(null, new Date(at(5, '15:00')), baby)).toBeNull();
  });
});

describe('windDownText', () => {
  const text = (now: string, minutes = 20) =>
    windDownText(
      planDay({ kind: 'awake', since: ms(5, '18:25') }, ms(5, now), BEDTIME, USUAL, minutes),
      new Date(at(5, now)),
      TZ,
    );

  it('starts the set number of minutes before bed', () => {
    expect(text('19:39')).toBeNull();
    expect(text('19:40')).toBe('Time to wind down · bed around 8:00 pm');
    expect(text('19:20', 45)).toBe('Time to wind down · bed around 8:00 pm');
    expect(text('20:05')).toBe('Time to wind down · bed any time now');
  });

  it('is off at zero, before naps and without a plan', () => {
    expect(text('19:50', 0)).toBeNull();
    expect(windDownText(awake('13:45', '15:15'), new Date(at(5, '15:15')), TZ)).toBeNull();
    expect(windDownText(null, new Date(at(5, '19:50')), TZ)).toBeNull();
  });
});

describe('hiding the plan', () => {
  it('lasts until tomorrow morning from the day, and this morning from the night', () => {
    expect(planHiddenUntil(awake('13:45', '15:00'), new Date(at(5, '15:00')), TZ, 7 * 60)).toBe(at(6, '07:00'));
    expect(planHiddenUntil(awake('06:10', '06:20'), new Date(at(5, '06:20')), TZ, 7 * 60)).toBe(at(6, '07:00'));
    const night = planMorning(ms(5, '06:45'), ms(5, '03:00'), BEDTIME, USUAL);
    expect(planHiddenUntil(night, new Date(at(5, '03:00')), TZ, 7 * 60)).toBe(at(5, '07:00'));
  });

  it('ends on its own', () => {
    expect(isPlanHidden(at(6, '07:00'), new Date(at(5, '15:00')))).toBe(true);
    expect(isPlanHidden(at(6, '07:00'), new Date(at(6, '07:00')))).toBe(false);
    expect(isPlanHidden(null, new Date(at(5, '15:00')))).toBe(false);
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
  const hour = (frac: number) => Math.round(frac * 24 * 100) / 100;
  const blocks = (plan: BedtimePlan, now: string) =>
    bedtimePlanBlocks(plan, window, new Date(at(5, now)), TZ).map(
      (block) =>
        `${block.late ? 'late ' : ''}${block.kind} ${hour(block.startFrac)}-${hour(block.endFrac)} ${block.text}`,
    );

  it('draws each planned nap and the night to the end of the day', () => {
    expect(blocks(awake('13:45', '15:00'), '15:00')).toEqual([
      'nap 15.33-16.08 3:20–4:05',
      'nap 17.67-18.42 5:40–6:25',
      'bed 20-24 Bed around 8:00 pm',
    ]);
  });

  it('stretches a delayed nap from its usual time', () => {
    expect(blocks(awake('13:45', '15:35'), '15:35')[0]).toBe('late nap 15.33-16.33 3:20 · 15m past');
  });

  it('draws the rest of a running nap from now to the likely wake-up', () => {
    expect(blocks(napping('15:18', '15:47'), '15:47')[0]).toBe('nap 15.78-16.08 Up around 4:05');
  });

  it('leaves out what falls outside the day shown, and is empty without a plan', () => {
    const morning = { start: new Date(at(5, '00:00')), end: new Date(at(5, '17:00')) };
    expect(bedtimePlanBlocks(awake('13:45', '15:00'), morning, new Date(at(5, '15:00')), TZ)).toHaveLength(1);
    expect(bedtimePlanBlocks(null, window, new Date(at(5, '15:00')), TZ)).toEqual([]);
  });
});
