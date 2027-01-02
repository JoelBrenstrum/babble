import { clock, type BabbleClient, type Author } from '@babble/api';
import { useDiscardSession, useSessionAction } from '@babble/api/react';
import { discardNeedsConfirmation, formatDuration, sessionNoun, type BabyEvent } from '@babble/domain';
import { router } from 'expo-router';
import { ChevronDown, Pause, Play, Trash2 } from 'lucide-react-native';
import { useState, type ReactNode } from 'react';
import { Alert, LayoutAnimation, Pressable, Text, View } from 'react-native';
import { Avatar } from '@/components/avatar';
import { Button } from '@/components/button';
import { useReduceMotion } from '@/lib/reduce-motion';
import { useTokenColor } from '@/lib/theme';
import { EndTimeButton, EndTimeEditor } from './end-time-editor';
import { StartTimeButton, StartTimeEditor } from './start-time-editor';

const EXPAND_MS = 250;

export interface RunningCardProps {
  event: BabyEvent;
  client: BabbleClient;
  timeZone: string;
  members: Author[];
  compact?: boolean;
  onDiscarded?: () => void;
}

export function useRunningCardShell({ event, client, timeZone, members, onDiscarded }: RunningCardProps) {
  const action = useSessionAction(client, event.babyId);
  const discard = useDiscardSession(client, event.babyId);
  const noun = sessionNoun(event.type);
  const [editingStart, setEditingStart] = useState(false);
  const [editingEnd, setEditingEnd] = useState(false);
  const startedBy = members.find((member) => member.user_id === event.createdBy)?.display_name;

  function discardNow() {
    discard.mutate(event);
    onDiscarded?.();
  }

  function requestDiscard() {
    if (!discardNeedsConfirmation(event, clock.now())) return discardNow();
    const elapsed = formatDuration(clock.now().getTime() - Date.parse(event.startedAt), { seconds: false });
    Alert.alert(`Discard this ${noun}?`, `It's been running for ${elapsed}. You can undo straight after.`, [
      { text: `Keep ${noun}`, style: 'cancel' },
      { text: 'Discard', style: 'destructive', onPress: discardNow },
    ]);
  }

  const startControls: ReactNode = editingStart ? (
    <StartTimeEditor
      event={event}
      timeZone={timeZone}
      onCancel={() => setEditingStart(false)}
      onSave={(startedAt) => {
        setEditingStart(false);
        action.mutate({ event, action: { kind: 'set-start', startedAt } });
      }}
    />
  ) : (
    <View className="flex-row items-center justify-between gap-3">
      <StartTimeButton event={event} timeZone={timeZone} onPress={() => setEditingStart(true)} />
      {startedBy && (
        <View className="shrink flex-row items-center gap-2">
          <Avatar name={startedBy} />
          <Text numberOfLines={1} className="shrink font-sans text-meta text-ink-2">{`Started by ${startedBy}`}</Text>
        </View>
      )}
    </View>
  );

  const endControls = (end: (at?: string) => void): ReactNode =>
    editingEnd ? (
      <EndTimeEditor
        event={event}
        timeZone={timeZone}
        onCancel={() => setEditingEnd(false)}
        onEnd={(at) => {
          setEditingEnd(false);
          end(at);
        }}
      />
    ) : (
      <EndTimeButton onPress={() => setEditingEnd(true)} />
    );

  return { action, noun, requestDiscard, startControls, endControls };
}

export function RunningCardFrame({
  sleep = false,
  className,
  compact = false,
  title,
  paused,
  time,
  note,
  eventId,
  noun,
  onDiscard,
  pauseLabel,
  onPause,
  endLabel,
  ending,
  onEnd,
  children,
}: {
  sleep?: boolean;
  className: string;
  compact?: boolean;
  title: string;
  paused: boolean;
  time: string;
  note?: string;
  eventId: string;
  noun: string;
  onDiscard: () => void;
  pauseLabel: string;
  onPause: () => void;
  endLabel: string;
  ending: boolean;
  onEnd: () => void;
  children: ReactNode;
}) {
  const [expanded, setExpanded] = useState(false);
  const reduceMotion = useReduceMotion();
  const trashColor = useTokenColor('--ink-3');
  const inkColor = useTokenColor('--ink');
  const open = !compact || expanded;
  const PauseIcon = paused ? Play : Pause;

  function toggle() {
    if (reduceMotion === false) {
      LayoutAnimation.configureNext(LayoutAnimation.create(EXPAND_MS, 'easeInEaseOut', 'opacity'));
    }
    setExpanded(!expanded);
  }

  const dot = (
    <View
      testID={paused ? 'session-dot-paused' : 'session-dot-running'}
      className={`size-3 rounded-full ${paused ? 'bg-session-downtime' : 'bg-session-active'}`}
    />
  );

  return (
    <View className={`rounded-card ${open ? 'gap-3 p-5' : 'py-2.5 pl-4 pr-3'} ${className}`}>
      <View className="flex-row items-center gap-2">
        {compact ? (
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ expanded: open }}
            onPress={toggle}
            className="min-h-tap flex-1 flex-row items-center gap-3 active:opacity-70"
          >
            {dot}
            <View className="shrink">
              <View className="flex-row items-center gap-1">
                <Text
                  numberOfLines={1}
                  className={`shrink text-ink ${open ? 'font-bold text-row-title' : 'font-semibold text-label'}`}
                >
                  {title}
                </Text>
                <View className={open ? 'rotate-180' : ''}>
                  <ChevronDown size={16} color={inkColor} strokeWidth={3} />
                </View>
              </View>
              {!open && (
                <View className="flex-row items-baseline gap-1.5">
                  <Text
                    className={`font-bold text-heading ${paused ? 'text-ink-2' : sleep ? 'text-on-sleep' : 'text-ink'}`}
                  >
                    {time}
                  </Text>
                  {note && (
                    <Text numberOfLines={1} className="shrink font-sans text-meta text-ink-2">
                      {note}
                    </Text>
                  )}
                </View>
              )}
            </View>
          </Pressable>
        ) : (
          <View className="flex-1 flex-row items-center gap-3">
            {dot}
            <Text numberOfLines={1} className="shrink font-bold text-row-title text-ink">
              {title}
            </Text>
          </View>
        )}
        {open ? (
          <>
            {compact && (
              <Pressable
                accessibilityRole="link"
                onPress={() => router.push(`/sessions/${eventId}`)}
                className="min-h-tap justify-center px-2"
              >
                <Text className="font-semibold text-meta text-primary">Open</Text>
              </Pressable>
            )}
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Discard ${noun}`}
              onPress={onDiscard}
              className="size-10 items-center justify-center rounded-full active:bg-danger-soft"
            >
              <Trash2 size={20} color={trashColor} strokeWidth={2.5} />
            </Pressable>
          </>
        ) : (
          <>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={pauseLabel}
              onPress={onPause}
              className="size-tap items-center justify-center rounded-full border border-line bg-raised active:bg-surface"
            >
              <PauseIcon size={20} color={inkColor} strokeWidth={2.75} />
            </Pressable>
            <Button
              variant={sleep ? 'sleep' : 'primary'}
              accessibilityLabel={`${endLabel} ${noun}`}
              className="rounded-full"
              loading={ending}
              onPress={onEnd}
            >
              {endLabel}
            </Button>
          </>
        )}
      </View>
      <View className="gap-3" style={{ display: open ? 'flex' : 'none' }}>
        {children}
      </View>
    </View>
  );
}
