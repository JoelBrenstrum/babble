import {
  applySessionAction,
  savedEvent,
  sessionNoun,
  stampAction,
  startedSession,
  type BabyEvent,
  type EventDraft,
  type SessionAction,
  type SessionMerge,
  type SessionType,
  type Side,
  type Units,
} from '@babble/domain';
import { useMutation, useQuery, useQueryClient, type QueryClient, type UseMutationResult } from '@tanstack/react-query';
import { useEffect, useRef } from 'react';
import type { BabbleClient } from '../client';
import { clock } from '../clock';
import { toBabbleError } from '../errors';
import {
  deleteEvent,
  restoreEvent,
  mergeSessions,
  reopenSession,
  type ReopenTarget,
  runSessionAction,
  saveEvent,
  savePumpAmounts,
  saveSleepDetails,
  startSession,
  subscribeToBabyEvents,
  UNKNOWN_CHANGE,
  type EventChange,
  type PumpAmountChanges,
  type SleepChanges,
} from '../events';
import { runNapAction, type DataNapAction } from '../nap';
import { babySettingsQuery, queryKeys, runningEventsQuery } from '../queries';
import { autoEndStaleSessions } from './auto-end';
import { applyEventChange, patchEventQueries } from './event-cache';
import { useNotify, type Notify } from './notify';
import {
  addToRunning,
  mergePumpAmounts,
  mergeSleepDetails,
  optimisticRunning,
  restoreEventCaches,
  type EventCacheSnapshot,
} from './optimistic';
import { refreshEvents } from './refresh';
import { pendingSessionMutations, sessionMutationKey } from './session-mutations';
import { trackingSettingsFrom, type TrackingSettings } from './tracking-settings';

export type { TrackingSettings };

const AUTO_END_CHECK_MS = 60_000;

// A socket can die silently while the app is suspended, so a new resubscribeKey replaces the channel.
export function useRealtimeEvents(client: BabbleClient, babyId: string, resubscribeKey?: unknown) {
  const queryClient = useQueryClient();
  useEffect(() => {
    const apply = (change: EventChange) => void applyEventChange(queryClient, client, babyId, change);
    return subscribeToBabyEvents(client, babyId, apply, () => apply(UNKNOWN_CHANGE));
  }, [client, babyId, queryClient, resubscribeKey]);
}

export function useTrackingSettings(client: BabbleClient, babyId: string): TrackingSettings {
  return trackingSettingsFrom(useQuery(babySettingsQuery(client, babyId)).data);
}

export function useUnits(client: BabbleClient, babyId: string): Units {
  return useTrackingSettings(client, babyId).units;
}

export function useAutoEndStaleSessions(
  client: BabbleClient,
  babyId: string,
  options: { recheckKey?: unknown; enabled?: boolean } = {},
) {
  const queryClient = useQueryClient();
  const settings = useQuery(babySettingsQuery(client, babyId)).data;
  const running = useQuery(runningEventsQuery(client, babyId)).data;
  const inFlight = useRef(new Set<string>());
  const { recheckKey, enabled = true } = options;
  const autoEndMinutes = settings ? trackingSettingsFrom(settings).autoEndPausedMinutes : null;
  useEffect(() => {
    if (!enabled || autoEndMinutes === null || !running) return;
    const check = () =>
      void autoEndStaleSessions({
        client,
        queryClient,
        babyId,
        running,
        now: clock.now(),
        autoEndMinutes,
        inFlight: inFlight.current,
      });
    check();
    const id = setInterval(check, AUTO_END_CHECK_MS);
    return () => clearInterval(id);
  }, [running, autoEndMinutes, client, babyId, queryClient, recheckKey, enabled]);
}

function undoAction(client: BabbleClient, queryClient: QueryClient, babyId: string, eventId: string) {
  return {
    label: 'Undo',
    run: () => void restoreEvent(client, eventId).then(() => refreshEvents(queryClient, babyId)),
  };
}

interface OptimisticContext {
  eventId: string;
  snapshot: EventCacheSnapshot;
}

interface OptimisticTarget {
  eventId: string;
  fallback?: BabyEvent;
  produce: (current: BabyEvent) => BabyEvent;
}

function useEventMutation<V, R = unknown>(
  babyId: string,
  options: {
    mutationFn: (variables: V) => Promise<R>;
    optimistic?: (variables: V) => OptimisticTarget | null;
    onSuccess?: (variables: V, notify: Notify, result: R) => void | Promise<void>;
    toastErrors?: boolean;
    session?: boolean;
    waitForRefresh?: boolean;
  },
) {
  const queryClient = useQueryClient();
  const notify = useNotify();
  return useMutation<R, Error, V, OptimisticContext | undefined>({
    mutationFn: options.mutationFn,
    ...(options.session
      ? { mutationKey: sessionMutationKey(babyId), scope: { id: sessionMutationKey(babyId).join(':') } }
      : {}),
    onMutate: async (variables) => {
      const target = options.optimistic?.(variables);
      if (!target) return undefined;
      const { eventId, fallback, produce } = target;
      const snapshot = await optimisticRunning(queryClient, babyId, eventId, produce, fallback);
      return { eventId, snapshot };
    },
    onSuccess: (result, variables) => options.onSuccess?.(variables, notify, result),
    onError: (error, _, context) => {
      if (context) restoreEventCaches(queryClient, babyId, context.eventId, context.snapshot);
      if (options.toastErrors) notify({ message: toBabbleError(error).message });
    },
    onSettled: () => {
      if (options.session && pendingSessionMutations(queryClient, babyId) > 1) return;
      const refreshed = refreshEvents(queryClient, babyId);
      if (options.waitForRefresh !== false) return refreshed;
    },
  });
}

function withVariables<V, R, C>(mutation: UseMutationResult<R, Error, V, C>, prepare: (variables: V) => V) {
  const mutate = (variables: V) => mutation.mutate(prepare(variables));
  const mutateAsync = (variables: V) => mutation.mutateAsync(prepare(variables));
  return { ...mutation, mutate, mutateAsync };
}

interface SaveVariables {
  draft: EventDraft;
  id?: string;
  previous?: BabyEvent;
}

export function useSaveEvent(client: BabbleClient, babyId: string) {
  const queryClient = useQueryClient();
  return useEventMutation(babyId, {
    mutationFn: ({ draft, id }: SaveVariables) => saveEvent(client, babyId, draft, id),
    onSuccess: async ({ draft, previous }, _, id) => {
      // A list request that left before the save would come back without the entry.
      await queryClient.cancelQueries({ queryKey: queryKeys.events(babyId) });
      const savedAt = clock.now().toISOString();
      patchEventQueries(queryClient, babyId, savedEvent(draft, { id, babyId, savedAt, previous }));
    },
    waitForRefresh: false,
  });
}

export function useDeleteEvent(client: BabbleClient, babyId: string) {
  const queryClient = useQueryClient();
  return useEventMutation(babyId, {
    mutationFn: (event: BabyEvent) => deleteEvent(client, event.id),
    onSuccess: (event, notify) =>
      notify({ message: 'Entry deleted', action: undoAction(client, queryClient, babyId, event.id) }),
    toastErrors: true,
  });
}

export function useRemoveEntry(client: BabbleClient, babyId: string) {
  return useEventMutation(babyId, { mutationFn: (eventId: string) => deleteEvent(client, eventId) });
}

export function useRestoreEntry(client: BabbleClient, babyId: string) {
  return useEventMutation(babyId, { mutationFn: (eventId: string) => restoreEvent(client, eventId) });
}

export function useReopenSession(client: BabbleClient, babyId: string) {
  return useEventMutation(babyId, {
    mutationFn: (target: ReopenTarget) => reopenSession(client, target),
    session: true,
  });
}

export function useMergeSessions(client: BabbleClient, babyId: string) {
  return useEventMutation(babyId, {
    mutationFn: (merge: SessionMerge) => mergeSessions(client, merge),
    session: true,
  });
}

interface StartVariables {
  type: SessionType;
  side?: Side;
  startAt?: string;
}

export function useStartSession(client: BabbleClient, babyId: string) {
  const queryClient = useQueryClient();
  const start = useEventMutation(babyId, {
    mutationFn: ({ type, side, startAt }: StartVariables) => startSession(client, babyId, type, side, startAt),
    onSuccess: async ({ type, side, startAt }, _, id) => {
      const startedAt = startAt ?? clock.now().toISOString();
      await addToRunning(queryClient, babyId, startedSession({ id, babyId, type, side, startedAt }));
    },
    session: true,
    waitForRefresh: false,
  });
  return withVariables(start, (variables) => ({ ...variables, startAt: variables.startAt ?? clock.tappedAt() }));
}

export function useSessionAction(client: BabbleClient, babyId: string) {
  const session = useEventMutation(babyId, {
    mutationFn: ({ event, action }: { event: BabyEvent; action: SessionAction }) =>
      runSessionAction(client, event.id, action),
    optimistic: ({ event, action }) => ({
      eventId: event.id,
      fallback: event,
      produce: (current) => applySessionAction(current, action, clock.now()),
    }),
    toastErrors: true,
    session: true,
    waitForRefresh: false,
  });
  return withVariables(session, ({ event, action }) => ({
    event,
    action: stampAction(event, action, clock.tappedAt()),
  }));
}

export function useDiscardSession(client: BabbleClient, babyId: string) {
  const queryClient = useQueryClient();
  return useEventMutation(babyId, {
    mutationFn: (event: BabyEvent) => deleteEvent(client, event.id),
    optimistic: (event) => ({
      eventId: event.id,
      fallback: event,
      produce: (current) => ({ ...current, deletedAt: clock.now().toISOString() }),
    }),
    onSuccess: (event, notify) => {
      const noun = sessionNoun(event.type);
      notify({
        message: `${noun[0]!.toUpperCase()}${noun.slice(1)} discarded`,
        action: undoAction(client, queryClient, babyId, event.id),
      });
    },
    toastErrors: true,
    session: true,
    waitForRefresh: false,
  });
}

export function useSaveSleepDetails(client: BabbleClient, babyId: string) {
  return useEventMutation(babyId, {
    mutationFn: ({ eventId, changes }: { eventId: string; changes: SleepChanges }) =>
      saveSleepDetails(client, eventId, changes),
    optimistic: ({ eventId, changes }) => ({
      eventId,
      produce: (current) => mergeSleepDetails(current, changes),
    }),
    toastErrors: true,
    session: true,
    waitForRefresh: false,
  });
}

export function useSavePumpAmounts(client: BabbleClient, babyId: string) {
  return useEventMutation(babyId, {
    mutationFn: ({ eventId, changes }: { eventId: string; changes: PumpAmountChanges }) =>
      savePumpAmounts(client, eventId, changes),
    optimistic: ({ eventId, changes }) => ({
      eventId,
      produce: (current) => mergePumpAmounts(current, changes),
    }),
    toastErrors: true,
    session: true,
    waitForRefresh: false,
  });
}

export function useNapAction(client: BabbleClient, babyId: string) {
  return useEventMutation(babyId, {
    mutationFn: (action: DataNapAction) => runNapAction(client, babyId, action),
    optimistic: (action) =>
      action.kind === 'start-nap'
        ? null
        : {
            eventId: action.kind === 'end-nap' ? action.napId : action.feedId,
            produce: (current) => applySessionAction(current, { kind: 'end', at: action.at }, clock.now()),
          },
    toastErrors: true,
    session: true,
  });
}
