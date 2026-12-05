import { weekdayLabel, TIMELINE_LANES, type DayLayout, type NightMarker, type TimelineLane } from '@babble/domain';
import { Pressable, Text, View } from 'react-native';
import { pct } from './percent';

export function WeekTimeline({
  days,
  ticks,
  todayKey,
  onOpenDay,
  lanes = TIMELINE_LANES,
  night = [],
}: {
  days: { dayKey: string; layout: DayLayout | null }[];
  ticks: { frac: number; label: string; minor?: boolean }[];
  todayKey: string;
  onOpenDay: (dayKey: string) => void;
  lanes?: readonly TimelineLane[];
  night?: NightMarker[];
}) {
  return (
    <View className="gap-2">
      <View className="flex-row flex-wrap gap-x-4 gap-y-1 pl-8">
        {lanes.includes('sleep') && <Legend swatch="h-2.5 w-2.5 rounded-sm bg-sleep" label="Sleep" />}
        {lanes.includes('alert') && <Legend swatch="h-2.5 w-1 rounded-sm bg-alert" label="Alert" />}
        {lanes.includes('feeds') && (
          <>
            <Legend swatch="h-1 w-2.5 rounded-full bg-feed-left" label="Left" />
            <Legend swatch="h-1 w-2.5 rounded-full bg-feed-right" label="Right" />
            <Legend swatch="h-1 w-2.5 rounded-full bg-bottle" label="Bottle" />
          </>
        )}
        {lanes.includes('nappies') && <Legend swatch="h-2 w-2 rounded-full bg-nappy" label="Nappy" />}
        {night.slice(0, 1).map((marker) => (
          <Legend key={marker.label} swatch="w-3 border-t border-dashed border-sleep" label={marker.label} />
        ))}
      </View>
      <View className="h-[420px] flex-row gap-1.5">
        <View className="w-6">
          {ticks.map(
            (tick, index) =>
              !tick.minor && (
                <Text
                  key={index}
                  className="absolute left-0 font-sans text-caption text-ink-3"
                  style={{ top: pct(tick.frac), transform: [{ translateY: -7 }] }}
                >
                  {tick.label}
                </Text>
              ),
          )}
        </View>
        {days.map(({ dayKey, layout }) => {
          const { weekday, day } = weekdayLabel(dayKey);
          return (
            <Pressable
              key={dayKey}
              accessibilityRole="button"
              accessibilityLabel={`Open ${weekday} ${day}`}
              disabled={!layout}
              onPress={() => onOpenDay(dayKey)}
              className={`flex-1 overflow-hidden rounded-tile bg-surface ${dayKey === todayKey ? 'border-2 border-primary' : ''} ${layout ? '' : 'opacity-50'}`}
            >
              {ticks.slice(1, -1).map((tick, index) => (
                <View
                  key={`tick-${index}`}
                  testID="hour-line"
                  className={`absolute inset-x-0 border-t border-dotted border-line-strong ${tick.minor ? 'opacity-40' : ''}`}
                  style={{ top: pct(tick.frac) }}
                />
              ))}
              {night.map((marker) => (
                <View
                  key={`night-${marker.frac}`}
                  testID="night-marker"
                  className="absolute inset-x-0 border-t border-dashed border-sleep"
                  style={{ top: pct(marker.frac) }}
                />
              ))}
              {layout?.sleep.map((item) => (
                <View
                  key={item.event.id}
                  className="absolute inset-x-[3px] rounded-sm bg-sleep"
                  style={{ top: pct(item.startFrac), height: pct(item.endFrac - item.startFrac), minHeight: 2 }}
                />
              ))}
              {layout?.alert.map((item) => (
                <View
                  key={item.event.id}
                  className="absolute left-0 w-[3px] rounded-sm bg-alert"
                  style={{ top: pct(item.startFrac), height: pct(item.endFrac - item.startFrac), minHeight: 2 }}
                />
              ))}
              {layout?.feeds.map((item) =>
                item.parts.length > 0 ? (
                  item.parts.map((part, index) => (
                    <View
                      key={`${item.event.id}-${index}`}
                      className={`absolute inset-x-[30%] rounded-full ${part.side === 'left' ? 'bg-feed-left' : 'bg-feed-right'}`}
                      style={{ top: pct(part.startFrac), height: pct(part.endFrac - part.startFrac), minHeight: 3 }}
                    />
                  ))
                ) : (
                  <View
                    key={item.event.id}
                    className={`absolute inset-x-[30%] h-[3px] rounded-full ${item.event.type === 'bottle' ? 'bg-bottle' : item.event.type === 'solids' ? 'bg-solids' : 'bg-feed-right'}`}
                    style={{ top: pct(item.startFrac) }}
                  />
                ),
              )}
              {layout?.nappies.map((item) => (
                <View
                  key={item.event.id}
                  className="absolute right-[3px] h-1.5 w-1.5 rounded-full bg-nappy"
                  style={{ top: pct(item.startFrac) }}
                />
              ))}
            </Pressable>
          );
        })}
      </View>
      <View className="flex-row gap-1.5 pl-[30px]">
        {days.map(({ dayKey }) => {
          const { weekday, day } = weekdayLabel(dayKey);
          return (
            <View key={dayKey} className="flex-1 items-center">
              <Text className={`font-bold text-label ${dayKey === todayKey ? 'text-primary' : 'text-ink'}`}>
                {weekday}
              </Text>
              <Text className="font-sans text-caption text-ink-3">{day}</Text>
            </View>
          );
        })}
      </View>
    </View>
  );
}

function Legend({ swatch, label }: { swatch: string; label: string }) {
  return (
    <View className="flex-row items-center gap-1.5">
      <View className={swatch} />
      <Text className="font-semibold text-meta text-ink-2">{label}</Text>
    </View>
  );
}
