import {
  formatDuration,
  formatFraction,
  plannedTextShift,
  formatVolume,
  itemSpanFrac,
  markerShiftPercent,
  nappyKind,
  partSpan,
  readoutEdge,
  showsItemLabel,
  summariseSleep,
  timelineItemLabel,
  timelineItemTip,
  type DayLayout,
  type FeedDueMarker,
  type NightMarker,
  type PlannedBlock,
  type PredictedItem,
  type TimelineItem,
  type TimelineLane,
  type TimelineTip,
  type Units,
  TIMELINE_LANES,
  visibleLanes,
} from '@babble/domain';
import { Droplets, GlassWater, Heart, Moon, type LucideIcon } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { ChartTip } from '#/components/ui/chart-tip';
import { PooSwatch } from '#/components/ui/poo-swatch';
import { cn } from '#/lib/cn';
import { TimelineItemLink } from './timeline-item-link';

const TIP_ROOM_PX = 72;

const LANE_STYLE: Record<TimelineLane, { icon: LucideIcon; tone: string }> = {
  sleep: { icon: Moon, tone: 'text-sleep' },
  feeds: { icon: Heart, tone: 'text-feed-left' },
  nappies: { icon: Droplets, tone: 'text-nappy' },
  pumps: { icon: GlassWater, tone: 'text-pump' },
};

interface TipAnchor {
  content: () => TimelineTip;
  left: number;
  right: number;
  top: number;
  bottom: number;
  width: number;
}

function tipPlacement(anchor: TipAnchor) {
  const centre = (anchor.left + anchor.right) / 2;
  const edge = readoutEdge(centre / anchor.width);
  const above = anchor.top >= TIP_ROOM_PX;
  return {
    className: cn(
      above ? '-translate-y-full -mt-1.5' : 'mt-1.5',
      edge === 'center' && '-translate-x-1/2',
      edge === 'right' && '-translate-x-full',
    ),
    style: {
      left: edge === 'left' ? anchor.left : edge === 'right' ? anchor.right : centre,
      top: above ? anchor.top : anchor.bottom,
    },
  };
}

const NOW_DOT_OFFSET = '-left-1 -top-[5px]';
const MARKER_COLUMN_SHIFT_REM = 3.75;

function markerPosition(item: TimelineItem) {
  const shift = `min(${item.column * MARKER_COLUMN_SHIFT_REM}rem, ${markerShiftPercent(item.column)}%)`;
  return { top: formatFraction(item.startFrac), left: shift, maxWidth: `calc(100% - ${shift})` };
}

function PartBar({
  item,
  part,
  className,
}: {
  item: TimelineItem;
  part: TimelineItem['parts'][number];
  className: string;
}) {
  const { top, height } = partSpan(item, part);
  return (
    <span
      className={cn('absolute inset-x-0', className)}
      style={{ top: formatFraction(top), height: formatFraction(height) }}
    />
  );
}

export function DayTimeline({
  layout,
  ticks,
  timeZone,
  units,
  now,
  nowFrac,
  predicted = null,
  planned = [],
  compact = false,
  feedDue = null,
  lanes: shown = TIMELINE_LANES,
  night = [],
}: {
  layout: DayLayout;
  ticks: { frac: number; label: string; minor?: boolean }[];
  timeZone: string;
  units: Units;
  now: Date;
  nowFrac: number | null;
  predicted?: { sleep: PredictedItem[]; feeds: PredictedItem[] } | null;
  planned?: PlannedBlock[];
  compact?: boolean;
  feedDue?: FeedDueMarker | null;
  lanes?: readonly TimelineLane[];
  night?: NightMarker[];
}) {
  const lanes = visibleLanes(layout, shown).map((lane) => ({ ...lane, ...LANE_STYLE[lane.key] }));
  const lead = planned.length > 0 && lanes.length > 1 && lanes[0]?.key === 'sleep';
  const columns = {
    gridTemplateColumns: lead
      ? `2.25rem minmax(0, 1.6fr) repeat(${lanes.length - 1}, minmax(0, 1fr))`
      : `2.25rem repeat(${lanes.length}, minmax(0, 1fr))`,
  };
  const grid = useRef<HTMLDivElement>(null);
  const [tip, setTip] = useState<TipAnchor | null>(null);
  useEffect(() => {
    if (!tip) return;
    const close = () => setTip(null);
    document.addEventListener('pointerdown', close);
    document.addEventListener('scroll', close, true);
    return () => {
      document.removeEventListener('pointerdown', close);
      document.removeEventListener('scroll', close, true);
    };
  }, [tip]);
  const showTip = (content: () => TimelineTip) => (target: HTMLElement | null) => {
    const box = grid.current?.getBoundingClientRect();
    if (!target || !box) return setTip(null);
    const rect = target.getBoundingClientRect();
    setTip({
      content,
      left: rect.left - box.left,
      right: rect.right - box.left,
      top: rect.top - box.top,
      bottom: rect.bottom - box.top,
      width: box.width,
    });
  };
  const tipContent = tip?.content() ?? null;

  return (
    <div className="flex flex-col gap-2">
      <div className="grid gap-2 text-meta font-semibold text-ink-2" style={columns}>
        <span />
        {lanes.map((lane) => (
          <span key={lane.key} className="flex items-center gap-1.5">
            <lane.icon className={cn('size-3.5', lane.tone)} strokeWidth={2.75} />
            <span className={cn(compact && 'sr-only')}>{lane.label}</span>
          </span>
        ))}
      </div>
      <div ref={grid} className="relative grid h-[36rem] gap-2 md:h-[46rem]" style={columns} data-testid="day-timeline">
        <div className="relative">
          {ticks.map(
            (tick, index) =>
              !tick.minor && (
                <span
                  key={index}
                  className="tabular absolute left-0 -translate-y-1/2 text-caption text-ink-3"
                  style={{ top: formatFraction(tick.frac) }}
                >
                  {tick.label}
                </span>
              ),
          )}
        </div>
        <div className="pointer-events-none absolute inset-y-0 left-[2.75rem] right-0">
          {ticks.map((tick, index) => (
            <div
              key={index}
              data-testid={tick.minor ? 'hour-line' : undefined}
              className={cn('absolute inset-x-0 border-t border-line', tick.minor && 'opacity-40')}
              style={{ top: formatFraction(tick.frac) }}
            />
          ))}
          {night.map((marker) => (
            <div
              key={marker.frac}
              role="img"
              aria-label={marker.label}
              title={marker.label}
              data-testid="night-marker"
              className="absolute inset-x-0 border-t border-dotted border-sleep"
              style={{ top: formatFraction(marker.frac) }}
            >
              <span className="absolute right-0 top-0.5 flex items-center gap-1 rounded-chip bg-sleep-soft px-1.5 text-caption font-semibold text-on-sleep">
                <Moon aria-hidden className="size-3" strokeWidth={2.75} />
                <span className={cn('tabular', compact && 'sr-only')}>{marker.label}</span>
              </span>
            </div>
          ))}
          {feedDue && (
            <div
              role="img"
              aria-label={feedDue.label}
              data-testid="feed-due-line"
              className={cn(
                'absolute inset-x-0 z-10 border-t-2 border-dashed',
                feedDue.overdue ? 'border-danger' : 'border-feed-left',
              )}
              style={{ top: formatFraction(feedDue.frac) }}
            >
              <span
                className={cn(
                  'tabular absolute right-0 -translate-y-full whitespace-nowrap rounded-chip px-1.5 text-caption font-semibold',
                  feedDue.overdue ? 'bg-danger-soft text-on-danger' : 'bg-feed-left-soft text-on-feed-left',
                )}
              >
                {feedDue.label}
              </span>
            </div>
          )}
          {nowFrac !== null && (
            <div className="absolute inset-x-0 z-10 border-t-2 border-primary" style={{ top: formatFraction(nowFrac) }}>
              <span className={cn('absolute size-2 rounded-full bg-primary', NOW_DOT_OFFSET)} />
            </div>
          )}
        </div>
        {lanes.map((lane) => (
          <div key={lane.key} className="relative overflow-x-clip">
            {(lane.key === 'sleep' ? predicted?.sleep : lane.key === 'feeds' ? predicted?.feeds : null)?.map((item) => (
              <Predicted key={item.startFrac} item={item} onTip={showTip(() => item.tip)} />
            ))}
            {lane.key === 'sleep' &&
              planned.map((block) => <Planned key={block.startFrac} block={block} nowFrac={nowFrac} />)}
            {layout[lane.key].map((item) => (
              <Item
                key={item.event.id}
                item={item}
                label={timelineItemLabel(item, timeZone, units)}
                units={units}
                now={now}
                onTip={showTip(() => timelineItemTip(item.event, now, timeZone, units))}
              />
            ))}
          </div>
        ))}
        {tip && tipContent && (
          <ChartTip className={cn('z-20', tipPlacement(tip).className)} style={tipPlacement(tip).style}>
            <span className="block font-bold">{tipContent.title}</span>
            {tipContent.lines.map((line) => (
              <span key={line} className="tabular block font-medium">
                {line}
              </span>
            ))}
          </ChartTip>
        )}
      </div>
    </div>
  );
}

function Predicted({ item, onTip }: { item: PredictedItem; onTip: (target: HTMLElement | null) => void }) {
  return (
    <button
      type="button"
      aria-label={item.label}
      data-testid="predicted-block"
      className={cn(
        'absolute inset-x-0 min-h-1 rounded-md border-2 border-dashed outline-none focus-visible:ring-2 focus-visible:ring-primary',
        item.kind === 'sleep' ? 'border-sleep bg-sleep-soft' : 'border-feed-left bg-feed-left-soft',
      )}
      style={{ top: formatFraction(item.startFrac), height: formatFraction(itemSpanFrac(item)), opacity: item.opacity }}
      onMouseEnter={(mouse) => onTip(mouse.currentTarget)}
      onMouseLeave={() => onTip(null)}
      onFocus={(focus) => onTip(focus.currentTarget)}
      onBlur={() => onTip(null)}
      onClick={(click) => onTip(click.currentTarget)}
    />
  );
}

function Planned({ block, nowFrac }: { block: PlannedBlock; nowFrac: number | null }) {
  const bed = block.kind === 'bed';
  const shift = plannedTextShift(block, nowFrac);
  const text = (
    <span
      className={cn('relative whitespace-nowrap', shift !== null && 'mt-1')}
      style={shift === null ? undefined : { top: formatFraction(shift) }}
    >
      {block.text}
    </span>
  );
  return (
    <div
      role="img"
      aria-label={block.label}
      data-testid="planned-block"
      className={cn(
        'tabular absolute inset-x-0 flex min-h-1 items-start gap-1.5 text-[11px] leading-[13px] font-bold',
        block.late ? 'text-on-caution' : 'text-on-sleep',
      )}
      style={{ top: formatFraction(block.startFrac), height: formatFraction(block.endFrac - block.startFrac) }}
    >
      <span
        className={cn(
          'flex h-full shrink-0 items-start overflow-hidden rounded-md border-[1.5px] border-dashed px-1.5 py-0.5',
          bed ? 'w-full' : 'w-1/3',
          block.late ? 'border-caution bg-caution-soft' : 'border-sleep/70 bg-sleep-soft',
        )}
      >
        {bed && text}
      </span>
      {!bed && text}
    </div>
  );
}

function Item({
  item,
  label,
  units,
  now,
  onTip,
}: {
  item: TimelineItem;
  label: string;
  units: Units;
  now: Date;
  onTip: (target: HTMLElement | null) => void;
}) {
  const { event } = item;
  const span = { top: formatFraction(item.startFrac), height: formatFraction(item.endFrac - item.startFrac) };
  const roundEnds = cn(
    item.continuesBefore ? 'rounded-t-none' : 'rounded-t-md',
    item.continuesAfter ? 'rounded-b-none' : 'rounded-b-md',
  );

  if (event.type === 'sleep') {
    return (
      <TimelineItemLink
        event={event}
        running={item.running}
        label={label}
        onTip={onTip}
        style={span}
        className={cn(
          'absolute inset-x-0 min-h-1 overflow-hidden px-1.5 py-0.5 text-caption font-bold text-ink-on-solid hover:brightness-110',
          item.parts.length > 0 ? 'border border-dashed border-sleep' : 'bg-sleep',
          roundEnds,
          item.running && 'animate-pulse',
        )}
      >
        {item.parts.map((part, index) => (
          <PartBar key={index} item={item} part={part} className="min-h-[2px] bg-sleep" />
        ))}
        {showsItemLabel(item) && (
          <span className="relative">{formatDuration(summariseSleep(event, now).asleepMs, { seconds: false })}</span>
        )}
      </TimelineItemLink>
    );
  }

  if (event.type === 'breast_feed' || event.type === 'pump') {
    return (
      <TimelineItemLink
        event={event}
        running={item.running}
        label={label}
        onTip={onTip}
        style={span}
        className={cn(
          'absolute inset-x-0 min-h-1 overflow-hidden hover:brightness-110',
          event.type === 'pump' ? 'bg-pump/40' : 'border border-dashed border-session-downtime',
          roundEnds,
          item.running && 'animate-pulse',
        )}
      >
        {item.parts.map((part, index) => (
          <PartBar
            key={index}
            item={item}
            part={part}
            className={cn(
              'min-h-[3px]',
              event.type === 'pump' ? 'bg-pump' : part.side === 'left' ? 'bg-feed-left' : 'bg-feed-right',
            )}
          />
        ))}
      </TimelineItemLink>
    );
  }

  const marker =
    'absolute flex h-5 -translate-y-1/2 items-center gap-1 truncate rounded-chip border px-1.5 text-caption font-bold hover:brightness-95';
  if (event.type === 'bottle') {
    return (
      <TimelineItemLink
        event={event}
        running={false}
        label={label}
        onTip={onTip}
        style={markerPosition(item)}
        className={cn(marker, 'z-[1] border-bottle/50 bg-bottle-soft text-on-bottle')}
      >
        {event.details.amountMl ? formatVolume(event.details.amountMl, units) : 'Bottle'}
      </TimelineItemLink>
    );
  }
  if (event.type === 'solids') {
    return (
      <TimelineItemLink
        event={event}
        running={false}
        label={label}
        onTip={onTip}
        style={markerPosition(item)}
        className={cn(marker, 'z-[1] max-w-full border-solids/50 bg-solids-soft text-on-solids')}
      >
        {event.details.foods[0] ?? 'Solids'}
        {event.details.foods.length > 1 && ` +${event.details.foods.length - 1}`}
      </TimelineItemLink>
    );
  }
  if (event.type === 'nappy') {
    return (
      <TimelineItemLink
        event={event}
        running={false}
        label={label}
        onTip={onTip}
        style={markerPosition(item)}
        className={cn(marker, 'border-nappy/50 bg-nappy-soft text-on-nappy')}
      >
        {event.details.dirty && event.details.pooColours.length > 0 && (
          <PooSwatch colours={event.details.pooColours} className="size-2 shrink-0" />
        )}
        {nappyKind(event.details)}
      </TimelineItemLink>
    );
  }
  return null;
}
