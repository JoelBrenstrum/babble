import type { QueryClient } from '@tanstack/react-query';

export const sessionMutationKey = (babyId: string) => ['session', babyId] as const;

export function pendingSessionMutations(queryClient: QueryClient, babyId: string): number {
  return queryClient.isMutating({ mutationKey: sessionMutationKey(babyId) });
}

export function sessionMutationsSettled(queryClient: QueryClient, babyId: string): Promise<void> {
  return new Promise((resolve) => {
    if (pendingSessionMutations(queryClient, babyId) === 0) return resolve();
    const stop = queryClient.getMutationCache().subscribe(() => {
      if (pendingSessionMutations(queryClient, babyId) > 0) return;
      stop();
      resolve();
    });
  });
}
