import type { BabySettings } from '@babble/api';
import { sampleBaby } from '@babble/api/fixtures';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import type { ReactNode } from 'react';
import { fixtureClient } from '@/fixtures/client';
import { BabyTrackingSettings, FamilyTrackingSettings } from './tracking-settings';

const mockSettings: BabySettings = {
  baby_id: sampleBaby.id,
  units: 'metric',
  night_start_minutes: 1140,
  night_end_minutes: 420,
  downtime_merge_threshold_sec: 15,
  auto_end_paused_session_min: 30,
  feed_reminder_enabled: false,
  feed_reminder_interval_min: null,
  feed_reminder_at_night: true,
  bedtime_plan_enabled: true,
  bedtime_plan_hidden_until: null,
  wind_down_minutes: 20,
  nappy_prompt: 'feed_start',
  asleep_prompt_enabled: true,
  updated_at: '2026-10-01T00:00:00Z',
};

const mockUpdateFamilySettings = jest.fn();
const mockUpdateBabySettings = jest.fn();
jest.mock('@babble/api', () => {
  const api = jest.requireActual('@babble/api');
  return {
    ...api,
    babySettingsQuery: (_client: unknown, babyId: string) => ({
      queryKey: api.queryKeys.babySettings(babyId),
      queryFn: async () => mockSettings,
    }),
    updateBabySettings: (...args: unknown[]) => mockUpdateBabySettings(...args),
    updateFamilySettings: (...args: unknown[]) => mockUpdateFamilySettings(...args),
  };
});

function wrap(children: ReactNode) {
  return <QueryClientProvider client={new QueryClient()}>{children}</QueryClientProvider>;
}

describe('FamilyTrackingSettings', () => {
  it('saves units for the whole family', async () => {
    mockUpdateFamilySettings.mockResolvedValue({ family_id: 'family-1', units: 'imperial' });
    await render(
      wrap(
        <FamilyTrackingSettings client={fixtureClient} familyId="family-1" babyId={sampleBaby.id} disabled={false} />,
      ),
    );
    await fireEvent.press(await screen.findByText('Imperial'));
    await waitFor(() =>
      expect(mockUpdateFamilySettings).toHaveBeenCalledWith(fixtureClient, 'family-1', { units: 'imperial' }),
    );
    expect(mockUpdateBabySettings).not.toHaveBeenCalled();
    expect(screen.queryByText('Feed reminders')).toBeNull();
  });
});

describe('BabyTrackingSettings', () => {
  it('keeps units and feed rules out of the baby settings', async () => {
    await render(wrap(<BabyTrackingSettings client={fixtureClient} babyId={sampleBaby.id} disabled={false} />));
    expect(await screen.findByText('Reminders and night')).toBeTruthy();
    expect(screen.queryByText('Units')).toBeNull();
    expect(screen.queryByText('Ignore gaps shorter than')).toBeNull();
    expect(screen.queryByText('Bedtime plan')).toBeNull();
  });

  it('can hide the bedtime plan', async () => {
    mockUpdateBabySettings.mockResolvedValue({ ...mockSettings, bedtime_plan_enabled: false });
    await render(
      wrap(<BabyTrackingSettings client={fixtureClient} babyId={sampleBaby.id} disabled={false} bedtimePlan />),
    );
    expect(await screen.findByText('Bedtime plan')).toBeTruthy();
    expect(screen.getByRole('radio', { name: 'Show', checked: true })).toBeTruthy();
    await fireEvent.press(screen.getByRole('radio', { name: 'Hide' }));
    await waitFor(() =>
      expect(mockUpdateBabySettings).toHaveBeenCalledWith(fixtureClient, sampleBaby.id, {
        bedtime_plan_enabled: false,
      }),
    );
    expect(await screen.findByRole('radio', { name: 'Hide', checked: true })).toBeTruthy();
  });

  it('can stop asking whether the baby is asleep', async () => {
    mockUpdateBabySettings.mockResolvedValue({ ...mockSettings, asleep_prompt_enabled: false });
    await render(wrap(<BabyTrackingSettings client={fixtureClient} babyId={sampleBaby.id} disabled={false} />));
    expect(await screen.findByText("Ask if they're asleep")).toBeTruthy();
    await fireEvent.press(screen.getAllByText("Don't ask").at(-1)!);
    await waitFor(() =>
      expect(mockUpdateBabySettings).toHaveBeenCalledWith(fixtureClient, sampleBaby.id, {
        asleep_prompt_enabled: false,
      }),
    );
    expect(await screen.findByRole('checkbox', { name: 'When a feed ends', checked: false })).toBeTruthy();
    expect(screen.getAllByRole('checkbox', { name: "Don't ask" }).at(-1)).toBeChecked();
  });
});
