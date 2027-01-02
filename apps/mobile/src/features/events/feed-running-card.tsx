import {
  feedEndTime,
  formatDuration,
  formatTimer,
  pausedForMs,
  segmentTotals,
  SIDE_LABEL,
  type BabyEvent,
  type Side,
} from '@babble/domain';
import { clock } from '@babble/api';
import { router } from 'expo-router';
import { Pressable, Text, View } from 'react-native';
import { Button } from '@/components/button';
import { useNapPrompt } from '@/features/nap-prompt';
import { RunningCardFrame, useRunningCardShell, type RunningCardProps } from './running-card-shell';
import { useNow, useSessionPrompts } from '@babble/api/react';

type FeedEvent = Extract<BabyEvent, { type: 'breast_feed' | 'pump' }>;

export function FeedRunningCard(props: RunningCardProps & { event: FeedEvent }) {
  const { event, client } = props;
  const now = useNow(1000);
  const { action, noun, requestDiscard, startControls, endControls } = useRunningCardShell(props);
  const showPrompts = useNapPrompt();
  const promptsFor = useSessionPrompts(client, event.babyId);

  const totals = segmentTotals(event.segments, now);
  const open = totals.open;
  const paused = open === null;
  const currentMs = open ? now.getTime() - Date.parse(open.startedAt) : 0;
  const title = event.type === 'pump' ? 'Pumping' : 'Feeding';
  const time = formatTimer(paused ? totals.activeMs : currentMs);
  const total = `total ${formatDuration(totals.activeMs)}`;
  const pauseLabel = paused ? 'Resume' : 'Pause';
  const ending = action.isPending && action.variables?.action.kind === 'end';
  const togglePause = () => action.mutate({ event, action: paused ? { kind: 'resume' } : { kind: 'pause' } });

  async function pressSide(side: Side, active: boolean) {
    const prompts = active ? [] : promptsFor({ kind: 'side', event, side });
    const ok = await action
      .mutateAsync({
        event,
        action: active ? { kind: 'pause' } : paused ? { kind: 'resume', side } : { kind: 'switch', side },
      })
      .then(
        () => true,
        () => false,
      );
    if (ok) showPrompts(prompts);
  }

  async function finish(at?: string) {
    const prompts = promptsFor({ kind: 'end', event, at: at ?? feedEndTime(event, clock.now()) });
    const ok = await action.mutateAsync({ event, action: { kind: 'end', at } }).then(
      () => true,
      () => false,
    );
    if (!ok) return;
    showPrompts(prompts);
    if (event.type === 'pump') router.push({ pathname: '/events/[id]', params: { id: event.id, finish: '1' } });
  }

  return (
    <RunningCardFrame
      className={`border-2 bg-raised ${event.type === 'pump' ? 'border-pump/40' : 'border-feed-right/40'}`}
      compact={props.compact}
      title={open ? `${title} · ${SIDE_LABEL[open.side]}` : `${title} · paused`}
      paused={paused}
      time={time}
      note={paused ? undefined : total}
      eventId={event.id}
      noun={noun}
      onDiscard={requestDiscard}
      pauseLabel={pauseLabel}
      onPause={togglePause}
      endLabel="Finish"
      ending={ending}
      onEnd={() => void finish()}
    >
      <View className="flex-row items-baseline gap-3">
        <Text className={`font-medium text-timer-lg ${paused ? 'text-ink-2' : 'text-ink'}`}>{time}</Text>
        <Text className="font-sans text-meta text-ink-2">
          {paused ? `Paused for ${formatDuration(pausedForMs(event.segments, now) ?? 0)}` : total}
        </Text>
      </View>
      {startControls}
      <View className="flex-row gap-3">
        {(['left', 'right'] as const).map((side) => {
          const active = open?.side === side;
          const ms = side === 'left' ? totals.leftMs : totals.rightMs;
          const solid = side === 'left' ? 'bg-feed-left' : 'bg-feed-right';
          const soft =
            side === 'left'
              ? 'bg-feed-left-soft border border-feed-left/40'
              : 'bg-feed-right-soft border border-feed-right/40';
          const state = active ? ' · on' : paused && side === totals.lastSide ? ' · last' : '';
          const text = active ? 'text-ink-on-solid' : side === 'left' ? 'text-on-feed-left' : 'text-on-feed-right';
          return (
            <Pressable
              key={side}
              accessibilityRole="button"
              accessibilityLabel={`${SIDE_LABEL[side]}${state.replace(' ·', ',')}`}
              accessibilityState={{ selected: active }}
              onPress={() => void pressSide(side, active)}
              className={`min-h-tap-lg flex-1 flex-row items-center gap-3 rounded-card px-4 py-3 ${active ? solid : soft}`}
            >
              <Text className={`font-bold text-row-title ${text}`}>{side === 'left' ? 'L' : 'R'}</Text>
              <View>
                <Text className={`font-semibold text-label ${text}`}>{`${SIDE_LABEL[side]}${state}`}</Text>
                <Text className={`font-sans text-meta ${text}`}>{formatDuration(ms)}</Text>
              </View>
            </Pressable>
          );
        })}
      </View>
      <View className="flex-row gap-3">
        <Button variant="secondary" size="lg" className="flex-1" onPress={togglePause}>
          {pauseLabel}
        </Button>
        <Button size="lg" className="flex-1" onPress={() => void finish()} loading={ending}>
          Finish
        </Button>
      </View>
      {endControls(finish)}
    </RunningCardFrame>
  );
}
