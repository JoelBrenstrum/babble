import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  clock,
  computeClockOffset,
  elapsedSinceDeviceTime,
  isBetterOffset,
  resetClock,
  syncClock,
  trySyncClock,
} from './clock';
import { fakeClient } from './test-utils';

afterEach(() => {
  resetClock();
  vi.useRealTimers();
});

describe('computeClockOffset', () => {
  it('compares the server time with the middle of the round trip', () => {
    const sentAt = Date.parse('2026-10-06T10:00:00.000Z');
    const receivedAt = sentAt + 200;
    expect(computeClockOffset(sentAt, '2026-10-06T10:02:00.100Z', receivedAt)).toBe(120_000);
    expect(computeClockOffset(sentAt, '2026-10-06T09:59:00.100Z', receivedAt)).toBe(-60_000);
  });
});

describe('syncClock', () => {
  it('shifts clock.now() by the measured offset', async () => {
    vi.useFakeTimers({ now: new Date('2026-10-06T10:00:00Z'), toFake: ['Date'] });
    const { client, requests } = fakeClient(() => ({ body: '2026-10-06T10:02:00Z' }));
    const offset = await syncClock(client);
    expect(requests[0]!.url.pathname).toBe('/rest/v1/rpc/server_time');
    expect(offset).toBe(120_000);
    expect(clock.now().toISOString()).toBe('2026-10-06T10:02:00.000Z');
  });

  it('keeps the previous offset when the request fails', async () => {
    clock.setOffset(5000);
    const { client } = fakeClient(() => ({ status: 500, body: { message: 'down' } }));
    expect(await syncClock(client)).toBe(5000);
  });
});

describe('trySyncClock', () => {
  it('reports success with the new offset', async () => {
    vi.useFakeTimers({ now: new Date('2026-10-06T10:00:00Z'), toFake: ['Date'] });
    const { client } = fakeClient(() => ({ body: '2026-10-06T10:02:00Z' }));
    expect(await trySyncClock(client)).toEqual({ ok: true, offsetMs: 120_000 });
  });

  it('reports failure and keeps the previous offset', async () => {
    clock.setOffset(5000);
    const { client } = fakeClient(() => ({ status: 500, body: { message: 'down' } }));
    expect(await trySyncClock(client)).toEqual({ ok: false, offsetMs: 5000 });
  });
});

describe('isBetterOffset', () => {
  it('takes a faster round trip', () => {
    expect(isBetterOffset(1000, 100, 1040, 200)).toBe(true);
  });

  it('ignores a slow round trip that agrees with what is known', () => {
    expect(isBetterOffset(3000, 4000, 1040, 100)).toBe(false);
  });

  it('ignores a slow round trip that only disagrees within both samples’ error', () => {
    expect(isBetterOffset(-1999, 4000, 40, 100)).toBe(false);
    expect(isBetterOffset(-2011, 4000, 40, 100)).toBe(true);
  });

  it('takes a slow round trip that proves the device clock has moved', () => {
    expect(isBetterOffset(60_000, 4000, 1040, 100)).toBe(true);
  });
});

describe('tappedAt', () => {
  it('leaves the time to the server until the clock has synced', async () => {
    vi.useFakeTimers({ now: new Date('2026-10-06T10:00:00Z'), toFake: ['Date'] });
    expect(clock.tappedAt()).toBeUndefined();
    await syncClock(fakeClient(() => ({ body: '2026-10-06T10:02:00Z' })).client);
    expect(clock.tappedAt()).toBe('2026-10-06T10:02:00.000Z');
  });

  it('leaves the time to the server again when the device clock moves back during a sync', async () => {
    vi.useFakeTimers({ now: new Date('2026-10-06T10:00:00Z'), toFake: ['Date'] });
    const steady = fakeClient(() => ({ body: new Date().toISOString() })).client;
    await syncClock(steady);
    const movedBack = fakeClient(() => {
      vi.setSystemTime(new Date('2026-10-06T09:00:00Z'));
      return { body: '2026-10-06T10:00:00Z' };
    }).client;
    expect(await trySyncClock(movedBack)).toEqual({ ok: false, offsetMs: 0 });
    expect(clock.tappedAt()).toBeUndefined();

    await syncClock(fakeClient(() => ({ body: '2026-10-06T10:00:00Z' })).client);
    expect(clock.tappedAt()).toBe('2026-10-06T10:00:00.000Z');
  });
});

describe('elapsedSinceDeviceTime', () => {
  it('measures from a device timestamp and never goes negative', () => {
    vi.useFakeTimers({ now: new Date('2026-10-06T10:00:00Z'), toFake: ['Date'] });
    clock.setOffset(120_000);
    const tapped = Date.now() - 3000;
    expect(elapsedSinceDeviceTime(tapped, clock.now())).toBe(3000);
    expect(elapsedSinceDeviceTime(Date.now() + 500, clock.now())).toBe(0);
  });
});

describe('resetClock', () => {
  it('drops the offset', () => {
    clock.setOffset(9000);
    resetClock();
    expect(clock.offsetMs()).toBe(0);
  });
});
