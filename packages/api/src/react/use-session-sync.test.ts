// @vitest-environment jsdom
import { focusManager, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook } from '@testing-library/react';
import type { BabyEvent } from '@babble/domain';
import { createElement, type ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { resetClock } from '../clock';
import { sampleBaby, sampleRunningSleep } from '../fixtures';
import { queryKeys } from '../queries';
import { fakeClient } from '../test-utils';
import { sessionMutationKey } from './session-mutations';
import { SESSION_SYNC_MS, useSessionSync } from './use-session-sync';

const babyId = sampleBaby.id;

function setup(running: BabyEvent[]) {
  const { client, requests } = fakeClient(({ url }) => ({
    body: url.pathname.endsWith('server_time') ? new Date().toISOString() : [],
  }));
  const queryClient = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity, retry: false } } });
  queryClient.setQueryData(queryKeys.runningEvents(babyId), running);
  const wrapper = ({ children }: { children: ReactNode }) =>
    createElement(QueryClientProvider, { client: queryClient }, children);
  const view = renderHook(() => useSessionSync(client, babyId), { wrapper });
  const count = (path: string) => requests.filter(({ url }) => url.pathname.endsWith(path)).length;
  return { queryClient, count, ...view };
}

const tick = (ms = SESSION_SYNC_MS) => act(() => vi.advanceTimersByTimeAsync(ms));

describe('useSessionSync', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => {
    vi.useRealTimers();
    focusManager.setFocused(undefined);
    resetClock();
  });

  it('syncs every few seconds while a session runs and stops once it has ended elsewhere', async () => {
    const { queryClient, count } = setup([sampleRunningSleep(new Date())]);
    const invalidate = vi.spyOn(queryClient, 'invalidateQueries');
    await tick();
    expect(count('/events')).toBeGreaterThan(0);
    expect(queryClient.getQueryData(queryKeys.runningEvents(babyId))).toEqual([]);
    expect(invalidate).toHaveBeenCalledWith({ queryKey: queryKeys.events(babyId) });
    const settled = count('/events');
    await tick(SESSION_SYNC_MS * 3);
    expect(count('/events')).toBe(settled);
  });

  it('syncs on focus even when nothing is running', async () => {
    const { count } = setup([]);
    focusManager.setFocused(false);
    await tick();
    expect(count('/events')).toBe(0);
    focusManager.setFocused(true);
    await tick(0);
    expect(count('/events')).toBe(1);
    expect(count('server_time')).toBe(1);
  });

  it('leaves the timer alone while a tap is still sending', async () => {
    const sleep = sampleRunningSleep(new Date());
    const { queryClient, count } = setup([sleep]);
    void queryClient
      .getMutationCache()
      .build(queryClient, { mutationKey: sessionMutationKey(babyId), mutationFn: () => new Promise(() => undefined) })
      .execute(undefined);
    await tick();
    expect(count('/events')).toBe(0);
    expect(queryClient.getQueryData(queryKeys.runningEvents(babyId))).toEqual([sleep]);
  });
});
