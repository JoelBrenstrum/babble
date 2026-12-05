import {
  formatFraction,
  weekdayLabel,
  TIMELINE_LANES,
  type DayLayout,
  type NightMarker,
  type TimelineLane,
} from '@babble/domain';
import { Link } from '@tanstack/react-router';
import { cn } from '#/lib/cn';
import { blockTouchMenu, NO_CALLOUT } from '#/lib/touch-menu';
import { daySummaryText } from './day-summary-text';

export function WeekTimeline({
  days,
  ticks,
  todayKey,
  lanes = TIMELINE_LANES,
  show,
  night = [],
}: {
  days: { dayKey: string; layout: DayLayout | null }[];
  ticks: { frac: number; label: string; minor?: boolean }[];
  todayKey: string;
  lanes?: readonly TimelineLane[];
  show?: string;
  night?: NightMarker[];
}) {
  const columns = { gridTemplateColumns: '2rem repeat(7, minmax(0, 1fr))' };
  const hasAlert = days.some(({ layout }) => (layout?.alert.length ?? 0) > 0);
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap gap-x-4 gap-y-1 pl-8 text-meta font-semibold text-ink-2">
        {lanes.includes('sleep') && (
          <span className="flex items-center gap-1.5">
            <span className="size-2.5 rounded-sm bg-sleep" />
            Sleep
          </span>
        )}
        {hasAlert && lanes.includes('alert') && (
          <span className="flex items-center gap-1.5">
            <span className="h-2.5 w-1 rounded-full bg-alert" />
            Alert
          </span>
        )}
        {lanes.includes('feeds') && (
          <>
            <span className="flex items-center gap-1.5">
              <span className="h-1 w-2.5 rounded-full bg-feed-left" />
              Left
            </span>
            <span className="flex items-center gap-1.5">
              <span className="h-1 w-2.5 rounded-full bg-feed-right" />
              Right
            </span>
            <span className="flex items-center gap-1.5">
              <span className="h-1 w-2.5 rounded-full bg-bottle" />
              Bottle
            </span>
          </>
        )}
        {lanes.includes('nappies') && (
          <span className="flex items-center gap-1.5">
            <span className="size-2 rounded-full bg-nappy" />
            Nappy
          </span>
        )}
        {night.slice(0, 1).map((marker) => (
          <span key={marker.label} className="flex items-center gap-1.5">
            <span className="w-3 border-t border-dashed border-sleep" />
            {marker.label}
          </span>
        ))}
      </div>
      <div className="grid h-[28rem] gap-1.5 md:h-[34rem]" style={columns}>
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
        {days.map(({ dayKey, layout }) => {
          const { weekday, day } = weekdayLabel(dayKey);
          return (
            <Link
              key={dayKey}
              to="/timeline"
              search={{ view: 'day', date: dayKey, show }}
              aria-label={`Open ${weekday} ${day}`}
              aria-describedby={`week-summary-${dayKey}`}
              onContextMenu={blockTouchMenu}
              className={cn(
                'relative overflow-hidden rounded-tile bg-surface hover:ring-2 hover:ring-line-strong',
                NO_CALLOUT,
                dayKey === todayKey && 'ring-2 ring-primary hover:ring-primary',
                !layout && 'opacity-50',
              )}
            >
              <span id={`week-summary-${dayKey}`} className="sr-only">
                {daySummaryText(layout)}
              </span>
              {ticks.slice(1, -1).map((tick, index) => (
                <span
                  key={`tick-${index}`}
                  data-testid="hour-line"
                  className={cn(
                    'absolute inset-x-0 border-t border-dotted border-line-strong',
                    tick.minor && 'opacity-40',
                  )}
                  style={{ top: formatFraction(tick.frac) }}
                />
              ))}
              {night.map((marker) => (
                <span
                  key={`night-${marker.frac}`}
                  data-testid="night-marker"
                  className="absolute inset-x-0 border-t border-dashed border-sleep"
                  style={{ top: formatFraction(marker.frac) }}
                />
              ))}
              {layout?.sleep.map((item) => (
                <span
                  key={item.event.id}
                  className="absolute inset-x-[3px] min-h-[2px] rounded-sm bg-sleep"
                  style={{ top: formatFraction(item.startFrac), height: formatFraction(item.endFrac - item.startFrac) }}
                />
              ))}
              {layout?.alert.map((item) => (
                <span
                  key={item.event.id}
                  className="absolute left-[3px] min-h-[2px] w-1 rounded-full bg-alert"
                  style={{ top: formatFraction(item.startFrac), height: formatFraction(item.endFrac - item.startFrac) }}
                />
              ))}
              {layout?.feeds.map((item) =>
                item.parts.length > 0 ? (
                  item.parts.map((part, index) => (
                    <span
                      key={`${item.event.id}-${index}`}
                      className={cn(
                        'absolute inset-x-[30%] min-h-[3px] rounded-full',
                        part.side === 'left' ? 'bg-feed-left' : 'bg-feed-right',
                      )}
                      style={{
                        top: formatFraction(part.startFrac),
                        height: formatFraction(part.endFrac - part.startFrac),
                      }}
                    />
                  ))
                ) : (
                  <span
                    key={item.event.id}
                    className={cn(
                      'absolute inset-x-[30%] h-[3px] rounded-full',
                      item.event.type === 'bottle'
                        ? 'bg-bottle'
                        : item.event.type === 'solids'
                          ? 'bg-solids'
                          : 'bg-feed-right',
                    )}
                    style={{ top: formatFraction(item.startFrac) }}
                  />
                ),
              )}
              {layout?.nappies.map((item) => (
                <span
                  key={item.event.id}
                  className="absolute right-[3px] size-1.5 -translate-y-1/2 rounded-full bg-nappy"
                  style={{ top: formatFraction(item.startFrac) }}
                />
              ))}
            </Link>
          );
        })}
      </div>
      <div className="grid gap-1.5" style={columns}>
        <span />
        {days.map(({ dayKey }) => {
          const { weekday, day } = weekdayLabel(dayKey);
          return (
            <span key={dayKey} className="flex flex-col items-center leading-tight">
              <span className={cn('text-label font-bold', dayKey === todayKey ? 'text-primary' : 'text-ink')}>
                {weekday}
              </span>
              <span className="tabular text-caption text-ink-3">{day}</span>
            </span>
          );
        })}
      </div>
    </div>
  );
}
