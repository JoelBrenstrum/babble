import { queryKeys } from '@babble/api';
import { sampleBaby, sampleFamily, sampleRunningFeed, sampleRunningSleep } from '@babble/api/fixtures';
import type { BabyEvent } from '@babble/domain';
import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { Alert } from 'react-native';
import { ToastProvider } from '@/components/toast';
import { createFakeClient } from '@/fixtures/fake-client';
import { NapPromptProvider } from '@/features/nap-prompt';
import { RunningCard } from './running-card';
import type { RunningCardProps } from './running-card-shell';

const fake = createFakeClient();
jest.mock('@react-native-community/datetimepicker', () => {
  const { View } = jest.requireActual('react-native');
  return (props: object) => <View testID="picker" {...props} />;
});
jest.mock('expo-router', () => ({ router: { push: jest.fn() } }));
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
  SafeAreaView: jest.requireActual('react-native').View,
}));

function RunningCards({ event, ...props }: RunningCardProps) {
  const { data } = useQuery({
    queryKey: queryKeys.runningEvents(event.babyId),
    queryFn: () => [event],
    initialData: [event],
    enabled: false,
  });
  return data.map((running) => <RunningCard key={running.id} event={running} {...props} />);
}

async function renderCard(
  startedSecondsAgo: number,
  sample: (now: Date) => BabyEvent = sampleRunningFeed,
  compact = false,
) {
  const now = new Date();
  const event = {
    ...sample(now),
    startedAt: new Date(now.getTime() - startedSecondsAgo * 1000).toISOString(),
  } as BabyEvent;
  const onDiscarded = jest.fn();
  await render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { gcTime: Infinity }, mutations: { gcTime: Infinity } } })}
    >
      <ToastProvider>
        <NapPromptProvider client={fake.client} babyId={event.babyId} babyName="Ada" timeZone={sampleBaby.timezone}>
          <RunningCards
            event={event}
            client={fake.client}
            timeZone={sampleBaby.timezone}
            members={sampleFamily.members}
            onDiscarded={onDiscarded}
            compact={compact}
          />
        </NapPromptProvider>
      </ToastProvider>
    </QueryClientProvider>,
  );
  return { event, onDiscarded };
}

beforeEach(() => {
  fake.rpc.mockClear();
  fake.update.mockClear();
});

describe('RunningCard discard', () => {
  it('discards a session under a minute old without asking', async () => {
    const alert = jest.spyOn(Alert, 'alert');
    const { onDiscarded } = await renderCard(20);
    await fireEvent.press(screen.getByRole('button', { name: 'Discard feed' }));
    expect(alert).not.toHaveBeenCalled();
    await waitFor(() => expect(fake.update).toHaveBeenCalled());
    expect(onDiscarded).toHaveBeenCalled();
  });

  it('confirms before discarding a longer session', async () => {
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
    await renderCard(10 * 60);
    await fireEvent.press(screen.getByRole('button', { name: 'Discard feed' }));
    expect(fake.update).not.toHaveBeenCalled();
    expect(alert).toHaveBeenCalledWith('Discard this feed?', expect.stringContaining('10m'), expect.any(Array));
    const buttons = alert.mock.calls[0]![2] as { text: string; onPress?: () => void }[];
    buttons.find((button) => button.text === 'Discard')!.onPress!();
    await waitFor(() => expect(fake.update).toHaveBeenCalled());
  });
});

describe('RunningCard start time', () => {
  it('moves the start earlier', async () => {
    const { event } = await renderCard(60);
    await fireEvent.press(screen.getByRole('button', { name: /change start time/i }));
    await fireEvent.press(screen.getByRole('button', { name: '10 min earlier' }));
    const expected = new Date(Date.parse(event.startedAt) - 10 * 60_000).toISOString();
    await waitFor(() =>
      expect(fake.rpc).toHaveBeenCalledWith('set_session_start', { target_event_id: event.id, start_at: expected }),
    );
  });
});

describe('RunningCard end time', () => {
  it('ends earlier, but not before the current side started', async () => {
    const { event } = await renderCard(30 * 60);
    await fireEvent.press(screen.getByRole('button', { name: 'Ended earlier?' }));
    expect(screen.getByRole('button', { name: '15 min ago' })).toBeDisabled();
    const before = Date.now();
    await fireEvent.press(screen.getByRole('button', { name: '5 min ago' }));
    await waitFor(() =>
      expect(fake.rpc).toHaveBeenCalledWith('end_session', { target_event_id: event.id, end_at: expect.any(String) }),
    );
    const at = Date.parse(fake.rpc.mock.calls[0]![1].end_at as string);
    expect(before - at).toBeGreaterThanOrEqual(5 * 60_000 - 1000);
    expect(before - at).toBeLessThan(5 * 60_000 + 1000);
  });
});

describe('RunningCard nap', () => {
  it('pauses a nap and shows the baby as awake', async () => {
    const { event } = await renderCard(30 * 60, sampleRunningSleep);
    expect(screen.getByText('Napping')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Pause nap' }));
    await waitFor(() => expect(fake.rpc).toHaveBeenCalledWith('pause_session', { target_event_id: event.id }));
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
    await renderCard(26 * 60, pausedFeed);
    expect(screen.getByText(/^Paused for 1m 1[23]s$/)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Right, last' })).toBeTruthy();
    expect(screen.getByTestId('session-dot-paused')).toBeTruthy();
  });

  it('names who started a running session', async () => {
    await renderCard(60);
    expect(screen.getByText('Started by Jane')).toBeTruthy();
    expect(screen.getByTestId('session-dot-running')).toBeTruthy();
  });
});

describe('RunningCard prompts', () => {
  it('offers the follow-up prompts once the feed has finished', async () => {
    await renderCard(10 * 60);
    await fireEvent.press(screen.getByRole('button', { name: 'Finish' }));
    expect(await screen.findByText('Is Ada asleep?')).toBeTruthy();
  });

  it('shows no prompt when finishing fails', async () => {
    fake.rpc.mockResolvedValueOnce({ data: null, error: new Error('offline') });
    await renderCard(10 * 60);
    await fireEvent.press(screen.getByRole('button', { name: 'Finish' }));
    await waitFor(() => expect(fake.rpc).toHaveBeenCalled());
    expect(screen.queryByText('Is Ada asleep?')).toBeNull();
  });
});

describe('RunningCard collapsed', () => {
  it('starts collapsed and opens and closes when tapped', async () => {
    await renderCard(10 * 60, sampleRunningFeed, true);
    expect(screen.queryByText('Ended earlier?')).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: /Feeding · Right/, expanded: false }));
    expect(screen.getByText('Ended earlier?')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Discard feed' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Finish feed' })).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: /Feeding · Right/, expanded: true }));
    expect(screen.queryByText('Ended earlier?')).toBeNull();
  });

  it('keeps an unsaved start time when closed and opened again', async () => {
    await renderCard(26 * 60, sampleRunningFeed, true);
    const toggle = () => fireEvent.press(screen.getByRole('button', { name: /^Feeding · Right/ }));
    await toggle();
    await fireEvent.press(screen.getByRole('button', { name: /change start time/i }));
    await fireEvent.press(screen.getByRole('button', { name: 'Start time time' }));
    const picker = screen.getByTestId('picker');
    await fireEvent(picker, 'onChange', { type: 'set' }, new Date(picker.props.value.getTime() - 3 * 60_000));
    expect(screen.getByRole('button', { name: 'Save start' })).toBeEnabled();
    await toggle();
    expect(screen.queryByRole('button', { name: 'Save start' })).toBeNull();
    await toggle();
    expect(screen.getByRole('button', { name: 'Save start' })).toBeEnabled();
  });

  it('pauses a nap without opening', async () => {
    const { event } = await renderCard(30 * 60, sampleRunningSleep, true);
    await fireEvent.press(screen.getByRole('button', { name: 'Pause nap' }));
    await waitFor(() => expect(fake.rpc).toHaveBeenCalledWith('pause_session', { target_event_id: event.id }));
    expect(await screen.findByText('Awake · nap paused')).toBeTruthy();
    expect(screen.queryByText('Ended earlier?')).toBeNull();
  });

  it('ends a nap without opening', async () => {
    const { event } = await renderCard(30 * 60, sampleRunningSleep, true);
    await fireEvent.press(screen.getByRole('button', { name: 'End nap' }));
    await waitFor(() =>
      expect(fake.rpc).toHaveBeenCalledWith('end_session', expect.objectContaining({ target_event_id: event.id })),
    );
    await waitFor(() => expect(screen.queryByText('Napping')).toBeNull());
  });

  it('offers the follow-up prompts when a feed is finished from the bar', async () => {
    await renderCard(10 * 60, sampleRunningFeed, true);
    await fireEvent.press(screen.getByRole('button', { name: 'Finish feed' }));
    expect(await screen.findByText('Is Ada asleep?')).toBeTruthy();
  });
});
