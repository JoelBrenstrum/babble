import 'react-native-url-polyfill/auto';
import {
  authEffects,
  createBabbleClient,
  fetchAsSignedIn,
  fetchWithDeviceName,
  parseSavedSession,
  sessionStorageKey,
  trySyncClock,
  type BabbleClient,
} from '@babble/api';
import { refetchFailed } from '@babble/api/react';
import { ConfigError, type PublicConfig } from '@babble/config';
import AsyncStorage from '@react-native-async-storage/async-storage';
import type { Session } from '@supabase/supabase-js';
import { useQueryClient } from '@tanstack/react-query';
import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { AppState, Text, View } from 'react-native';
import * as SecureStore from 'expo-secure-store';
import { readMobileConfig } from './config';
import { currentDeviceName, loadDeviceName } from './device-name';
import { chunkedStore } from './secure-session-storage';

interface BabbleContextValue {
  config: PublicConfig;
  client: BabbleClient;
  session: Session | null;
  sessionLoaded: boolean;
  accountEpoch: number;
}

const BabbleContext = createContext<BabbleContextValue | null>(null);

const sessionStorage = chunkedStore(
  { getItem: SecureStore.getItemAsync, setItem: SecureStore.setItemAsync, removeItem: SecureStore.deleteItemAsync },
  AsyncStorage,
);

const readSavedSession = (config: PublicConfig) =>
  sessionStorage
    .getItem(sessionStorageKey(config.supabaseUrl))
    .then(parseSavedSession)
    .catch(() => null);

void loadDeviceName();

export function BabbleProvider({ children }: { children: ReactNode }) {
  const setup = useMemo(() => {
    try {
      const config = readMobileConfig();
      const client = createBabbleClient(config, {
        auth: { storage: sessionStorage, persistSession: true, autoRefreshToken: true, detectSessionInUrl: false },
        global: {
          fetch: fetchWithDeviceName(
            currentDeviceName,
            fetchAsSignedIn(config.supabaseAnonKey, () => readSavedSession(config)),
          ),
        },
      });
      return { ok: true as const, config, client };
    } catch (error) {
      if (error instanceof ConfigError) return { ok: false as const, error: error.message };
      throw error;
    }
  }, []);

  if (!setup.ok) return <ConfigErrorScreen message={setup.error} />;
  return (
    <ConfiguredProvider config={setup.config} client={setup.client}>
      {children}
    </ConfiguredProvider>
  );
}

function ConfigErrorScreen({ message }: { message: string }) {
  return (
    <View className="flex-1 justify-center gap-3 bg-bg px-6">
      <Text className="font-bold text-title text-ink">babble isn't configured</Text>
      <Text className="font-sans text-body text-ink-2">{message.replace(/^(\w+)/, 'EXPO_PUBLIC_$1')}.</Text>
      <Text className="font-sans text-body text-ink-2">
        Copy apps/mobile/.env.example to apps/mobile/.env, fill it in, then restart Expo with `--clear`.
      </Text>
    </View>
  );
}

function ConfiguredProvider({
  config,
  client,
  children,
}: {
  config: PublicConfig;
  client: BabbleClient;
  children: ReactNode;
}) {
  const queryClient = useQueryClient();
  const [session, setSession] = useState<Session | null>(null);
  const [sessionLoaded, setSessionLoaded] = useState(false);
  const [accountEpoch, setAccountEpoch] = useState(0);

  useEffect(() => {
    let cancelled = false;
    let userId: string | null | undefined;
    // The saved login opens the app at once; getSession would wait on the network to refresh an expired token.
    readSavedSession(config)
      .then(async (saved) => saved ?? (await client.auth.getSession()).data.session)
      .then((opened) => {
        if (cancelled || userId !== undefined) return;
        if (opened) userId = opened.user.id;
        setSession(opened);
      })
      .catch(() => undefined)
      .finally(() => {
        if (!cancelled) setSessionLoaded(true);
      });
    const applyAuth = (event: string, next: Session | null) => {
      const nextUserId = next?.user.id ?? null;
      const effects = authEffects(event, userId, nextUserId);
      if (effects.accountChanged) {
        queryClient.clear();
        setAccountEpoch((epoch) => epoch + 1);
      }
      userId = nextUserId;
      setSession(next);
      if (effects.refresh) void queryClient.invalidateQueries();
      if (event === 'TOKEN_REFRESHED') void refetchFailed(queryClient);
    };
    const { data } = client.auth.onAuthStateChange((event, next) => {
      if (next || event !== 'INITIAL_SESSION') return applyAuth(event, next);
      // No session at startup can just mean the token couldn't be refreshed offline; the login is still saved.
      void readSavedSession(config).then((saved) => {
        if (!cancelled && !saved) applyAuth(event, null);
      });
    });
    // Supabase only refreshes tokens while the app is in the foreground on React Native.
    void trySyncClock(client);
    const clockTimer = setInterval(() => void trySyncClock(client), 10 * 60_000);
    const appState = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        void client.auth.startAutoRefresh();
        void trySyncClock(client);
      } else {
        void client.auth.stopAutoRefresh();
      }
    });
    return () => {
      cancelled = true;
      data.subscription.unsubscribe();
      clearInterval(clockTimer);
      appState.remove();
    };
  }, [client, config, queryClient]);

  return (
    <BabbleContext.Provider value={{ config, client, session, sessionLoaded, accountEpoch }}>
      {children}
    </BabbleContext.Provider>
  );
}

export function useBabble(): BabbleContextValue {
  const value = useContext(BabbleContext);
  if (!value) throw new Error('useBabble must be used inside BabbleProvider');
  return value;
}
