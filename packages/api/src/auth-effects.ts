import { accountChanged } from './auth';

export interface AuthEffects {
  accountChanged: boolean;
  refresh: boolean;
}

export function authEffects(
  event: string,
  previousUserId: string | null | undefined,
  nextUserId: string | null,
): AuthEffects {
  const changed = accountChanged(previousUserId, nextUserId);
  // supabase-js repeats SIGNED_IN for the same account every time the tab becomes visible.
  const signedIn = event === 'SIGNED_IN' && previousUserId !== nextUserId;
  return { accountChanged: changed, refresh: changed || signedIn || event === 'SIGNED_OUT' };
}
