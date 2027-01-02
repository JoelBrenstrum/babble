import { describe, expect, it } from 'vitest';
import { idealDay, pairInOrder } from './bedtime-day';

const M = 60_000;
const ms = (time: string) => Date.parse(`2026-10-05T${time}:00.000Z`);
const clock = (at: number) => new Date(at).toISOString().slice(11, 16);
const usual = { wakeWindowMs: 95 * M, napMs: 45 * M, napLengths: [] };

describe('idealDay', () => {
  const shape = (wake: string, bed: string) => {
    const day = idealDay(ms(wake), ms(bed), usual);
    return [clock(day.wake), ...day.naps.map((nap) => `${clock(nap.start)}-${clock(nap.end)}`), clock(day.bed)];
  };

  it('uses the usual wake windows when they fit', () => {
    expect(shape('06:45', '20:00')).toEqual([
      '06:45',
      '08:20-09:05',
      '10:40-11:25',
      '13:00-13:45',
      '15:20-16:05',
      '17:40-18:25',
      '20:00',
    ]);
  });

  it('spreads a small difference over the day instead of moving the morning', () => {
    expect(shape('07:00', '19:00')).toEqual([
      '07:00',
      '08:50-09:35',
      '11:20-12:05',
      '13:55-14:40',
      '16:25-17:10',
      '19:00',
    ]);
  });

  it('moves the morning when the wake windows would have to change too much', () => {
    const long = { wakeWindowMs: 240 * M, napMs: 90 * M, napLengths: [] };
    expect(clock(idealDay(ms('09:00'), ms('20:00'), long).wake)).not.toBe('09:00');
  });
});

describe('pairInOrder', () => {
  it('pairs in order when the counts match, however far the day has drifted', () => {
    expect(pairInOrder([12, 24, 36], [10, 20, 30])).toEqual([0, 1, 2]);
  });

  it('leaves out the extra nap rather than shifting the rest', () => {
    expect(pairInOrder([10, 15, 21, 30], [10, 20, 30])).toEqual([0, null, 1, 2]);
  });

  it('passes over a skipped nap', () => {
    expect(pairInOrder([11, 31], [10, 20, 30])).toEqual([0, 2]);
  });

  it('handles empty lists', () => {
    expect(pairInOrder([], [10])).toEqual([]);
    expect(pairInOrder([10], [])).toEqual([null]);
  });
});
