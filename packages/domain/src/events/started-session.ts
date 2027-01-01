import type { SessionType } from '../trackers';
import { emptyDraft } from './drafts';
import type { BabyEvent, Side } from './types';

export function startedSession(options: {
  id: string;
  babyId: string;
  type: SessionType;
  side?: Side;
  startedAt: string;
}): BabyEvent {
  const { id, babyId, type, side = 'left', startedAt } = options;
  const event: BabyEvent = {
    ...emptyDraft(type, new Date(startedAt)),
    id,
    babyId,
    startedAt,
    endedAt: null,
    createdBy: null,
    createdDevice: null,
    createdAt: startedAt,
    updatedAt: startedAt,
    deletedAt: null,
    source: 'manual',
    sessionState: type === 'sleep' ? null : 'running',
    endedBy: null,
    endedDevice: null,
    endRecordedAt: null,
  };
  if (event.type !== 'breast_feed' && event.type !== 'pump') return event;
  return { ...event, segments: [{ side, startedAt, endedAt: null }] };
}
