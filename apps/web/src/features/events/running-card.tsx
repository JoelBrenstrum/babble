import { clock, type BabbleClient, type Author } from '@babble/api';
import { useDiscardSession, useNow, useSessionAction, useSessionPrompts } from '@babble/api/react';
import {
  discardNeedsConfirmation,
  feedEndTime,
  formatDuration,
  formatTimer,
  pausedForMs,
  segmentTotals,
  SIDE_LABEL,
  sessionNoun,
  summariseSleep,
  type BabyEvent,
  type EventOfType,
  type Side,
} from '@babble/domain';
import { Link, useNavigate } from '@tanstack/react-router';
import { ChevronDown, Moon, Pause, Play, Square, Trash2 } from 'lucide-react';
import { useId, useState, type ReactNode } from 'react';
import { Avatar } from '#/components/ui/avatar';
import { Button } from '#/components/ui/button';
import { ConfirmPanel } from '#/components/ui/confirm-panel';
import { cn } from '#/lib/cn';
import { useNapPrompt } from '#/features/nap-prompt';
import { EndTimeButton, EndTimeEditor } from './end-time-editor';
import { StartTimeButton, StartTimeEditor } from './start-time-editor';

const SIDE_BUTTON: Record<Side, { active: string; idle: string }> = {
  left: {
    active: 'bg-feed-left text-ink-on-solid shadow-[0_0_0_4px_rgb(var(--feed-left)/0.25)]',
    idle: 'border border-feed-left/40 bg-feed-left-soft text-on-feed-left',
  },
  right: {
    active: 'bg-feed-right text-ink-on-solid shadow-[0_0_0_4px_rgb(var(--feed-right)/0.25)]',
    idle: 'border border-feed-right/40 bg-feed-right-soft text-on-feed-right',
  },
};

const SIDES: readonly Side[] = ['left', 'right'];

interface RunningCardProps {
  client: BabbleClient;
  timeZone: string;
  members: Author[];
  compact?: boolean;
  readOnly?: boolean;
  onDiscarded?: () => void;
}

export function RunningCard({ event, ...props }: RunningCardProps & { event: BabyEvent }) {
  if (event.type === 'sleep') return <SleepRunningCard event={event} {...props} />;
  if (event.type === 'breast_feed' || event.type === 'pump') return <FeedRunningCard event={event} {...props} />;
  return null;
}

function useSessionEditors({
  event,
  client,
  timeZone,
  members,
  now,
  onDiscarded,
}: {
  event: BabyEvent;
  client: BabbleClient;
  timeZone: string;
  members: Author[];
  now: Date;
  onDiscarded?: () => void;
}) {
  const action = useSessionAction(client, event.babyId);
  const discard = useDiscardSession(client, event.babyId);
  const [confirming, setConfirming] = useState(false);
  const [editingStart, setEditingStart] = useState(false);
  const [editingEnd, setEditingEnd] = useState(false);
  const noun = sessionNoun(event.type);
  const startedBy = members.find((member) => member.user_id === event.createdBy)?.display_name;

  function confirmDiscard() {
    setConfirming(false);
    discard.mutate(event);
    onDiscarded?.();
  }

  function requestDiscard() {
    if (discardNeedsConfirmation(event, clock.now())) setConfirming(true);
    else confirmDiscard();
  }

  const discardControls = confirming ? (
    <ConfirmPanel
      label={`Discard this ${noun}?`}
      message={
        <>
          <strong>Discard this {noun}?</strong> It's been running for{' '}
          {formatDuration(now.getTime() - Date.parse(event.startedAt), { seconds: false })}. You can undo straight
          after.
        </>
      }
      confirmLabel="Discard"
      cancelLabel={`Keep ${noun}`}
      onConfirm={confirmDiscard}
      onCancel={() => setConfirming(false)}
    />
  ) : null;

  const startControls = editingStart ? (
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
    <div className="flex items-center justify-between gap-3">
      <div className="flex shrink-0">
        <StartTimeButton event={event} timeZone={timeZone} onClick={() => setEditingStart(true)} />
      </div>
      {startedBy && (
        <span className="flex min-w-0 items-center gap-2 text-meta text-ink-2">
          <Avatar name={startedBy} className="size-7 shrink-0 text-caption" />
          <span className="truncate">Started by {startedBy}</span>
        </span>
      )}
    </div>
  );

  const endControls = (end: (at?: string) => void) =>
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
      <EndTimeButton onClick={() => setEditingEnd(true)} />
    );

  return { action, noun, requestDiscard, discardControls, startControls, endControls };
}

function SleepRunningCard({
  event,
  client,
  timeZone,
  members,
  compact = false,
  readOnly = false,
  onDiscarded,
}: RunningCardProps & { event: EventOfType<'sleep'> }) {
  const now = useNow(1000);
  const { action, noun, requestDiscard, discardControls, startControls, endControls } = useSessionEditors({
    event,
    client,
    timeZone,
    members,
    now,
    onDiscarded,
  });
  const sleep = summariseSleep(event, now);
  const ending = action.isPending && action.variables?.action.kind === 'end';
  const togglePause = () => action.mutate({ event, action: sleep.paused ? { kind: 'resume' } : { kind: 'pause' } });

  return (
    <Shell
      tone="sleep"
      compact={compact}
      readOnly={readOnly}
      title={sleep.paused ? 'Awake · nap paused' : 'Napping'}
      paused={sleep.paused}
      time={formatTimer(sleep.asleepMs)}
      eventId={event.id}
      noun={noun}
      onDiscard={requestDiscard}
      pauseLabel={sleep.paused ? 'Resume nap' : 'Pause nap'}
      onPause={togglePause}
      endLabel="End"
      ending={ending}
      onEnd={() => action.mutate({ event, action: { kind: 'end' } })}
    >
      {discardControls}
      <div className="flex flex-wrap items-baseline gap-x-3">
        <span className={cn('tabular text-timer-lg font-medium', sleep.paused ? 'text-ink-2' : 'text-on-sleep')}>
          {formatTimer(sleep.asleepMs)}
        </span>
        {sleep.wakeUps > 0 && (
          <span className="tabular text-meta text-ink-2">
            awake {formatDuration(sleep.awakeMs)} · {sleep.wakeUps === 1 ? '1 wake-up' : `${sleep.wakeUps} wake-ups`}
          </span>
        )}
      </div>
      {startControls}
      <div className="mt-2 grid grid-cols-2 gap-3">
        <Button variant="secondary" size="lg" onClick={togglePause}>
          {sleep.paused ? (
            <Play className="size-5" strokeWidth={2.75} />
          ) : (
            <Pause className="size-5" strokeWidth={2.75} />
          )}
          {sleep.paused ? 'Resume nap' : 'Pause nap'}
        </Button>
        <Button
          size="lg"
          className="bg-sleep text-ink-on-solid hover:bg-on-sleep"
          loading={ending}
          onClick={() => action.mutate({ event, action: { kind: 'end' } })}
        >
          {!ending && <Moon className="size-5" strokeWidth={2.75} />}
          End nap
        </Button>
      </div>
      {endControls((at) => action.mutate({ event, action: { kind: 'end', at } }))}
    </Shell>
  );
}

function FeedRunningCard({
  event,
  client,
  timeZone,
  members,
  compact = false,
  readOnly = false,
  onDiscarded,
}: RunningCardProps & { event: EventOfType<'breast_feed'> | EventOfType<'pump'> }) {
  const now = useNow(1000);
  const { action, noun, requestDiscard, discardControls, startControls, endControls } = useSessionEditors({
    event,
    client,
    timeZone,
    members,
    now,
    onDiscarded,
  });
  const showNapPrompt = useNapPrompt();
  const promptsFor = useSessionPrompts(client, event.babyId);
  const navigate = useNavigate();

  const totals = segmentTotals(event.segments, now);
  const open = totals.open;
  const paused = open === null;
  const currentMs = open ? now.getTime() - Date.parse(open.startedAt) : 0;
  const title = event.type === 'pump' ? 'Pumping' : 'Feeding';
  const time = formatTimer(paused ? totals.activeMs : currentMs);
  const total = `total ${formatDuration(totals.activeMs)}`;
  const ending = action.isPending && action.variables?.action.kind === 'end';
  const togglePause = () => action.mutate({ event, action: paused ? { kind: 'resume' } : { kind: 'pause' } });

  async function pressSide(side: Side, active: boolean) {
    const prompts = active ? [] : promptsFor({ kind: 'side', event, side });
    try {
      await action.mutateAsync({
        event,
        action: active ? { kind: 'pause' } : paused ? { kind: 'resume', side } : { kind: 'switch', side },
      });
    } catch {
      return;
    }
    prompts.forEach(showNapPrompt);
  }

  async function finish(at?: string) {
    const prompts = promptsFor({ kind: 'end', event, at: at ?? feedEndTime(event, clock.now()) });
    try {
      await action.mutateAsync({ event, action: { kind: 'end', at } });
    } catch {
      return;
    }
    if (event.type === 'pump') {
      void navigate({ to: '/events/$eventId', params: { eventId: event.id }, search: { finish: true } });
      return;
    }
    prompts.forEach(showNapPrompt);
  }

  return (
    <Shell
      tone={event.type === 'pump' ? 'pump' : 'feed'}
      compact={compact}
      readOnly={readOnly}
      title={open ? `${title} · ${SIDE_LABEL[open.side]}` : `${title} · paused`}
      paused={paused}
      time={time}
      note={paused ? undefined : total}
      eventId={event.id}
      noun={noun}
      onDiscard={requestDiscard}
      pauseLabel={paused ? 'Resume' : 'Pause'}
      onPause={togglePause}
      endLabel="Finish"
      ending={ending}
      onEnd={() => void finish()}
    >
      {discardControls}
      <div className="flex items-baseline gap-3">
        <span className={cn('tabular text-timer-lg font-medium', paused && 'text-ink-2')}>{time}</span>
        <span className="tabular text-meta text-ink-2">
          {paused ? `Paused for ${formatDuration(pausedForMs(event.segments, now) ?? 0)}` : total}
        </span>
      </div>
      {startControls}
      <div className="grid grid-cols-2 gap-3">
        {SIDES.map((side) => {
          const active = open?.side === side;
          return (
            <button
              key={side}
              type="button"
              aria-pressed={active}
              onClick={() => void pressSide(side, active)}
              className={cn(
                'flex min-h-tap-lg items-center gap-3 rounded-card px-4 py-3 text-left transition-colors duration-base',
                SIDE_BUTTON[side][active ? 'active' : 'idle'],
              )}
            >
              <span className="grid size-9 place-items-center rounded-full bg-black/10 text-row-title font-bold">
                {SIDE_LABEL[side][0]}
              </span>
              <span className="flex flex-col">
                <span className="text-label font-semibold">
                  {SIDE_LABEL[side]}
                  {active && ' · on'}
                  {paused && side === totals.lastSide && ' · last'}
                </span>
                <span className="tabular text-meta">
                  {formatDuration(side === 'left' ? totals.leftMs : totals.rightMs)}
                </span>
              </span>
            </button>
          );
        })}
      </div>
      <div className="grid grid-cols-2 gap-3">
        <Button variant="secondary" size="lg" onClick={togglePause}>
          {paused ? <Play className="size-5" strokeWidth={2.75} /> : <Pause className="size-5" strokeWidth={2.75} />}
          {paused ? 'Resume' : 'Pause'}
        </Button>
        <Button size="lg" onClick={() => void finish()} loading={ending}>
          <Square className="size-4" strokeWidth={3} />
          Finish
        </Button>
      </div>
      {endControls((at) => void finish(at))}
    </Shell>
  );
}

function Shell({
  tone,
  compact,
  readOnly,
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
  tone: 'sleep' | 'feed' | 'pump';
  compact: boolean;
  readOnly: boolean;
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
  const bodyId = useId();
  const [expanded, setExpanded] = useState(false);
  const open = !compact || expanded;
  const PauseIcon = paused ? Play : Pause;

  return (
    <section
      className={cn(
        'rounded-card shadow-raised',
        tone === 'sleep' && 'bg-sleep-soft',
        tone === 'feed' && 'border-2 border-feed-right/40 bg-raised',
        tone === 'pump' && 'border-2 border-pump/40 bg-raised',
      )}
    >
      <div className={cn('flex items-center gap-2', compact ? 'py-2.5 pl-4 pr-3' : 'px-5 pb-2 pt-4')}>
        {compact ? (
          <button
            type="button"
            aria-expanded={open}
            aria-controls={bodyId}
            onClick={() => setExpanded(!expanded)}
            className="flex min-h-tap min-w-0 flex-1 items-center gap-3 rounded-tile text-left"
          >
            <SessionDot paused={paused} />
            <span className="min-w-0">
              <span
                className={cn(
                  'flex items-center gap-1',
                  open ? 'text-row-title font-bold' : 'text-label font-semibold',
                )}
              >
                <span className="truncate">{title}</span>
                <ChevronDown
                  aria-hidden
                  className={cn(
                    'size-4 shrink-0 transition-transform duration-300 motion-reduce:transition-none',
                    open && 'rotate-180',
                  )}
                  strokeWidth={3}
                />
              </span>
              {!open && (
                <span className="tabular flex items-baseline gap-1.5 whitespace-nowrap">
                  <span
                    className={cn(
                      'text-heading font-bold',
                      paused ? 'text-ink-2' : tone === 'sleep' && 'text-on-sleep',
                    )}
                  >
                    {time}
                  </span>
                  {note && <span className="truncate text-meta text-ink-2">{note}</span>}
                </span>
              )}
            </span>
          </button>
        ) : (
          <div className="flex min-w-0 flex-1 items-center gap-3">
            <SessionDot paused={paused} />
            <span className="truncate text-row-title font-bold">{title}</span>
          </div>
        )}
        <fieldset disabled={readOnly} className="contents">
          {open ? (
            <>
              {compact && (
                <Link
                  to="/sessions/$eventId"
                  params={{ eventId }}
                  className="px-2 text-meta font-semibold text-primary underline-offset-4 hover:underline"
                >
                  Open
                </Link>
              )}
              <button
                type="button"
                aria-label={`Discard ${noun}`}
                title={`Discard ${noun}`}
                onClick={onDiscard}
                className="-mr-2 grid size-10 place-items-center rounded-full text-ink-3 hover:bg-danger-soft hover:text-on-danger"
              >
                <Trash2 className="size-5" strokeWidth={2.5} />
              </button>
            </>
          ) : (
            <>
              <Button
                variant="secondary"
                size="icon"
                aria-label={pauseLabel}
                title={pauseLabel}
                onClick={onPause}
                className="shrink-0 rounded-full"
              >
                <PauseIcon className="size-5" strokeWidth={2.75} />
              </Button>
              <Button
                aria-label={`${endLabel} ${noun}`}
                loading={ending}
                onClick={onEnd}
                className={cn(
                  'shrink-0 rounded-full',
                  tone === 'sleep' && 'bg-sleep text-ink-on-solid hover:bg-on-sleep',
                )}
              >
                {endLabel}
              </Button>
            </>
          )}
        </fieldset>
      </div>
      <div
        id={bodyId}
        inert={!open}
        className={cn(
          'grid transition-[grid-template-rows,opacity,visibility] duration-300 ease-out motion-reduce:transition-none',
          open ? 'visible grid-rows-[1fr] opacity-100' : 'invisible grid-rows-[0fr] opacity-0',
        )}
      >
        <div className="min-h-0 overflow-hidden">
          <fieldset disabled={readOnly} className={cn('flex flex-col gap-3', compact ? 'px-4 pb-4' : 'px-5 pb-5')}>
            {children}
          </fieldset>
        </div>
      </div>
    </section>
  );
}

function SessionDot({ paused }: { paused: boolean }) {
  return (
    <span className="relative grid size-3 shrink-0 place-items-center">
      {!paused && <span data-pulse className="absolute inset-0 animate-timer-pulse rounded-full bg-session-active" />}
      <span className={cn('size-3 rounded-full', paused ? 'bg-session-downtime' : 'bg-session-active')} />
    </span>
  );
}
