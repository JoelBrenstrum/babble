// @vitest-environment jsdom
import { bedtimePlan, DEFAULT_NIGHT_START_MINUTES, insightsSince, predictAhead } from '@babble/domain';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import { createElement, type ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { sampleBaby, sampleEvents, sampleFamily } from '../fixtures';
import { fakeClient } from '../test-utils';
import type { BabySettings } from '../types';
import { useBedtimePlan, useBedtimePlanHiding, useInsights, usePrediction } from './use-insights';

const NOW = new Date('2026-10-13T02:00:00Z');
const settingsRow = {
  baby_id: sampleBaby.id,
  night_start_minutes: 1200,
  night_end_minutes: 400,
  bedtime_plan_enabled: true,
  bedtime_plan_hidden_until: null,
  wind_down_minutes: 20,
} as BabySettings;
const { hideBedtimePlan, fetchSettings, fetchBetween, fetchSince } = vi.hoisted(() => ({
  hideBedtimePlan: vi.fn(async (_client: unknown, _babyId: string, _until: string | null) => undefined),
  fetchSettings: vi.fn(async () => settingsRow),
  fetchBetween: vi.fn(async (_from: string, _to: string) => sampleEvents(NOW)),
  fetchSince: vi.fn(async () => sampleEvents(NOW)),
}));
vi.mock('../families', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../families')>()),
  getBabySettings: () => fetchSettings(),
  hideBedtimePlan: (client: unknown, babyId: string, until: string | null) => hideBedtimePlan(client, babyId, until),
}));
vi.mock('../events', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../events')>()),
  listEventsBetween: (_client: unknown, _babyId: string, from: string, to: string) => fetchBetween(from, to),
  listEvents: () => fetchSince(),
}));

function setup() {
  const { client } = fakeClient(() => ({ body: null }));
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: ReactNode }) =>
    createElement(QueryClientProvider, { client: queryClient }, children);
  return { client, wrapper, queryClient };
}

const plus = { ...sampleFamily, plan: 'plus' };

describe('useInsights', () => {
  it('is locked on the free plan when billing is on and fetches nothing', () => {
    const { client, wrapper } = setup();
    const { result } = renderHook(() => useInsights(client, true, sampleBaby, sampleFamily, NOW), { wrapper });
    expect(result.current).toEqual({ locked: true });
    expect(fetchBetween).not.toHaveBeenCalled();
  });

  it('asks for events from the default night start before settings load, then reports', async () => {
    const { client, wrapper } = setup();
    const { result } = renderHook(() => useInsights(client, true, sampleBaby, plus, NOW), { wrapper });
    expect(result.current).toEqual({ locked: false, report: null });
    await waitFor(() => expect(result.current).toMatchObject({ locked: false, report: expect.anything() }));
    const scope = { timeZone: sampleBaby.timezone, dayStartMinutes: sampleBaby.day_start_minutes };
    const [firstFrom] = fetchBetween.mock.calls[0]!;
    expect(firstFrom).toBe(
      insightsSince('2026-10-13', { ...scope, nightStartMinutes: DEFAULT_NIGHT_START_MINUTES, nightEndMinutes: 420 }),
    );
  });
});

describe('usePrediction', () => {
  it('is null without the predictions feature', () => {
    const { client, wrapper } = setup();
    const { result } = renderHook(() => usePrediction(client, true, sampleBaby, sampleFamily, NOW), { wrapper });
    expect(result.current).toBeNull();
  });

  it('predicts from recent events once they load', async () => {
    const { client, wrapper } = setup();
    fetchSince.mockClear();
    const { result } = renderHook(() => usePrediction(client, false, sampleBaby, sampleFamily, NOW), { wrapper });
    await waitFor(() => expect(fetchSince).toHaveBeenCalledTimes(1));
    const expected = predictAhead(sampleEvents(NOW), NOW, {
      timeZone: sampleBaby.timezone,
      birthDate: sampleBaby.birth_date,
    });
    await waitFor(() => expect(result.current).toEqual(expected));
  });
});

describe('useBedtimePlan', () => {
  it('needs the predictions feature, even with the sleep already loaded', async () => {
    const { client, wrapper, queryClient } = setup();
    const baby = { ...sampleBaby, birth_date: '2026-03-01' };
    const withPlan = (family: typeof sampleFamily) =>
      renderHook(() => useBedtimePlan(client, true, baby, family, NOW), { wrapper }).result;
    const paid = withPlan(plus);
    await waitFor(() => expect(paid.current).not.toBeNull());
    const free = withPlan(sampleFamily);
    await waitFor(() => expect(queryClient.isFetching()).toBe(0));
    expect(free.current).toBeNull();
  });

  it('plans back from the start of night once events and settings load', async () => {
    const { client, wrapper } = setup();
    const baby = { ...sampleBaby, birth_date: '2026-03-01' };
    const { result } = renderHook(() => useBedtimePlan(client, false, baby, sampleFamily, NOW), { wrapper });
    const expected = bedtimePlan(sampleEvents(NOW), NOW, {
      timeZone: baby.timezone,
      birthDate: baby.birth_date,
      night: { nightStartMinutes: 1200, nightEndMinutes: 400 },
    });
    expect(expected).not.toBeNull();
    await waitFor(() => expect(result.current).toEqual(expected));
  });

  it('is null when the plan is turned off for the baby', async () => {
    fetchSettings.mockResolvedValueOnce({ ...settingsRow, bedtime_plan_enabled: false });
    const { client, wrapper, queryClient } = setup();
    const baby = { ...sampleBaby, birth_date: '2026-03-01' };
    const { result } = renderHook(() => useBedtimePlan(client, false, baby, sampleFamily, NOW), { wrapper });
    await waitFor(() => expect(queryClient.isFetching()).toBe(0));
    expect(result.current).toBeNull();
  });
});

describe('useBedtimePlanHiding', () => {
  const baby = { ...sampleBaby, birth_date: '2026-03-01' };
  const render = (canLog: boolean) => {
    const { client, wrapper } = setup();
    return renderHook(
      () => {
        const plan = useBedtimePlan(client, false, baby, sampleFamily, NOW);
        return { plan, hiding: useBedtimePlanHiding(client, false, baby, sampleFamily, plan, NOW, canLog) };
      },
      { wrapper },
    ).result;
  };

  it('hides the plan for the family and brings it back', async () => {
    const result = render(true);
    await waitFor(() => expect(result.current.hiding.hide).not.toBeNull());
    await act(async () => void (await result.current.hiding.hide!()));
    const until = hideBedtimePlan.mock.calls.at(-1)![2]!;
    expect(Date.parse(until)).toBeGreaterThan(NOW.getTime());
    expect(result.current.plan).toBeNull();
    expect(result.current.hiding.hiddenUntil).not.toBeNull();

    await act(async () => void (await result.current.hiding.show!()));
    expect(hideBedtimePlan).toHaveBeenLastCalledWith(expect.anything(), baby.id, null);
    expect(result.current.plan).not.toBeNull();
  });

  it('is not offered to people who only view', async () => {
    const result = render(false);
    await waitFor(() => expect(result.current.plan).not.toBeNull());
    expect(result.current.hiding.hide).toBeNull();
  });
});
