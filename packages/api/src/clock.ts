import type { BabbleClient } from './client';

let offsetMs = 0;
let bestRoundTripMs = Infinity;

export function computeClockOffset(sentAt: number, serverIso: string, receivedAt: number): number {
  return Date.parse(serverIso) - (sentAt + receivedAt) / 2;
}

export const clock = {
  now(): Date {
    return new Date(Date.now() + offsetMs);
  },
  offsetMs(): number {
    return offsetMs;
  },
  setOffset(value: number): void {
    offsetMs = value;
  },
  synced(): boolean {
    return bestRoundTripMs < Infinity;
  },
  tappedAt(): string | undefined {
    return clock.synced() ? clock.now().toISOString() : undefined;
  },
};

export function elapsedSinceDeviceTime(deviceMs: number, now: Date): number {
  return Math.max(0, now.getTime() - offsetMs - deviceMs);
}

export function resetClock(): void {
  offsetMs = 0;
  bestRoundTripMs = Infinity;
}

export type ClockSync = { ok: true; offsetMs: number } | { ok: false; offsetMs: number };

export const MAX_SYNC_ROUND_TRIP_MS = 5000;

// Each sample is only right to within half its round trip, so a slower one counts only when the two can't both be true.
export function isBetterOffset(measured: number, roundTripMs: number, current: number, bestMs: number): boolean {
  return roundTripMs <= bestMs || Math.abs(measured - current) > (roundTripMs + bestMs) / 2;
}

// Device clocks can be minutes out; live timers subtract a server start time, so they need the server's "now".
export async function syncClock(client: BabbleClient): Promise<number> {
  return (await trySyncClock(client)).offsetMs;
}

export async function trySyncClock(client: BabbleClient): Promise<ClockSync> {
  const sentAt = Date.now();
  const { data, error } = await client.rpc('server_time');
  const receivedAt = Date.now();
  const roundTripMs = receivedAt - sentAt;
  if (roundTripMs < 0) {
    // The device clock moved back mid-request, so the offset we have is wrong too.
    bestRoundTripMs = Infinity;
    return { ok: false, offsetMs };
  }
  if (error || typeof data !== 'string' || roundTripMs > MAX_SYNC_ROUND_TRIP_MS) {
    return { ok: false, offsetMs };
  }
  const measured = computeClockOffset(sentAt, data, receivedAt);
  if (isBetterOffset(measured, roundTripMs, offsetMs, bestRoundTripMs)) {
    offsetMs = measured;
    bestRoundTripMs = roundTripMs;
  }
  return { ok: true, offsetMs };
}
