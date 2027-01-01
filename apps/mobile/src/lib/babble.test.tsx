import type { Session } from '@supabase/supabase-js';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react-native';
import * as SecureStore from 'expo-secure-store';
import { Text } from 'react-native';
import { BabbleProvider, useBabble } from './babble';
import { chunkedStore } from './secure-session-storage';

const mockItems = new Map<string, string>();
jest.mock('expo-secure-store', () => ({
  getItemAsync: async (key: string) => mockItems.get(key) ?? null,
  setItemAsync: async (key: string, value: string) => void mockItems.set(key, value),
  deleteItemAsync: async (key: string) => void mockItems.delete(key),
}));
jest.mock('./config', () => ({
  readMobileConfig: () => ({ supabaseUrl: 'https://abc.supabase.co', supabaseAnonKey: 'anon' }),
}));

const expired = {
  access_token: 'a',
  refresh_token: 'r',
  token_type: 'bearer',
  expires_in: 3600,
  expires_at: 1,
  user: { id: 'u1' },
} as Session;

const secure = chunkedStore({
  getItem: SecureStore.getItemAsync,
  setItem: SecureStore.setItemAsync,
  removeItem: SecureStore.deleteItemAsync,
});

function Account() {
  const { session, sessionLoaded } = useBabble();
  return <Text>{!sessionLoaded ? 'loading' : (session?.user.id ?? 'signed out')}</Text>;
}

const open = () =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { gcTime: Infinity } } })}>
      <BabbleProvider>
        <Account />
      </BabbleProvider>
    </QueryClientProvider>,
  );

describe('BabbleProvider', () => {
  const realFetch = globalThis.fetch;
  afterEach(() => {
    globalThis.fetch = realFetch;
    mockItems.clear();
  });

  it('opens from the saved login while an expired token is still refreshing', async () => {
    globalThis.fetch = jest.fn(() => new Promise<Response>(() => undefined)) as typeof fetch;
    await secure.setItem('sb-abc-auth-token', JSON.stringify(expired));
    await open();
    await waitFor(() => expect(screen.getByText('u1')).toBeTruthy());
  });

  it('signs out when the server rejects the saved login', async () => {
    globalThis.fetch = jest.fn(
      async () =>
        new Response(JSON.stringify({ code: 'refresh_token_not_found', message: 'Invalid Refresh Token' }), {
          status: 400,
          headers: { 'content-type': 'application/json' },
        }),
    ) as typeof fetch;
    await secure.setItem('sb-abc-auth-token', JSON.stringify(expired));
    await open();
    await waitFor(() => expect(screen.getByText('signed out')).toBeTruthy());
  });
});
