import type { Session } from '@supabase/supabase-js';
import { describe, expect, it, vi } from 'vitest';
import { createBabbleClient } from './client';
import { authEventUserId, fetchAsSignedIn, parseSavedSession, sessionStorageKey } from './saved-session';

const session = { access_token: 'a', refresh_token: 'r', expires_at: 1, user: { id: 'u1' } } as Session;

describe('sessionStorageKey', () => {
  it('matches the key existing logins are already saved under', () => {
    expect(sessionStorageKey('https://abc.supabase.co')).toBe('sb-abc-auth-token');
    expect(sessionStorageKey('http://127.0.0.1:54321')).toBe('sb-127-auth-token');
  });

  it('is where the client saves its session', async () => {
    const items = new Map<string, string>([[sessionStorageKey('https://abc.supabase.co'), '']]);
    const getItem = vi.fn((key: string) => items.get(key) ?? null);
    const client = createBabbleClient(
      { supabaseUrl: 'https://abc.supabase.co', supabaseAnonKey: 'anon' },
      {
        auth: { autoRefreshToken: false, storage: { getItem, setItem: () => undefined, removeItem: () => undefined } },
      },
    );
    await client.auth.getSession();
    expect(getItem).toHaveBeenCalledWith('sb-abc-auth-token');
  });
});

describe('parseSavedSession', () => {
  it('reads a saved session, expired or not', () => {
    expect(parseSavedSession(JSON.stringify(session))).toEqual(session);
  });

  it('ignores missing, corrupt or incomplete sessions', () => {
    expect(parseSavedSession(null)).toBeNull();
    expect(parseSavedSession('{nope')).toBeNull();
    expect(parseSavedSession('null')).toBeNull();
    expect(parseSavedSession(JSON.stringify({ ...session, user: undefined }))).toBeNull();
    expect(parseSavedSession(JSON.stringify({ ...session, refresh_token: undefined }))).toBeNull();
  });
});

describe('authEventUserId', () => {
  it('keeps the saved account when the first event has no session because the refresh failed', () => {
    expect(authEventUserId('INITIAL_SESSION', null, 'u1')).toBe('u1');
  });

  it('reports signed out when the login was removed', () => {
    expect(authEventUserId('INITIAL_SESSION', null, null)).toBeNull();
    expect(authEventUserId('SIGNED_OUT', null, 'u1')).toBeNull();
  });

  it('uses the account in the event when there is one', () => {
    expect(authEventUserId('INITIAL_SESSION', 'u2', 'u1')).toBe('u2');
  });
});

describe('fetchAsSignedIn', () => {
  const rest = 'https://abc.supabase.co/rest/v1/families';
  const setup = (saved: Session | null) => {
    const base = vi.fn(async (..._args: Parameters<typeof fetch>) => new Response('[]'));
    return { base, guarded: fetchAsSignedIn('anon', () => saved, base) };
  };

  it('fails a data request that lost its login rather than reading as signed out', async () => {
    const { base, guarded } = setup(session);
    await expect(guarded(rest, { headers: { Authorization: 'Bearer anon' } })).rejects.toThrow('Failed to fetch');
    await expect(guarded(rest, { headers: { apikey: 'sb_publishable_x' } })).rejects.toThrow('Failed to fetch');
    expect(base).not.toHaveBeenCalled();
  });

  it('lets signed-in requests and token refreshes through', async () => {
    const { base, guarded } = setup(session);
    await guarded(rest, { headers: { Authorization: 'Bearer token' } });
    await guarded('https://abc.supabase.co/auth/v1/token', { headers: { Authorization: 'Bearer anon' } });
    expect(base).toHaveBeenCalledTimes(2);
  });

  it('lets signed-out visitors read public data', async () => {
    const { base, guarded } = setup(null);
    await guarded(rest, { headers: { Authorization: 'Bearer anon' } });
    expect(base).toHaveBeenCalledTimes(1);
  });
});
