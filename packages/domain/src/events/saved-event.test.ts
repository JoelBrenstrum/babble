import { describe, expect, it } from 'vitest';
import { emptyDraft } from './drafts';
import { savedEvent } from './saved-event';
import type { BabyEvent, DraftOfType } from './types';

const SAVED_AT = '2026-10-06T10:00:00.000Z';
const options = { id: 'e1', babyId: 'b1', savedAt: SAVED_AT };
const nappy = { ...emptyDraft('nappy', new Date(SAVED_AT)), notes: '  red  ' };

describe('savedEvent', () => {
  it('turns a new draft into the entry the server will return', () => {
    expect(savedEvent(nappy, options)).toMatchObject({
      type: 'nappy',
      id: 'e1',
      babyId: 'b1',
      notes: 'red',
      source: 'manual',
      sessionState: null,
      createdAt: SAVED_AT,
      deletedAt: null,
    });
    expect(savedEvent({ ...nappy, notes: '   ' }, options).notes).toBeNull();
  });

  it('keeps who logged an entry and when it last changed while editing it', () => {
    const previous: BabyEvent = {
      ...savedEvent(nappy, { ...options, savedAt: '2026-10-05T10:00:00.000Z' }),
      createdBy: 'u1',
      source: 'huckleberry_csv',
    };
    expect(savedEvent({ ...nappy, notes: 'new' }, { ...options, previous })).toMatchObject({
      notes: 'new',
      createdBy: 'u1',
      source: 'huckleberry_csv',
      createdAt: '2026-10-05T10:00:00.000Z',
      updatedAt: '2026-10-05T10:00:00.000Z',
    });
  });

  it('marks a finished session as ended and trims sleep stretches to the nap', () => {
    const draft: DraftOfType<'sleep'> = {
      ...(emptyDraft('sleep', new Date(SAVED_AT)) as DraftOfType<'sleep'>),
      startedAt: '2026-10-06T09:00:00.000Z',
      endedAt: '2026-10-06T09:30:00.000Z',
      segments: [{ startedAt: '2026-10-06T09:00:00.000Z', endedAt: '2026-10-06T09:45:00.000Z' }],
    };
    expect(savedEvent(draft, options)).toMatchObject({
      sessionState: 'ended',
      segments: [{ startedAt: '2026-10-06T09:00:00.000Z', endedAt: '2026-10-06T09:30:00.000Z' }],
    });
  });
});
