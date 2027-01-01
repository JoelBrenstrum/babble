import { describe, expect, it } from 'vitest';
import {
  applySessionAction,
  canMoveSwitch,
  discardNeedsConfirmation,
  EARLIER_START_OPTIONS_MIN,
  earlierEnd,
  earlierStart,
  earliestEnd,
  endChangeError,
  pickedPastTime,
  sessionNoun,
  stampAction,
  startChangeError,
  suggestedEnd,
  switchChangeError,
  trimIdleSwitch,
} from './session-actions';
import { makeEvent } from './test-events';

const NOW = new Date('2026-10-06T10:20:00Z');
const running = makeEvent('breast_feed', {
  startedAt: '2026-10-06T10:00:00Z',
  endedAt: null,
  sessionState: 'running',
  segments: [{ side: 'left', startedAt: '2026-10-06T10:00:00Z', endedAt: null }],
});

describe('stampAction', () => {
  const tapped = '2026-10-06T10:05:00Z';

  it('adds the tap time, which the action then uses', () => {
    const action = stampAction(running, { kind: 'pause' }, tapped);
    expect(action).toEqual({ kind: 'pause', at: tapped });
    const next = applySessionAction(running, action, NOW);
    expect(next.type === 'breast_feed' && next.segments[0]!.endedAt).toBe(tapped);
  });

  it('never goes back past what is already recorded', () => {
    expect(stampAction(running, { kind: 'end' }, '2026-10-06T09:59:59Z')).toEqual({
      kind: 'end',
      at: '2026-10-06T10:00:00Z',
    });
  });

  it('keeps a chosen time and leaves the action alone without a tap time', () => {
    const chosen = { kind: 'end', at: '2026-10-06T10:10:00Z' } as const;
    expect(stampAction(running, chosen, tapped)).toBe(chosen);
    expect(stampAction(running, { kind: 'resume' }, undefined)).toEqual({ kind: 'resume' });
  });
});

describe('applySessionAction', () => {
  it('switches side by closing the open segment', () => {
    const next = applySessionAction(running, { kind: 'switch', side: 'right' }, NOW);
    expect(next.type === 'breast_feed' && next.segments).toEqual([
      { side: 'left', startedAt: '2026-10-06T10:00:00Z', endedAt: NOW.toISOString() },
      { side: 'right', startedAt: NOW.toISOString(), endedAt: null },
    ]);
  });

  it('ignores a switch to the current side', () => {
    expect(applySessionAction(running, { kind: 'switch', side: 'left' }, NOW)).toBe(running);
  });

  it('pauses and resumes on the last side', () => {
    const paused = applySessionAction(running, { kind: 'pause' }, NOW);
    expect(paused.sessionState).toBe('paused');
    const resumed = applySessionAction(paused, { kind: 'resume' }, new Date('2026-10-06T10:23:00Z'));
    expect(resumed.type === 'breast_feed' && resumed.segments.at(-1)).toEqual({
      side: 'left',
      startedAt: '2026-10-06T10:23:00.000Z',
      endedAt: null,
    });
  });

  it('ends at the last segment end when finished while paused', () => {
    const paused = applySessionAction(running, { kind: 'pause' }, NOW);
    const ended = applySessionAction(paused, { kind: 'end' }, new Date('2026-10-06T10:40:00Z'));
    expect(ended).toMatchObject({ endedAt: NOW.toISOString(), sessionState: 'ended' });
  });

  it('ends a sleep now', () => {
    const sleep = makeEvent('sleep', { startedAt: '2026-10-06T09:00:00Z', endedAt: null });
    expect(applySessionAction(sleep, { kind: 'end' }, NOW).endedAt).toBe(NOW.toISOString());
    expect(applySessionAction(sleep, { kind: 'switch', side: 'left' }, NOW)).toBe(sleep);
  });

  it('pauses and resumes a nap as stretches of sleep, and ends a paused nap when it was paused', () => {
    const sleep = makeEvent('sleep', { startedAt: '2026-10-06T09:00:00Z', endedAt: null });
    const paused = applySessionAction(sleep, { kind: 'pause' }, new Date('2026-10-06T09:40:00Z'));
    expect(paused).toMatchObject({
      sessionState: 'paused',
      segments: [{ startedAt: '2026-10-06T09:00:00Z', endedAt: '2026-10-06T09:40:00.000Z' }],
    });
    expect(applySessionAction(sleep, { kind: 'resume' }, NOW)).toBe(sleep);
    const resumed = applySessionAction(paused, { kind: 'resume' }, new Date('2026-10-06T09:50:00Z'));
    expect(resumed.type === 'sleep' && resumed.segments.at(-1)).toEqual({
      startedAt: '2026-10-06T09:50:00.000Z',
      endedAt: null,
    });
    expect(applySessionAction(paused, { kind: 'end' }, NOW).endedAt).toBe('2026-10-06T09:40:00.000Z');
    expect(applySessionAction(resumed, { kind: 'end' }, NOW).endedAt).toBe(NOW.toISOString());
  });

  it('leaves finished events alone', () => {
    const done = { ...running, endedAt: '2026-10-06T10:10:00Z' };
    expect(applySessionAction(done, { kind: 'switch', side: 'right' }, NOW)).toBe(done);
  });
});

describe('discardNeedsConfirmation', () => {
  it('confirms once a session has run for a minute', () => {
    const startedAt = '2026-10-06T10:00:00Z';
    expect(discardNeedsConfirmation({ startedAt }, new Date('2026-10-06T10:00:59Z'))).toBe(false);
    expect(discardNeedsConfirmation({ startedAt }, new Date('2026-10-06T10:01:00Z'))).toBe(true);
  });
});

describe('sessionNoun', () => {
  it('names sessions the way parents do', () => {
    expect(sessionNoun('sleep')).toBe('nap');
    expect(sessionNoun('breast_feed')).toBe('feed');
    expect(sessionNoun('pump')).toBe('pump');
  });
});

describe('changing the start of a running session', () => {
  it('moves the feed and its first side earlier', () => {
    const next = applySessionAction(running, { kind: 'set-start', startedAt: '2026-10-06T09:50:00.000Z' }, NOW);
    expect(next.startedAt).toBe('2026-10-06T09:50:00.000Z');
    expect(next.type === 'breast_feed' && next.segments[0]?.startedAt).toBe('2026-10-06T09:50:00.000Z');
  });

  it('moves only the first side when there are several', () => {
    const switched = applySessionAction(running, { kind: 'switch', side: 'right' }, NOW);
    const next = applySessionAction(switched, { kind: 'set-start', startedAt: '2026-10-06T09:55:00.000Z' }, NOW);
    expect(next.type === 'breast_feed' && next.segments.map((s) => s.startedAt)).toEqual([
      '2026-10-06T09:55:00.000Z',
      NOW.toISOString(),
    ]);
  });

  it('moves a nap start', () => {
    const nap = makeEvent('sleep', { startedAt: '2026-10-06T10:00:00Z', endedAt: null, sessionState: 'running' });
    const next = applySessionAction(nap, { kind: 'set-start', startedAt: '2026-10-06T09:00:00.000Z' }, NOW);
    expect(next.startedAt).toBe('2026-10-06T09:00:00.000Z');
  });

  it('ignores an invalid start', () => {
    expect(applySessionAction(running, { kind: 'set-start', startedAt: '2026-10-06T11:00:00Z' }, NOW)).toBe(running);
  });

  it('rejects future starts and starts after the first side ended', () => {
    expect(startChangeError(running, '2026-10-06T10:30:00Z', NOW)).toBe("The start can't be in the future.");
    const switched = applySessionAction(running, { kind: 'switch', side: 'right' }, new Date('2026-10-06T10:05:00Z'));
    expect(startChangeError(switched, '2026-10-06T10:06:00Z', NOW)).toBe(
      'The start must be before the first side ended.',
    );
    expect(startChangeError(switched, '2026-10-06T09:30:00Z', NOW)).toBeNull();
    expect(startChangeError(running, 'nonsense', NOW)).toBe('Pick a start time.');
  });

  it('offers starts earlier than the current one', () => {
    expect(earlierStart(running, 10)).toBe('2026-10-06T09:50:00.000Z');
    expect(earlierStart(running, 1)).toBe('2026-10-06T09:59:00.000Z');
    expect(EARLIER_START_OPTIONS_MIN).toEqual([1, 2, 5, 10, 15]);
  });
});

describe('pickedPastTime', () => {
  const now = new Date('2026-10-11T12:10:00Z');

  it('reads a time later today as the same time yesterday', () => {
    expect(pickedPastTime('2026-10-11T23:45:00Z', now)).toBe('2026-10-10T23:45:00.000Z');
  });

  it('keeps times that are already in the past, and anything more than a day ahead', () => {
    expect(pickedPastTime('2026-10-11T12:05:00Z', now)).toBe('2026-10-11T12:05:00Z');
    expect(pickedPastTime('2026-10-13T09:00:00Z', now)).toBe('2026-10-13T09:00:00Z');
    expect(pickedPastTime('', now)).toBe('');
  });

  it('shifts by a calendar day in the baby timezone across a daylight saving change', () => {
    const afterChange = new Date('2026-09-27T00:30:00Z');
    expect(pickedPastTime('2026-09-27T10:45:00Z', afterChange, 'Pacific/Auckland')).toBe('2026-09-26T11:45:00.000Z');
    expect(pickedPastTime('2026-09-27T10:45:00Z', afterChange)).toBe('2026-09-26T10:45:00.000Z');
  });
});

describe('ending a running session earlier', () => {
  const nap = makeEvent('sleep', { startedAt: '2026-10-06T09:00:00Z', endedAt: null, sessionState: 'running' });
  const paused = makeEvent('breast_feed', {
    startedAt: '2026-10-06T09:40:00Z',
    endedAt: null,
    sessionState: 'paused',
    segments: [{ side: 'left', startedAt: '2026-10-06T09:40:00Z', endedAt: '2026-10-06T09:55:00Z' }],
  });

  it('ends a nap at the chosen time, never later than now', () => {
    expect(applySessionAction(nap, { kind: 'end', at: earlierEnd(NOW, 15) }, NOW).endedAt).toBe(
      '2026-10-06T10:05:00.000Z',
    );
    expect(applySessionAction(nap, { kind: 'end', at: '2026-10-06T11:00:00Z' }, NOW).endedAt).toBe(NOW.toISOString());
  });

  it('closes the open side at the chosen time', () => {
    const next = applySessionAction(running, { kind: 'end', at: '2026-10-06T10:12:00.000Z' }, NOW);
    expect(next.endedAt).toBe('2026-10-06T10:12:00.000Z');
    expect(next.type === 'breast_feed' && next.segments[0]!.endedAt).toBe('2026-10-06T10:12:00.000Z');
  });

  it('allows ends back to the nap start, the open side start or the last side start', () => {
    expect(earliestEnd(nap)).toBe('2026-10-06T09:00:00Z');
    expect(earliestEnd(running)).toBe('2026-10-06T10:00:00Z');
    expect(earliestEnd(paused)).toBe('2026-10-06T09:40:00Z');
  });

  it('ends a paused feed earlier than the pause, dropping the idle gap and cutting the last side short', () => {
    expect(suggestedEnd(paused, NOW)).toBe('2026-10-06T09:55:00Z');
    expect(endChangeError(paused, earlierEnd(NOW, 30), NOW)).toBeNull();
    expect(endChangeError(paused, '2026-10-06T09:39:00Z', NOW)).toBe("The end can't be before the last side started.");
    const ended = applySessionAction(paused, { kind: 'end', at: '2026-10-06T09:50:00Z' }, NOW);
    expect(ended).toMatchObject({
      endedAt: '2026-10-06T09:50:00.000Z',
      sessionState: 'ended',
      segments: [{ side: 'left', startedAt: '2026-10-06T09:40:00Z', endedAt: '2026-10-06T09:50:00Z' }],
    });
    expect(applySessionAction(paused, { kind: 'end', at: '2026-10-06T10:00:00Z' }, NOW).endedAt).toBe(
      '2026-10-06T09:55:00.000Z',
    );
  });

  it('ends a paused nap earlier than the pause, cutting its last stretch short', () => {
    const pausedNap = makeEvent('sleep', {
      startedAt: '2026-10-06T09:00:00Z',
      endedAt: null,
      sessionState: 'paused',
      segments: [
        { startedAt: '2026-10-06T09:00:00Z', endedAt: '2026-10-06T09:30:00Z' },
        { startedAt: '2026-10-06T09:40:00Z', endedAt: '2026-10-06T10:10:00Z' },
      ],
    });
    expect(earliestEnd(pausedNap)).toBe('2026-10-06T09:40:00Z');
    expect(suggestedEnd(pausedNap, NOW)).toBe('2026-10-06T10:10:00Z');
    expect(endChangeError(pausedNap, '2026-10-06T09:55:00Z', NOW)).toBeNull();
    expect(endChangeError(pausedNap, '2026-10-06T09:35:00Z', NOW)).toBe("The end can't be before the nap resumed.");
    const ended = applySessionAction(pausedNap, { kind: 'end', at: '2026-10-06T09:55:00Z' }, NOW);
    expect(ended.endedAt).toBe('2026-10-06T09:55:00.000Z');
    expect(ended.type === 'sleep' && ended.segments.map((segment) => segment.endedAt)).toEqual([
      '2026-10-06T09:30:00Z',
      '2026-10-06T09:55:00Z',
    ]);
    expect(applySessionAction(pausedNap, { kind: 'end', at: '2026-10-06T10:15:00Z' }, NOW).endedAt).toBe(
      '2026-10-06T10:10:00.000Z',
    );
  });

  it('suggests five minutes ago, or the earliest allowed end if that is later', () => {
    expect(suggestedEnd(nap, NOW)).toBe('2026-10-06T10:15:00.000Z');
    expect(suggestedEnd(running, new Date('2026-10-06T10:02:00Z'))).toBe('2026-10-06T10:00:00Z');
  });

  it('explains ends that are too early or in the future', () => {
    expect(endChangeError(nap, '2026-10-06T09:30:00Z', NOW)).toBeNull();
    expect(endChangeError(nap, '2026-10-06T08:59:00Z', NOW)).toBe("The end can't be before the nap started.");
    expect(endChangeError(nap, '2026-10-06T10:21:00Z', NOW)).toBe("The end can't be in the future.");
    expect(endChangeError(running, '2026-10-06T09:59:00Z', NOW)).toBe(
      "The end can't be before the current side started.",
    );
    expect(endChangeError(paused, '2026-10-06T09:50:00Z', NOW)).toBeNull();
    expect(endChangeError(nap, 'nonsense', NOW)).toBe('Pick an end time.');
  });
});

describe('moving a switch earlier', () => {
  const forgotAfterPause = makeEvent('breast_feed', {
    startedAt: '2026-10-06T09:50:00Z',
    endedAt: null,
    sessionState: 'running',
    segments: [
      { side: 'left', startedAt: '2026-10-06T09:50:00Z', endedAt: '2026-10-06T10:00:00Z' },
      { side: 'right', startedAt: '2026-10-06T10:15:00Z', endedAt: null },
    ],
  });
  const tappedLate = makeEvent('breast_feed', {
    startedAt: '2026-10-06T09:50:00Z',
    endedAt: null,
    sessionState: 'running',
    segments: [
      { side: 'left', startedAt: '2026-10-06T09:50:00Z', endedAt: '2026-10-06T10:18:00Z' },
      { side: 'right', startedAt: '2026-10-06T10:18:00Z', endedAt: null },
    ],
  });

  it('starts the second side earlier, shrinking the idle gap after a pause', () => {
    const next = applySessionAction(forgotAfterPause, { kind: 'set-switch', at: '2026-10-06T10:01:00Z' }, NOW);
    expect(next.type === 'breast_feed' && next.segments).toEqual([
      { side: 'left', startedAt: '2026-10-06T09:50:00Z', endedAt: '2026-10-06T10:00:00Z' },
      { side: 'right', startedAt: '2026-10-06T10:01:00Z', endedAt: null },
    ]);
  });

  it('ends the first side when the second one starts if the switch was tapped late', () => {
    const next = applySessionAction(tappedLate, { kind: 'set-switch', at: '2026-10-06T10:08:00Z' }, NOW);
    expect(next.type === 'breast_feed' && next.segments).toEqual([
      { side: 'left', startedAt: '2026-10-06T09:50:00Z', endedAt: '2026-10-06T10:08:00Z' },
      { side: 'right', startedAt: '2026-10-06T10:08:00Z', endedAt: null },
    ]);
  });

  it('explains switches that are not allowed and ignores them', () => {
    expect(switchChangeError(tappedLate, '2026-10-06T10:08:00Z', NOW)).toBeNull();
    expect(switchChangeError(tappedLate, '2026-10-06T10:19:00Z', NOW)).toBe('Pick a time before the switch.');
    expect(switchChangeError(tappedLate, '2026-10-06T09:49:00Z', NOW)).toBe(
      'The switch must be after the previous side started.',
    );
    expect(switchChangeError(tappedLate, '2026-10-06T10:25:00Z', NOW)).toBe("The switch can't be in the future.");
    expect(switchChangeError(running, '2026-10-06T10:05:00Z', NOW)).toBe("There's no switch to move yet.");
    expect(applySessionAction(tappedLate, { kind: 'set-switch', at: '2026-10-06T09:40:00Z' }, NOW)).toBe(tappedLate);
  });

  it('only offers the move on running feeds and pumps that have switched', () => {
    expect(canMoveSwitch(tappedLate)).toBe(true);
    expect(canMoveSwitch(running)).toBe(false);
    expect(canMoveSwitch({ ...tappedLate, endedAt: '2026-10-06T10:20:00Z' })).toBe(false);
    expect(canMoveSwitch(makeEvent('sleep', { endedAt: null }))).toBe(false);
    expect(
      canMoveSwitch(
        makeEvent('sleep', {
          endedAt: null,
          segments: [
            { startedAt: '2026-10-06T09:00:00Z', endedAt: '2026-10-06T09:40:00Z' },
            { startedAt: '2026-10-06T09:50:00Z', endedAt: null },
          ],
        }),
      ),
    ).toBe(true);
  });

  it('trims a minute of idle at a time, and never past the end of the previous side', () => {
    expect(trimIdleSwitch(forgotAfterPause, NOW)).toBe('2026-10-06T10:14:00.000Z');
    const nearlyClosed = applySessionAction(forgotAfterPause, { kind: 'set-switch', at: '2026-10-06T10:00:30Z' }, NOW);
    expect(trimIdleSwitch(nearlyClosed, NOW)).toBe('2026-10-06T10:00:00.000Z');
    expect(trimIdleSwitch(tappedLate, NOW)).toBeNull();
    expect(trimIdleSwitch(running, NOW)).toBeNull();
  });
});

describe('taking awake time off a live nap', () => {
  const resumed = makeEvent('sleep', {
    startedAt: '2026-10-06T09:00:00Z',
    endedAt: null,
    sessionState: 'running',
    segments: [
      { startedAt: '2026-10-06T09:00:00Z', endedAt: '2026-10-06T09:40:00Z' },
      { startedAt: '2026-10-06T09:50:00Z', endedAt: null },
    ],
  });

  it('resumes sleep a minute earlier each time, down to when the baby woke', () => {
    expect(trimIdleSwitch(resumed, NOW)).toBe('2026-10-06T09:49:00.000Z');
    const next = applySessionAction(resumed, { kind: 'set-switch', at: '2026-10-06T09:49:00.000Z' }, NOW);
    expect(next.type === 'sleep' && next.segments).toEqual([
      { startedAt: '2026-10-06T09:00:00Z', endedAt: '2026-10-06T09:40:00Z' },
      { startedAt: '2026-10-06T09:49:00.000Z', endedAt: null },
    ]);
    const almost = applySessionAction(resumed, { kind: 'set-switch', at: '2026-10-06T09:40:20Z' }, NOW);
    expect(trimIdleSwitch(almost, NOW)).toBe('2026-10-06T09:40:00.000Z');
  });
});
