import { queryKeys, type BabbleClient, type BabySettings } from '@babble/api';
import { NotifyProvider } from '@babble/api/react';
import { sampleBaby, sampleFamily, sampleRunningFeed, sampleRunningSleep } from '@babble/api/fixtures';
import type { BabyEvent } from '@babble/domain';
import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ComponentProps } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ToastProvider, useToast } from '#/components/ui/toast';
import { FixtureRouter } from '#/fixtures/router';
import { NapPromptProvider } from '#/features/nap-prompt';
import { RunningCard } from './running-card';

const eq = vi.fn();
const rpc = vi.fn();
const select = vi.fn();
const client = {
  from: (table: string) =>
    table === 'baby_settings' ? { select: () => ({ eq: () => ({ single: select }) }) } : { update: () => ({ eq }) },
  rpc,
} as unknown as BabbleClient;

const settings: BabySettings = {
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

function ToastBridge({ children }: { children: React.ReactNode }) {
  const toast = useToast();
  return (
    <NotifyProvider
      notify={(next) =>
        toast({ message: next.message, action: next.action && { label: next.action.label, onClick: next.action.run } })
      }
    >
      {children}
    </NotifyProvider>
  );
}

function RunningCards({ event, ...props }: ComponentProps<typeof RunningCard>) {
  const { data } = useQuery({
    queryKey: queryKeys.runningEvents(event.babyId),
    queryFn: () => [event],
    initialData: [event],
    enabled: false,
  });
  return data.map((running) => <RunningCard key={running.id} event={running} {...props} />);
}

function renderCard(
  startedSecondsAgo: number,
  sample: (now: Date) => BabyEvent = sampleRunningFeed,
  nappyPrompt: BabySettings['nappy_prompt'] = 'feed_start',
  props: { compact?: boolean; readOnly?: boolean } = {},
) {
  const now = new Date();
  const event = {
    ...sample(now),
    startedAt: new Date(now.getTime() - startedSecondsAgo * 1000).toISOString(),
  } as BabyEvent;
  const onDiscarded = vi.fn();
  const queryClient = new QueryClient({
    defaultOptions: { queries: { gcTime: Infinity }, mutations: { gcTime: Infinity } },
  });
  const row = { ...settings, nappy_prompt: nappyPrompt };
  queryClient.setQueryData(queryKeys.babySettings(event.babyId), row);
  select.mockResolvedValue({ data: row, error: null });
  render(
    <QueryClientProvider client={queryClient}>
      <ToastProvider>
        <ToastBridge>
          <FixtureRouter>
            <NapPromptProvider client={client} babyId={event.babyId} babyName="Ada" timeZone={sampleBaby.timezone}>
              <RunningCards
                event={event}
                client={client}
                timeZone={sampleBaby.timezone}
                members={sampleFamily.members}
                onDiscarded={onDiscarded}
                {...props}
              />
            </NapPromptProvider>
          </FixtureRouter>
        </ToastBridge>
      </ToastProvider>
    </QueryClientProvider>,
  );
  return { event, onDiscarded };
}

describe('RunningCard discard', () => {
  beforeEach(() => {
    eq.mockReset().mockResolvedValue({ error: null });
    rpc.mockReset().mockResolvedValue({ data: null, error: null });
  });

  it('discards a session under a minute old straight away, with undo', async () => {
    const { event, onDiscarded } = renderCard(30);
    await userEvent.click(await screen.findByRole('button', { name: 'Discard feed' }));
    await waitFor(() => expect(eq).toHaveBeenCalledWith('id', event.id));
    expect(await screen.findByText('Feed discarded')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Undo' })).toBeInTheDocument();
    await waitFor(() => expect(onDiscarded).toHaveBeenCalled());
  });

  it('asks for confirmation once a session has run for a minute', async () => {
    const { event } = renderCard(26 * 60);
    await userEvent.click(await screen.findByRole('button', { name: 'Discard feed' }));
    expect(eq).not.toHaveBeenCalled();
    expect(screen.getByRole('alertdialog', { name: 'Discard this feed?' })).toHaveTextContent('running for 26m');

    await userEvent.click(screen.getByRole('button', { name: 'Keep feed' }));
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    expect(eq).not.toHaveBeenCalled();

    await userEvent.click(screen.getByRole('button', { name: 'Discard feed' }));
    await userEvent.click(screen.getByRole('button', { name: 'Discard' }));
    await waitFor(() => expect(eq).toHaveBeenCalledWith('id', event.id));
  });
});

function pausedFeed(now: Date): BabyEvent {
  const feed = sampleRunningFeed(now);
  if (feed.type !== 'breast_feed') throw new Error('expected a breastfeed');
  const pausedAt = new Date(now.getTime() - 72_000).toISOString();
  return { ...feed, segments: feed.segments.map((segment) => ({ ...segment, endedAt: segment.endedAt ?? pausedAt })) };
}

describe('RunningCard paused', () => {
  it('shows how long the feed has been paused and marks the last side', async () => {
    renderCard(26 * 60, pausedFeed);
    expect(await screen.findByText(/^Paused for 1m 1[23]s$/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Right · last/ })).toBeInTheDocument();
    expect(document.querySelector('[data-pulse]')).toBeNull();
  });

  it('pulses while a side is running and names who started it', async () => {
    renderCard(26 * 60);
    expect(await screen.findByText('Started by Jane')).toBeInTheDocument();
    expect(document.querySelector('[data-pulse]')).not.toBeNull();
  });
});

describe('RunningCard finishing', () => {
  beforeEach(() => {
    eq.mockReset().mockResolvedValue({ error: null });
    rpc.mockReset().mockResolvedValue({ data: null, error: null });
  });

  it('offers to start a nap only after the feed has ended', async () => {
    renderCard(26 * 60);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    await userEvent.click(await screen.findByRole('button', { name: 'Finish' }));
    expect(await screen.findByRole('dialog', { name: 'Is Ada asleep?' })).toBeInTheDocument();
    expect(rpc).toHaveBeenCalledWith('end_session', expect.objectContaining({ target_event_id: expect.any(String) }));
  });

  it('asks about a nappy after the nap prompt when settings put it at feed end', async () => {
    renderCard(26 * 60, sampleRunningFeed, 'feed_end');
    await userEvent.click(await screen.findByRole('button', { name: 'Finish' }));
    expect(await screen.findByRole('dialog', { name: 'Is Ada asleep?' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Not now' }));
    expect(await screen.findByRole('dialog', { name: "Change Ada's nappy?" })).toBeInTheDocument();
  });

  it('shows no prompt and swallows the rejection when ending fails', async () => {
    rpc.mockResolvedValue({ data: null, error: { message: 'Network request failed' } });
    renderCard(26 * 60);
    await userEvent.click(await screen.findByRole('button', { name: 'Finish' }));
    await waitFor(() => expect(rpc).toHaveBeenCalled());
    expect(await screen.findByText(/connection/i)).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('does not offer a nappy prompt when switching sides fails', async () => {
    rpc.mockResolvedValue({ data: null, error: { message: 'Network request failed' } });
    renderCard(26 * 60);
    await userEvent.click(await screen.findByRole('button', { name: /Left/ }));
    await waitFor(() => expect(rpc).toHaveBeenCalled());
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('ends a nap', async () => {
    renderCard(10 * 60, sampleRunningSleep);
    await userEvent.click(await screen.findByRole('button', { name: 'End nap' }));
    await waitFor(() => expect(rpc).toHaveBeenCalledWith('end_session', expect.anything()));
  });
});

describe('RunningCard collapsed', () => {
  beforeEach(() => {
    rpc.mockReset().mockResolvedValue({ data: null, error: null });
  });

  const body = (toggle: HTMLElement) => document.getElementById(toggle.getAttribute('aria-controls')!)!;

  it('starts collapsed and opens and closes when tapped', async () => {
    renderCard(26 * 60, sampleRunningFeed, 'feed_start', { compact: true });
    const toggle = await screen.findByRole('button', { name: /^Feeding · Right/ });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(toggle).toHaveTextContent(/total/);
    expect(body(toggle)).toHaveAttribute('inert');
    expect(screen.queryByRole('button', { name: 'Discard feed' })).not.toBeInTheDocument();

    await userEvent.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    expect(body(toggle)).not.toHaveAttribute('inert');
    expect(screen.getByRole('button', { name: 'Discard feed' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Open' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Finish feed' })).not.toBeInTheDocument();

    await userEvent.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
  });

  it('pauses and ends a nap without opening', async () => {
    const { event } = renderCard(10 * 60, sampleRunningSleep, 'feed_start', { compact: true });
    const toggle = await screen.findByRole('button', { name: /^Napping/ });
    const bar = within(toggle.parentElement!);
    await userEvent.click(bar.getByRole('button', { name: 'Pause nap' }));
    await waitFor(() => expect(rpc).toHaveBeenCalledWith('pause_session', { target_event_id: event.id }));
    await userEvent.click(bar.getByRole('button', { name: 'End nap' }));
    await waitFor(() => expect(rpc).toHaveBeenCalledWith('end_session', expect.anything()));
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
  });

  it('asks the follow-up question when a feed is finished from the bar', async () => {
    renderCard(26 * 60, sampleRunningFeed, 'feed_start', { compact: true });
    await userEvent.click(await screen.findByRole('button', { name: 'Finish feed' }));
    expect(await screen.findByRole('dialog', { name: 'Is Ada asleep?' })).toBeInTheDocument();
  });

  it('resumes a paused feed from the bar', async () => {
    renderCard(26 * 60, pausedFeed, 'feed_start', { compact: true });
    const toggle = await screen.findByRole('button', { name: /^Feeding · paused/ });
    await userEvent.click(within(toggle.parentElement!).getByRole('button', { name: 'Resume' }));
    await waitFor(() => expect(rpc).toHaveBeenCalledWith('resume_session', expect.anything()));
    await waitFor(() => expect(toggle).toHaveTextContent(/^Feeding · (Left|Right)/));
    expect(within(toggle.parentElement!).getByRole('button', { name: 'Pause' })).toBeInTheDocument();
  });

  it('lets a viewer open the card but not use its controls', async () => {
    renderCard(26 * 60, sampleRunningFeed, 'feed_start', { compact: true, readOnly: true });
    const toggle = await screen.findByRole('button', { name: /^Feeding · Right/ });
    expect(screen.getByRole('button', { name: 'Finish feed' })).toBeDisabled();
    await userEvent.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('button', { name: 'Finish' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Discard feed' })).toBeDisabled();
  });
});
