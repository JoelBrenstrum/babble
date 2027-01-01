import type { Session } from '@supabase/supabase-js';

export function sessionStorageKey(supabaseUrl: string): string {
  return `sb-${new URL(supabaseUrl).hostname.split('.')[0]}-auth-token`;
}

export function parseSavedSession(saved: string | null): Session | null {
  if (!saved) return null;
  try {
    const session = JSON.parse(saved) as Partial<Session> | null;
    const valid =
      typeof session?.access_token === 'string' &&
      typeof session.refresh_token === 'string' &&
      typeof session.expires_at === 'number' &&
      typeof session.user?.id === 'string';
    return valid ? (session as Session) : null;
  } catch {
    return null;
  }
}

// supabase-js reports no session at startup when an expired token couldn't be refreshed offline, even though the
// login is still saved and will refresh later. A login that was really rejected has been removed from storage.
export function authEventUserId(event: string, userId: string | null, savedUserId: string | null): string | null {
  return event === 'INITIAL_SESSION' && userId === null ? savedUserId : userId;
}

const DATA_PATH = '/rest/v1/';

// When a token refresh fails, supabase-js sends the request signed out instead, and row-level security answers with
// empty lists that would replace the saved data.
export function fetchAsSignedIn(
  anonKey: string,
  savedSession: () => Session | null | Promise<Session | null>,
  baseFetch: typeof fetch = fetch,
): typeof fetch {
  return async (input, init) => {
    const url = input instanceof Request ? input.url : String(input);
    const headers = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined));
    const authorization = headers.get('Authorization');
    const signedOut = authorization === null || authorization === `Bearer ${anonKey}`;
    if (signedOut && url.includes(DATA_PATH) && (await savedSession())) throw new TypeError('Failed to fetch');
    return baseFetch(input, init);
  };
}
