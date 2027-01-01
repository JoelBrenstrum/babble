import { describe, expect, it } from 'vitest';
import { startedSession } from './started-session';

const startedAt = '2026-10-06T10:00:00.000Z';

describe('startedSession', () => {
  it('opens a feed on the chosen side', () => {
    expect(startedSession({ id: 'e', babyId: 'b', type: 'breast_feed', side: 'right', startedAt })).toMatchObject({
      id: 'e',
      babyId: 'b',
      startedAt,
      endedAt: null,
      sessionState: 'running',
      segments: [{ side: 'right', startedAt, endedAt: null }],
    });
  });

  it('starts a nap as one unbroken stretch', () => {
    expect(startedSession({ id: 'e', babyId: 'b', type: 'sleep', startedAt })).toMatchObject({
      endedAt: null,
      sessionState: null,
      segments: [],
    });
  });
});
