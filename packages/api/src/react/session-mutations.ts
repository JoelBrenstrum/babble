import type { QueryClient } from '@tanstack/react-query';

export const sessionMutationKey = (babyId: string) => ['session', babyId] as const;

export function pendingSessionMutations(queryClient: QueryClient, babyId: string): number {
  return queryClient.isMutating({ mutationKey: sessionMutationKey(babyId) });
}
