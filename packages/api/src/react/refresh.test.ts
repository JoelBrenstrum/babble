import { QueryClient, QueryObserver } from '@tanstack/react-query';
import { describe, expect, it, vi } from 'vitest';
import { refetchFailed, refreshEvents, refreshFamilies } from './refresh';

describe('refresh', () => {
  it('invalidates only active event queries', async () => {
    const queryClient = new QueryClient();
    const spy = vi.spyOn(queryClient, 'invalidateQueries');
    await refreshEvents(queryClient, 'baby-1');
    expect(spy).toHaveBeenCalledWith({ queryKey: ['events', 'baby-1'] });
  });

  it('refetches families even when no screen is showing them', async () => {
    const queryClient = new QueryClient();
    const spy = vi.spyOn(queryClient, 'invalidateQueries');
    await refreshFamilies(queryClient);
    expect(spy).toHaveBeenCalledWith({ queryKey: ['families'], refetchType: 'all' });
  });

  it('refetches only the queries on screen whose last load failed', async () => {
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const calls: string[] = [];
    let offline = true;
    const watch = (key: string, fails: boolean) =>
      new QueryObserver(queryClient, {
        queryKey: [key],
        queryFn: async () => {
          calls.push(key);
          if (fails && offline) throw new Error('offline');
          return key;
        },
      }).subscribe(() => undefined);
    const stop = [watch('loaded', false), watch('failed', true)];
    await vi.waitFor(() => expect(queryClient.getQueryState(['failed'])?.status).toBe('error'));
    calls.length = 0;
    offline = false;
    await refetchFailed(queryClient);
    expect(calls).toEqual(['failed']);
    for (const unsubscribe of stop) unsubscribe();
  });
});
