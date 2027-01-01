import type { BabyEvent } from '@babble/domain';
import { focusManager, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import type { BabbleClient } from '../client';
import { clock, syncClock } from '../clock';
import { queryKeys, runningEventsQuery } from '../queries';
import { refreshEvents } from './refresh';
import { pendingSessionMutations } from './session-mutations';

export const SESSION_SYNC_MS = 5000;

function runningIds(queryClient: QueryClient, babyId: string): string {
  const running = queryClient.getQueryData<BabyEvent[]>(queryKeys.runningEvents(babyId)) ?? [];
  return running
    .map((event) => event.id)
    .sort()
    .join();
}

export async function syncSessions(client: BabbleClient, queryClient: QueryClient, babyId: string): Promise<void> {
  // The server doesn't know about a tap that is still sending, so its answer would undo the tap on screen.
  const tapPending = () => pendingSessionMutations(queryClient, babyId) > 0;
  const refetchRunning = async () => {
    if (tapPending()) return;
    const before = runningIds(queryClient, babyId);
    await queryClient.refetchQueries({ queryKey: queryKeys.runningEvents(babyId) }, { cancelRefetch: false });
    if (!tapPending() && runningIds(queryClient, babyId) !== before) await refreshEvents(queryClient, babyId);
  };
  await Promise.all([syncClock(client), refetchRunning()]);
}

export function useSessionSync(client: BabbleClient, babyId: string): void {
  const queryClient = useQueryClient();
  const live = (useQuery(runningEventsQuery(client, babyId)).data ?? []).length > 0;
  useEffect(() => {
    let syncing = false;
    const sync = async () => {
      if (syncing) return;
      syncing = true;
      try {
        await syncSessions(client, queryClient, babyId);
      } catch {
        return;
      } finally {
        syncing = false;
      }
    };
    const id = setInterval(() => {
      if (focusManager.isFocused() && (live || !clock.synced())) void sync();
    }, SESSION_SYNC_MS);
    const stop = focusManager.subscribe((focused) => {
      if (focused) void sync();
    });
    return () => {
      clearInterval(id);
      stop();
    };
  }, [client, queryClient, babyId, live]);
}
