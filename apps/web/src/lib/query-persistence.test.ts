import { QueryClient, onlineManager, type Query } from '@tanstack/react-query';
import type { PersistedClient } from '@tanstack/react-query-persist-client';
import { describe, expect, it, vi } from 'vitest';
import {
  cachedThenCurrent,
  ensureCurrentData,
  EVENTS_GC_MS,
  MAX_SAVED_WINDOWS,
  PERSIST_MAX_AGE_MS,
  resetRevalidation,
  sameData,
  setupQueryPersistence,
  shouldPersistQuery,
  trimSavedClient,
  type PersistedStorage,
} from './query-persistence';

function memoryStorage(): PersistedStorage & { items: Map<string, string> } {
  const items = new Map<string, string>();
  return {
    items,
    getItem: async (key: string) => items.get(key),
    setItem: async (key: string, value: string) => void items.set(key, value),
    removeItem: async (key: string) => void items.delete(key),
  };
}

function client() {
  return new QueryClient({ defaultOptions: { queries: { gcTime: PERSIST_MAX_AGE_MS } } });
}

const flush = () => new Promise((resolve) => setTimeout(resolve, 5));

describe('shouldPersistQuery', () => {
  const query = (key: unknown[], status: string, data?: unknown) =>
    ({ queryKey: key, state: { status, data } }) as unknown as Query;

  it('keeps any query that has data, including one whose last refetch failed', () => {
    expect(shouldPersistQuery(query(['events', 'b1', 'latest'], 'success', []))).toBe(true);
    expect(shouldPersistQuery(query(['events', 'b1', 'latest'], 'error', []))).toBe(true);
    expect(shouldPersistQuery(query(['events', 'b1', 'latest'], 'error'))).toBe(false);
    expect(shouldPersistQuery(query(['events', 'b1', 'latest'], 'pending'))).toBe(false);
  });

  it('never keeps the release check, invites or device-link lookups', () => {
    expect(shouldPersistQuery(query(['release'], 'success', 'r1'))).toBe(false);
    expect(shouldPersistQuery(query(['invite', 'ABC'], 'success', {}))).toBe(false);
    expect(shouldPersistQuery(query(['device-link', 'ABC'], 'success', {}))).toBe(false);
  });
});

describe('trimSavedClient', () => {
  const NOW = Date.parse('2027-01-01T00:00:00Z');
  const HOUR = 60 * 60_000;
  const saved = (queries: { key: unknown[]; age: number }[]) =>
    ({
      buster: 'r1',
      timestamp: NOW,
      clientState: {
        mutations: [],
        queries: queries.map(({ key, age }) => ({
          queryKey: key,
          queryHash: JSON.stringify(key),
          state: { data: [], dataUpdatedAt: NOW - age },
        })),
      },
    }) as unknown as PersistedClient;
  const keys = (client: PersistedClient) => client.clientState.queries.map((query) => query.queryKey);

  it('keeps data from the last seven days and drops anything older', () => {
    const trimmed = trimSavedClient(
      saved([
        { key: ['families'], age: 6 * 24 * HOUR },
        { key: ['events', 'b1', 'latest'], age: 8 * 24 * HOUR },
      ]),
      NOW,
    );
    expect(keys(trimmed)).toEqual([['families']]);
  });

  it('keeps only the newest event windows, and every other query', () => {
    const windows = Array.from({ length: MAX_SAVED_WINDOWS + 5 }, (_, i) => ({
      key: ['events', 'b1', 'between', `from-${i}`, `to-${i}`],
      age: i * HOUR,
    }));
    const others = [
      { key: ['families'], age: 100 * HOUR },
      { key: ['events', 'b1', 'list', 'nappy'], age: 100 * HOUR },
    ];
    const trimmed = keys(trimSavedClient(saved([...[...windows].reverse(), ...others]), NOW));
    expect(trimmed).toHaveLength(MAX_SAVED_WINDOWS + others.length);
    expect(trimmed).toContainEqual(windows[0]!.key);
    expect(trimmed).not.toContainEqual(windows.at(-1)!.key);
    expect(trimmed).toContainEqual(['families']);
    expect(trimmed).toContainEqual(['events', 'b1', 'list', 'nappy']);
  });
});

describe('ensureCurrentData', () => {
  it('fetches fresh data the first time even when the cache has some, then reuses the cache', async () => {
    resetRevalidation();
    const queryClient = client();
    queryClient.setQueryData(['families'], [{ id: 'stale' }]);
    let calls = 0;
    const options = {
      queryKey: ['families'],
      queryFn: async () => {
        calls += 1;
        return [{ id: 'fresh' }];
      },
    };
    expect(await ensureCurrentData(queryClient, options)).toEqual([{ id: 'fresh' }]);
    expect(await ensureCurrentData(queryClient, options)).toEqual([{ id: 'fresh' }]);
    expect(calls).toBe(1);
  });

  it('falls back to the cached data when the fresh fetch fails, and tries again next time', async () => {
    resetRevalidation();
    const queryClient = client();
    queryClient.setQueryData(['families'], [{ id: 'cached' }]);
    let calls = 0;
    const options = {
      queryKey: ['families'],
      queryFn: async () => {
        calls += 1;
        if (calls === 1) throw new Error('offline');
        return [{ id: 'fresh' }];
      },
      retry: false,
    };
    expect(await ensureCurrentData(queryClient, options)).toEqual([{ id: 'cached' }]);
    expect(await ensureCurrentData(queryClient, options)).toEqual([{ id: 'fresh' }]);
    expect(await ensureCurrentData(queryClient, options)).toEqual([{ id: 'fresh' }]);
    expect(calls).toBe(2);
  });

  it('still answers from the cache while the browser is offline', async () => {
    resetRevalidation();
    onlineManager.setOnline(false);
    try {
      const queryClient = client();
      queryClient.setQueryData(['families'], [{ id: 'cached' }]);
      const options = {
        queryKey: ['families'],
        queryFn: async () => {
          throw new Error('Failed to fetch');
        },
        retry: false,
      };
      expect(await ensureCurrentData(queryClient, options)).toEqual([{ id: 'cached' }]);
    } finally {
      onlineManager.setOnline(true);
    }
  });

  it('throws when the fetch fails and nothing is cached', async () => {
    resetRevalidation();
    const queryClient = client();
    const options = {
      queryKey: ['families'],
      queryFn: async (): Promise<string[]> => {
        throw new Error('offline');
      },
      retry: false,
    };
    await expect(ensureCurrentData(queryClient, options)).rejects.toThrow('offline');
  });
});

describe('cachedThenCurrent', () => {
  it('answers from the cache at once and refreshes it in the background', async () => {
    resetRevalidation();
    const queryClient = client();
    queryClient.setQueryData(['families'], [{ id: 'cached' }]);
    let calls = 0;
    const options = {
      queryKey: ['families'],
      queryFn: async () => {
        calls += 1;
        return [{ id: 'fresh' }];
      },
    };
    expect(await cachedThenCurrent(queryClient, options)).toEqual([{ id: 'cached' }]);
    await vi.waitFor(() => expect(queryClient.getQueryData(['families'])).toEqual([{ id: 'fresh' }]));
    expect(await cachedThenCurrent(queryClient, options)).toEqual([{ id: 'fresh' }]);
    expect(calls).toBe(1);
  });

  it('waits for the network when nothing is cached', async () => {
    resetRevalidation();
    const queryClient = client();
    const options = { queryKey: ['families'], queryFn: async () => [{ id: 'fresh' }] };
    expect(await cachedThenCurrent(queryClient, options)).toEqual([{ id: 'fresh' }]);
  });

  it('keeps the cached data when the background refresh fails, and tries again next time', async () => {
    resetRevalidation();
    const queryClient = client();
    queryClient.setQueryData(['families'], [{ id: 'cached' }]);
    let calls = 0;
    const options = {
      queryKey: ['families'],
      queryFn: async () => {
        calls += 1;
        if (calls === 1) throw new Error('offline');
        return [{ id: 'fresh' }];
      },
      retry: false,
    };
    expect(await cachedThenCurrent(queryClient, options)).toEqual([{ id: 'cached' }]);
    await vi.waitFor(() => expect(calls).toBe(1));
    expect(queryClient.getQueryData(['families'])).toEqual([{ id: 'cached' }]);
    await cachedThenCurrent(queryClient, options);
    await vi.waitFor(() => expect(queryClient.getQueryData(['families'])).toEqual([{ id: 'fresh' }]));
  });

  it('waits for the network when the cached data is not usable', async () => {
    resetRevalidation();
    const queryClient = client();
    queryClient.setQueryData(['families'], []);
    const options = {
      queryKey: ['families'],
      queryFn: async () => [{ id: 'fresh' }],
      usable: (families: { id: string }[]) => families.length > 0,
    };
    expect(await cachedThenCurrent(queryClient, options)).toEqual([{ id: 'fresh' }]);
  });
});

describe('sameData', () => {
  it('treats separately fetched copies of the same families as unchanged', () => {
    const families = [{ id: 'f', babies: [{ id: 'b', name: 'Olivia' }] }];
    expect(sameData(families, structuredClone(families))).toBe(true);
  });

  it('notices a change anywhere inside', () => {
    const families = [{ id: 'f', babies: [{ id: 'b', name: 'Olivia' }] }];
    expect(sameData(families, [{ id: 'f', babies: [{ id: 'b', name: 'Liv' }] }])).toBe(false);
    expect(sameData(families, [])).toBe(false);
  });
});

describe('setupQueryPersistence', () => {
  it('restores what an earlier session cached', async () => {
    const storage = memoryStorage();
    const first = client();
    await setupQueryPersistence(first, { storage, throttleTime: 0, buster: 'r1' }).restored;
    first.setQueryData(['events', 'b1', 'latest'], [{ id: 'e1' }]);
    first.setQueryData(['release'], 'r1');
    await flush();
    expect(storage.items.size).toBe(1);

    const second = client();
    await setupQueryPersistence(second, { storage, throttleTime: 0, buster: 'r1' }).restored;
    expect(second.getQueryData(['events', 'b1', 'latest'])).toEqual([{ id: 'e1' }]);
    expect(second.getQueryData(['release'])).toBeUndefined();
  });

  it('restores a cache saved days ago but not one older than a week', async () => {
    const storage = memoryStorage();
    const first = client();
    await setupQueryPersistence(first, { storage, throttleTime: 0, buster: 'r1' }).restored;
    first.setQueryData(['families'], [{ id: 'f1' }]);
    await flush();

    const restoredAfter = async (days: number) => {
      vi.spyOn(Date, 'now').mockReturnValue(Date.now() + days * 24 * 60 * 60_000);
      const next = client();
      await setupQueryPersistence(next, { storage, throttleTime: 0, buster: 'r1' }).restored;
      vi.restoreAllMocks();
      return next.getQueryData(['families']);
    };
    expect(await restoredAfter(6)).toEqual([{ id: 'f1' }]);
    expect(await restoredAfter(8)).toBeUndefined();
  });

  it('frees unused events from memory sooner than it expires them from storage', async () => {
    const queryClient = client();
    await setupQueryPersistence(queryClient, { storage: memoryStorage() }).restored;
    queryClient.setQueryData(['events', 'b1', 'latest'], []);
    queryClient.setQueryData(['families'], []);
    const gcTime = (key: unknown[]) => queryClient.getQueryCache().find({ queryKey: key })?.gcTime;
    expect(gcTime(['events', 'b1', 'latest'])).toBe(EVENTS_GC_MS);
    expect(gcTime(['families'])).toBe(PERSIST_MAX_AGE_MS);
  });

  it('marks restored data stale so it is refetched on first use', async () => {
    const storage = memoryStorage();
    const first = client();
    await setupQueryPersistence(first, { storage, throttleTime: 0, buster: 'r1' }).restored;
    first.setQueryData(['events', 'b1', 'latest'], [{ id: 'e1' }]);
    await flush();

    const second = client();
    await setupQueryPersistence(second, { storage, throttleTime: 0, buster: 'r1' }).restored;
    expect(second.getQueryState(['events', 'b1', 'latest'])?.isInvalidated).toBe(true);
  });

  it('drops the cache when the cached data changes shape', async () => {
    const storage = memoryStorage();
    const first = client();
    await setupQueryPersistence(first, { storage, throttleTime: 0, buster: 'r1' }).restored;
    first.setQueryData(['families'], [{ id: 'f1' }]);
    await flush();

    const second = client();
    await setupQueryPersistence(second, { storage, throttleTime: 0, buster: 'r2' }).restored;
    expect(second.getQueryData(['families'])).toBeUndefined();
  });

  it('clears the stored cache on request', async () => {
    const storage = memoryStorage();
    const first = client();
    const persistence = setupQueryPersistence(first, { storage, throttleTime: 0, buster: 'r1' });
    await persistence.restored;
    first.setQueryData(['families'], [{ id: 'f1' }]);
    await flush();
    expect(storage.items.size).toBe(1);
    await persistence.clear();
    expect(storage.items.size).toBe(0);
  });
});
