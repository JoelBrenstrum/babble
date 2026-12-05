import {
  fitStretches,
  type AlertDetails,
  type AlertEnd,
  type BabyEvent,
  type EventDraft,
  type EventSource,
  type EventType,
  type MergeableType,
  type SessionAction,
  type SessionMerge,
  type Side,
  type PumpDetails,
  type SleepDetails,
  type SleepQuality,
  type TimedSegment,
} from '@babble/domain';
import type { QueryData } from '@supabase/supabase-js';
import type { BabbleClient } from './client';
import type { Json } from './database.types';
import { unwrap, unwrapMaybe, unwrapVoid } from './errors';
import { paginate } from './paginate';
import { clock } from './clock';

export const EVENT_SELECT =
  '*, sleep:sleep_details(*), alert:alert_details(*), bottle:bottle_details(*), solids:solids_details(*), nappy:nappy_details(*), pump:pump_details(*), growth:growth_details(*), custom:custom_details(*), session:session_details(*), segments:timed_segments(*)';

function selectEvents(client: BabbleClient) {
  return client.from('events').select(EVENT_SELECT);
}

export type EventRow = QueryData<ReturnType<typeof selectEvents>>[number];

export function rowToEvent(row: EventRow): BabyEvent {
  const meta = {
    id: row.id,
    babyId: row.baby_id,
    createdBy: row.created_by,
    createdDevice: row.created_device,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    deletedAt: row.deleted_at,
    source: row.source,
    sessionState: row.session?.state ?? null,
    endedBy: row.ended_by,
    endedDevice: row.ended_device,
    endRecordedAt: row.end_recorded_at,
    startedAt: row.started_at,
    endedAt: row.ended_at,
    notes: row.notes,
  };
  const ordered = [...(row.segments ?? [])].sort((a, b) => Date.parse(a.started_at) - Date.parse(b.started_at));
  const segments: TimedSegment[] = ordered.flatMap((segment) =>
    segment.side ? [{ side: segment.side, startedAt: segment.started_at, endedAt: segment.ended_at }] : [],
  );
  const stretches = ordered.map((segment) => ({ startedAt: segment.started_at, endedAt: segment.ended_at }));

  switch (row.type) {
    case 'sleep':
      return {
        ...meta,
        type: 'sleep',
        details: {
          locations: row.sleep?.locations ?? [],
          fallAsleep: row.sleep?.fall_asleep ?? null,
          startMoods: row.sleep?.start_moods ?? [],
          endMoods: row.sleep?.end_moods ?? [],
          wokenByCarer: row.sleep?.woken_by_carer ?? false,
          quality: (row.sleep?.quality ?? null) as SleepQuality | null,
        },
        segments: stretches,
      };
    case 'alert':
      return {
        ...meta,
        type: 'alert',
        details: { activities: row.alert?.activities ?? [], endedBy: row.alert?.ended_by ?? null },
      };
    case 'breast_feed':
      return { ...meta, type: 'breast_feed', segments };
    case 'bottle':
      return {
        ...meta,
        type: 'bottle',
        details: {
          content: row.bottle?.content ?? 'breast_milk',
          amountMl: row.bottle?.amount_ml ?? null,
          amountLeftMl: row.bottle?.amount_left_ml ?? null,
        },
      };
    case 'solids':
      return {
        ...meta,
        type: 'solids',
        details: {
          foods: row.solids?.foods ?? [],
          amount: row.solids?.amount ?? null,
          reaction: row.solids?.reaction ?? null,
        },
      };
    case 'nappy':
      return {
        ...meta,
        type: 'nappy',
        details: {
          wet: row.nappy?.wet ?? false,
          dirty: row.nappy?.dirty ?? false,
          wetSize: row.nappy?.wet_size ?? null,
          pooSize: row.nappy?.poo_size ?? null,
          pooColours: row.nappy?.poo_colours ?? [],
          pooTextures: row.nappy?.poo_textures ?? [],
          rash: row.nappy?.rash ?? false,
        },
      };
    case 'pump':
      return {
        ...meta,
        type: 'pump',
        segments,
        details: {
          leftMl: row.pump?.left_ml ?? null,
          rightMl: row.pump?.right_ml ?? null,
          totalMl: row.pump?.total_ml ?? null,
        },
      };
    case 'growth':
      return {
        ...meta,
        type: 'growth',
        details: {
          weightG: row.growth?.weight_g ?? null,
          lengthMm: row.growth?.length_mm ?? null,
          headCircumferenceMm: row.growth?.head_circumference_mm ?? null,
        },
      };
    case 'custom':
      return {
        ...meta,
        type: 'custom',
        details: {
          title: row.custom?.title ?? '',
          description: row.custom?.description ?? '',
          kind: row.custom?.kind ?? 'note',
          amount: row.custom?.amount ?? null,
          unit: row.custom?.unit ?? null,
        },
      };
  }
}

export function sleepDetailsPayload(details: SleepDetails) {
  return {
    locations: details.locations,
    fall_asleep: details.fallAsleep,
    start_moods: details.startMoods,
    end_moods: details.endMoods,
    woken_by_carer: details.wokenByCarer,
    quality: details.quality,
  };
}

export type SleepChanges = Partial<SleepDetails> & { notes?: string | null };

const SLEEP_CHANGE_KEYS = {
  locations: 'locations',
  fallAsleep: 'fall_asleep',
  startMoods: 'start_moods',
  endMoods: 'end_moods',
  wokenByCarer: 'woken_by_carer',
  quality: 'quality',
  notes: 'notes',
} as const;

export function sleepChangesPayload(changes: SleepChanges): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(SLEEP_CHANGE_KEYS)
      .filter(([key]) => key in changes)
      .map(([key, column]) => [column, changes[key as keyof SleepChanges] ?? null]),
  );
}

export async function saveSleepDetails(client: BabbleClient, eventId: string, changes: SleepChanges): Promise<void> {
  unwrapVoid(
    await client.rpc('save_sleep_details', {
      target_event_id: eventId,
      changes: sleepChangesPayload(changes) as Json,
    }),
  );
}

export type AlertChanges = Partial<AlertDetails> & { notes?: string | null };

export function alertChangesPayload(changes: AlertChanges): Record<string, unknown> {
  return {
    ...('activities' in changes ? { activities: changes.activities ?? [] } : {}),
    ...('endedBy' in changes ? { ended_by: changes.endedBy ?? null } : {}),
    ...('notes' in changes ? { notes: changes.notes ?? null } : {}),
  };
}

export async function saveAlertDetails(client: BabbleClient, eventId: string, changes: AlertChanges): Promise<void> {
  unwrapVoid(
    await client.rpc('save_alert_details', {
      target_event_id: eventId,
      changes: alertChangesPayload(changes) as Json,
    }),
  );
}

export async function endAlert(
  client: BabbleClient,
  eventId: string,
  reason: AlertEnd | null,
  endAt?: string,
): Promise<string | null> {
  return unwrapMaybe(
    await client.rpc('end_alert', {
      target_event_id: eventId,
      ...(reason ? { reason } : {}),
      ...(endAt ? { end_at: endAt } : {}),
    }),
  );
}

export type PumpAmountChanges = Partial<Pick<PumpDetails, 'leftMl' | 'rightMl'>>;

export function pumpAmountsPayload(changes: PumpAmountChanges): Record<string, number | null> {
  return {
    ...('leftMl' in changes ? { left_ml: changes.leftMl ?? null } : {}),
    ...('rightMl' in changes ? { right_ml: changes.rightMl ?? null } : {}),
  };
}

export async function savePumpAmounts(
  client: BabbleClient,
  eventId: string,
  changes: PumpAmountChanges,
): Promise<void> {
  unwrapVoid(
    await client.rpc('save_pump_amounts', {
      target_event_id: eventId,
      changes: pumpAmountsPayload(changes) as Json,
    }),
  );
}

export function draftToPayload(
  draft: EventDraft,
  options: { babyId: string; id?: string; source?: EventSource; sourceRef?: string },
) {
  const base = {
    ...(options.id ? { id: options.id } : {}),
    baby_id: options.babyId,
    type: draft.type,
    started_at: draft.startedAt,
    ended_at: draft.endedAt,
    notes: draft.notes,
    ...(options.source ? { source: options.source } : {}),
    ...(options.sourceRef ? { source_ref: options.sourceRef } : {}),
  };
  const segments = (list: TimedSegment[]) =>
    list.map((segment) => ({ side: segment.side, started_at: segment.startedAt, ended_at: segment.endedAt }));

  switch (draft.type) {
    case 'sleep': {
      const stretches = fitStretches(draft.segments, draft.startedAt, draft.endedAt);
      return {
        ...base,
        details: sleepDetailsPayload(draft.details),
        ...(stretches.length > 0 || draft.endedAt !== null
          ? {
              segments: stretches.map((stretch) => ({
                side: null,
                started_at: stretch.startedAt,
                ended_at: stretch.endedAt,
              })),
            }
          : {}),
      };
    }
    case 'alert':
      return { ...base, details: { activities: draft.details.activities, ended_by: draft.details.endedBy } };
    case 'breast_feed':
      return { ...base, segments: segments(draft.segments) };
    case 'bottle':
      return {
        ...base,
        details: {
          content: draft.details.content,
          amount_ml: draft.details.amountMl,
          amount_left_ml: draft.details.amountLeftMl,
        },
      };
    case 'solids':
      return {
        ...base,
        details: { foods: draft.details.foods, amount: draft.details.amount, reaction: draft.details.reaction },
      };
    case 'nappy':
      return {
        ...base,
        details: {
          wet: draft.details.wet,
          dirty: draft.details.dirty,
          wet_size: draft.details.wetSize,
          poo_size: draft.details.pooSize,
          poo_colours: draft.details.pooColours,
          poo_textures: draft.details.pooTextures,
          rash: draft.details.rash,
        },
      };
    case 'pump':
      return {
        ...base,
        segments: segments(draft.segments),
        details: { left_ml: draft.details.leftMl, right_ml: draft.details.rightMl, total_ml: draft.details.totalMl },
      };
    case 'growth':
      return {
        ...base,
        details: {
          weight_g: draft.details.weightG,
          length_mm: draft.details.lengthMm,
          head_circumference_mm: draft.details.headCircumferenceMm,
        },
      };
    case 'custom':
      return {
        ...base,
        details: {
          title: draft.details.title,
          description: draft.details.description,
          kind: draft.details.kind,
          amount: draft.details.amount,
          unit: draft.details.unit,
        },
      };
  }
}

export interface EventCursor {
  startedAt: string;
  id: string;
}

export interface ListEventsOptions {
  types?: EventType[];
  before?: string;
  since?: string;
  cursor?: EventCursor;
  overlapping?: string;
  limit?: number;
  offset?: number;
  includeDeleted?: boolean;
}

export function rowsToEvents(rows: readonly EventRow[]): BabyEvent[] {
  return rows.map(rowToEvent);
}

const SESSION_TYPES: readonly EventType[] = ['sleep', 'alert', 'breast_feed', 'pump'];

export function overlapFilter(from: string): string {
  return `started_at.gte.${from},ended_at.gte.${from},and(ended_at.is.null,type.in.(${SESSION_TYPES.join(',')}))`;
}

export function cursorFilter(cursor: EventCursor): string {
  return `started_at.lt.${cursor.startedAt},and(started_at.eq.${cursor.startedAt},id.lt.${cursor.id})`;
}

export async function listEvents(
  client: BabbleClient,
  babyId: string,
  options: ListEventsOptions = {},
): Promise<BabyEvent[]> {
  let query = selectEvents(client).eq('baby_id', babyId);
  if (!options.includeDeleted) query = query.is('deleted_at', null);
  if (options.types?.length) query = query.in('type', options.types);
  if (options.before) query = query.lt('started_at', options.before);
  if (options.since) query = query.gte('started_at', options.since);
  if (options.overlapping) query = query.or(overlapFilter(options.overlapping));
  if (options.cursor) query = query.or(cursorFilter(options.cursor));
  const limit = options.limit ?? 50;
  const offset = options.offset ?? 0;
  const rows = unwrap(
    await query
      .order('started_at', { ascending: false })
      .order('id', { ascending: false })
      .range(offset, offset + limit - 1),
  );
  return rowsToEvents(rows);
}

const PAGE_SIZE = 1000;

export function listAllEventPages(
  client: BabbleClient,
  babyId: string,
  options: Omit<ListEventsOptions, 'cursor' | 'limit' | 'offset'> = {},
): Promise<BabyEvent[]> {
  return paginate<BabyEvent, EventCursor>(
    (cursor) => listEvents(client, babyId, { ...options, ...(cursor ? { cursor } : {}), limit: PAGE_SIZE }),
    (event) => ({ startedAt: event.startedAt, id: event.id }),
    PAGE_SIZE,
  );
}

export function listEventsBetween(
  client: BabbleClient,
  babyId: string,
  from: string,
  to: string,
): Promise<BabyEvent[]> {
  return listAllEventPages(client, babyId, { before: to, overlapping: from });
}

export async function listFoodsBefore(client: BabbleClient, babyId: string, before: string): Promise<string[]> {
  const rows = unwrap(
    await client
      .from('events')
      .select('solids:solids_details(foods)')
      .eq('baby_id', babyId)
      .eq('type', 'solids')
      .is('deleted_at', null)
      .lt('started_at', before),
  );
  return [...new Set(rows.flatMap((row) => row.solids?.foods ?? []))];
}

export async function getEvent(client: BabbleClient, id: string): Promise<BabyEvent> {
  const row = unwrap(await selectEvents(client).eq('id', id).single());
  return rowToEvent(row);
}

export async function latestEvents(client: BabbleClient, babyId: string): Promise<BabyEvent[]> {
  const rows = unwrap(await client.rpc('latest_events', { target_baby_id: babyId }).select(EVENT_SELECT));
  return rowsToEvents(rows);
}

export async function runningEvents(client: BabbleClient, babyId: string): Promise<BabyEvent[]> {
  const rows = unwrap(
    await selectEvents(client).eq('baby_id', babyId).is('ended_at', null).is('deleted_at', null).order('started_at'),
  );
  return rowsToEvents(rows);
}

export async function saveEvent(client: BabbleClient, babyId: string, draft: EventDraft, id?: string): Promise<string> {
  return unwrap(await client.rpc('save_event', { event: draftToPayload(draft, { babyId, id }) }));
}

export async function startSession(
  client: BabbleClient,
  babyId: string,
  type: 'breast_feed' | 'pump' | 'sleep' | 'alert',
  side: Side = 'left',
  startAt?: string,
): Promise<string> {
  return unwrap(
    await client.rpc('start_session', {
      target_baby_id: babyId,
      session_type: type,
      start_side: side,
      ...(startAt ? { start_at: startAt } : {}),
    }),
  );
}

export async function switchSide(client: BabbleClient, eventId: string, side: Side): Promise<void> {
  unwrapVoid(await client.rpc('switch_side', { target_event_id: eventId, new_side: side }));
}

export async function pauseSession(client: BabbleClient, eventId: string): Promise<void> {
  unwrapVoid(await client.rpc('pause_session', { target_event_id: eventId }));
}

export async function resumeSession(client: BabbleClient, eventId: string, side?: Side): Promise<void> {
  unwrapVoid(
    await client.rpc('resume_session', {
      target_event_id: eventId,
      ...(side ? { resume_side: side } : {}),
    }),
  );
}

export async function endSession(client: BabbleClient, eventId: string, endAt?: string): Promise<void> {
  unwrapVoid(await client.rpc('end_session', { target_event_id: eventId, ...(endAt ? { end_at: endAt } : {}) }));
}

export async function autoEndStaleSession(client: BabbleClient, eventId: string): Promise<boolean> {
  return unwrap(await client.rpc('auto_end_stale_session', { target_event_id: eventId }));
}

export async function setSwitchTime(client: BabbleClient, eventId: string, switchAt: string): Promise<void> {
  unwrapVoid(await client.rpc('set_switch_time', { target_event_id: eventId, switch_at: switchAt }));
}

export async function setSessionStart(client: BabbleClient, eventId: string, startAt: string): Promise<void> {
  unwrapVoid(await client.rpc('set_session_start', { target_event_id: eventId, start_at: startAt }));
}

export function runSessionAction(client: BabbleClient, eventId: string, action: SessionAction): Promise<void> {
  switch (action.kind) {
    case 'switch':
      return switchSide(client, eventId, action.side);
    case 'pause':
      return pauseSession(client, eventId);
    case 'resume':
      return resumeSession(client, eventId, action.side);
    case 'end':
      return endSession(client, eventId, action.at);
    case 'set-start':
      return setSessionStart(client, eventId, action.startedAt);
    case 'set-switch':
      return setSwitchTime(client, eventId, action.at);
  }
}

export async function mergeSessions(
  client: BabbleClient,
  merge: Pick<SessionMerge, 'type' | 'earlierId' | 'laterId'>,
): Promise<void> {
  const args = { earlier_id: merge.earlierId, later_id: merge.laterId };
  unwrapVoid(await client.rpc(merge.type === 'sleep' ? 'merge_sleeps' : 'merge_feeds', args));
}

export interface ReopenTarget {
  type: MergeableType;
  eventId: string;
  side?: Side;
}

export async function reopenSession(client: BabbleClient, { type, eventId, side }: ReopenTarget): Promise<void> {
  if (type === 'sleep') {
    unwrapVoid(await client.rpc('resume_sleep', { target_event_id: eventId }));
    return;
  }
  unwrapVoid(
    await client.rpc('resume_feed', {
      target_event_id: eventId,
      ...(side ? { resume_side: side } : {}),
    }),
  );
}

export async function deleteEvent(client: BabbleClient, eventId: string): Promise<void> {
  unwrapVoid(await client.from('events').update({ deleted_at: clock.now().toISOString() }).eq('id', eventId));
}

export async function restoreEvent(client: BabbleClient, eventId: string): Promise<void> {
  unwrapVoid(await client.from('events').update({ deleted_at: null }).eq('id', eventId));
}

let subscriptionCount = 0;

const CHANNEL_FAILURES: readonly string[] = ['CHANNEL_ERROR', 'TIMED_OUT', 'CLOSED'];

export interface EventChange {
  id: string | null;
  updatedAt: string | null;
  deletedAt: string | null;
}

export const UNKNOWN_CHANGE: EventChange = { id: null, updatedAt: null, deletedAt: null };

export function eventChangeFrom(payload: { new?: unknown; old?: unknown }): EventChange {
  const rowOf = (value: unknown) =>
    value && typeof value === 'object' && 'id' in value ? (value as Record<string, unknown>) : null;
  const row = rowOf(payload.new) ?? rowOf(payload.old);
  const text = (value: unknown) => (typeof value === 'string' ? value : null);
  return { id: text(row?.id), updatedAt: text(row?.updated_at), deletedAt: text(row?.deleted_at) };
}

export const RESUBSCRIBE_BASE_MS = 1_000;
export const RESUBSCRIBE_MAX_MS = 30_000;

export function resubscribeDelayMs(attempt: number): number {
  return Math.min(RESUBSCRIBE_BASE_MS * 2 ** Math.max(0, attempt), RESUBSCRIBE_MAX_MS);
}

export function subscribeToBabyEvents(
  client: BabbleClient,
  babyId: string,
  onChange: (change: EventChange) => void,
  onFailure: () => void = () => onChange(UNKNOWN_CHANGE),
): () => void {
  let active = true;
  let failures = 0;
  let retry: ReturnType<typeof setTimeout> | undefined;
  let channel: ReturnType<BabbleClient['channel']> | undefined;

  const connect = () => {
    subscriptionCount += 1;
    const current = client
      .channel(`events:${babyId}:${subscriptionCount}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'events', filter: `baby_id=eq.${babyId}` },
        (payload) => onChange(eventChangeFrom(payload)),
      );
    channel = current;
    current.subscribe((status) => {
      if (!active || current !== channel) return;
      if (status === 'SUBSCRIBED') {
        // Changes made while the channel was down never arrive, so catch up once it is back.
        if (failures > 0) onFailure();
        failures = 0;
        return;
      }
      if (!CHANNEL_FAILURES.includes(status)) return;
      onFailure();
      channel = undefined;
      void client.removeChannel(current);
      retry = setTimeout(connect, resubscribeDelayMs(failures));
      failures += 1;
    });
  };

  connect();
  return () => {
    active = false;
    clearTimeout(retry);
    if (channel) void client.removeChannel(channel);
  };
}
