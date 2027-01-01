import type { QueryClient } from '@tanstack/react-query';
import { queryKeys } from '../queries';

export const sessionMutationKey = (babyId: string) => ['session', babyId] as const;

export function pendingSessionMutations(queryClient: QueryClient, babyId: string): number {
  return queryClient.isMutating({ mutationKey: sessionMutationKey(babyId) });
}

function untilIdle(queryClient: QueryClient, busy: () => boolean): Promise<void> {
  return new Promise((resolve) => {
    if (!busy()) return resolve();
    const check = () => {
      if (busy()) return;
      for (const stop of stops) stop();
      resolve();
    };
    const stops = [queryClient.getMutationCache().subscribe(check), queryClient.getQueryCache().subscribe(check)];
  });
}

export function sessionMutationsSettled(queryClient: QueryClient, babyId: string): Promise<void> {
  return untilIdle(queryClient, () => pendingSessionMutations(queryClient, babyId) > 0);
}

export function eventsSettled(queryClient: QueryClient, babyId: string): Promise<void> {
  return untilIdle(
    queryClient,
    () =>
      pendingSessionMutations(queryClient, babyId) > 0 ||
      queryClient.isFetching({ queryKey: queryKeys.events(babyId) }) > 0,
  );
}
