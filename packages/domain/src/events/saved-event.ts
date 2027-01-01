import { fitStretches } from './sleep-stretches';
import type { BabyEvent, EventDraft, EventMeta } from './types';

export function savedEvent(
  draft: EventDraft,
  options: { id: string; babyId: string; savedAt: string; previous?: BabyEvent },
): BabyEvent {
  const { id, babyId, savedAt, previous } = options;
  const isSession = draft.type === 'sleep' || draft.type === 'breast_feed' || draft.type === 'pump';
  const meta: EventMeta = {
    id,
    babyId,
    createdBy: previous?.createdBy ?? null,
    createdDevice: previous?.createdDevice ?? null,
    createdAt: previous?.createdAt ?? savedAt,
    // An open form compares this to spot changes from other devices, so your own save must not move it.
    updatedAt: previous?.updatedAt ?? savedAt,
    deletedAt: previous?.deletedAt ?? null,
    source: previous?.source ?? 'manual',
    sessionState: isSession && draft.endedAt !== null ? 'ended' : (previous?.sessionState ?? null),
    endedBy: previous?.endedBy ?? null,
    endedDevice: previous?.endedDevice ?? null,
    endRecordedAt: previous?.endRecordedAt ?? null,
  };
  const event: BabyEvent = { ...draft, ...meta, notes: draft.notes?.trim() || null };
  if (event.type !== 'sleep') return event;
  return { ...event, segments: fitStretches(event.segments, event.startedAt, event.endedAt) };
}
