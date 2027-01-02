import type { BedtimePlanHiding } from '@babble/api/react';
import type { BedtimePlanRow, BedtimePlanView, BedtimeRowKind } from '@babble/domain';
import { router } from 'expo-router';
import {
  BedDouble,
  ChartNoAxesColumn,
  ChevronRight,
  EyeOff,
  Hourglass,
  Info,
  Moon,
  Pencil,
  Sun,
  type LucideIcon,
} from 'lucide-react-native';
import { useState, type ReactNode } from 'react';
import { Pressable, Text, View } from 'react-native';
import { DetailSheet, DetailSheetLabel } from '@/components/detail-sheet';
import { Segmented } from '@/components/segmented';
import { StatusMessage } from '@/components/status-message';
import { PlusBadge } from '@/components/plus';
import { useTokenColor } from '@/lib/theme';

const KIND_ICONS: Record<BedtimeRowKind, LucideIcon> = { nap: Moon, up: Sun, bed: BedDouble, napping: Moon };

function PlanRow({ row }: { row: BedtimePlanRow }) {
  const next = row.status === 'next';
  const late = row.status === 'late';
  const running = row.status === 'running';
  const Icon = late ? Hourglass : KIND_ICONS[row.kind];
  const iconColor = useTokenColor(late ? '--on-caution' : next || row.kind === 'bed' ? '--sleep' : '--ink-2');
  const accent = late ? 'text-on-caution' : next || running ? 'text-on-sleep' : null;
  const weight = next || late ? 'font-bold' : running || row.kind === 'bed' ? 'font-semibold' : 'font-medium';
  return (
    <View
      className={`flex-row items-center gap-3 rounded-tile py-1.5 pl-2 pr-3 ${next ? 'bg-sleep-soft' : ''} ${late ? 'bg-caution-soft' : ''} ${next || late ? 'min-h-[60px]' : 'min-h-12'}`}
    >
      <View
        className={`size-8 items-center justify-center rounded-[10px] ${next || late ? 'bg-raised' : running ? 'bg-sleep-soft' : 'bg-surface'}`}
      >
        {running ? (
          <View className="size-2.5 rounded-full bg-sleep" />
        ) : (
          <Icon size={16} color={iconColor} strokeWidth={2.5} />
        )}
      </View>
      <View className="flex-1">
        <View className="flex-row items-center gap-2">
          <Text className={`flex-1 text-body ${weight} ${accent ?? 'text-ink'}`}>{row.title}</Text>
          {row.tag && (
            <View className={`h-6 justify-center rounded-full px-2 ${accent ? 'bg-raised' : 'bg-surface'}`}>
              <Text className={`font-bold text-caption ${accent ?? 'text-ink-2'}`}>{row.tag}</Text>
            </View>
          )}
          <Text
            className={`text-right text-body ${next || late || row.kind === 'bed' ? 'font-bold' : running ? 'font-semibold' : 'font-medium'} ${accent ?? (row.kind === 'bed' ? 'text-ink' : 'text-ink-2')}`}
          >
            {row.time}
          </Text>
        </View>
        {row.hint && (
          <Text className={`font-sans text-meta ${late ? 'text-on-caution' : 'text-ink-2'}`}>{row.hint}</Text>
        )}
      </View>
    </View>
  );
}

function PlanRows({ rows }: { rows: readonly BedtimePlanRow[] }) {
  return (
    <View className="gap-0.5">
      {rows.map((row) => (
        <PlanRow key={`${row.kind} ${row.time}`} row={row} />
      ))}
    </View>
  );
}

function PastRows({ past }: { past: NonNullable<BedtimePlanView['past']> }) {
  return (
    <>
      <DetailSheetLabel>{past.title}</DetailSheetLabel>
      <PlanRows rows={past.rows} />
      {past.note && <Text className="px-3 font-sans text-meta text-ink-2">{past.note}</Text>}
    </>
  );
}

function PlanBody({ view }: { view: BedtimePlanView }) {
  const [showUnchanged, setShowUnchanged] = useState(false);
  const unchanged = showUnchanged ? view.unchanged : null;
  const shown = unchanged ?? view;
  return (
    <>
      {view.unchanged && (
        <Segmented<'aim' | 'unchanged'>
          value={unchanged ? 'unchanged' : 'aim'}
          onChange={(choice) => setShowUnchanged(choice === 'unchanged')}
          options={[
            { value: 'aim', label: 'Aim for bedtime' },
            { value: 'unchanged', label: 'No changes' },
          ]}
        />
      )}
      <View className={`rounded-tile px-3 py-2.5 ${shown.outlook.offTarget ? 'bg-caution-soft' : 'bg-sleep-soft'}`}>
        <Text className={`font-semibold text-body ${shown.outlook.offTarget ? 'text-on-caution' : 'text-on-sleep'}`}>
          {shown.outlook.text}
        </Text>
      </View>
      {view.past && !view.night && <PastRows past={view.past} />}
      <DetailSheetLabel>{unchanged ? 'If nothing changes' : 'Aim for these times'}</DetailSheetLabel>
      <PlanRows rows={shown.rows} />
      {view.past && view.night && <PastRows past={view.past} />}
    </>
  );
}

function BedtimePlanSheet({
  view,
  plus,
  hiding,
  visible,
  onClose,
}: {
  view: BedtimePlanView;
  plus: boolean;
  hiding?: BedtimePlanHiding;
  visible: boolean;
  onClose: () => void;
}) {
  const ink = useTokenColor('--ink');
  const sleep = useTokenColor('--sleep');
  const muted = useTokenColor('--ink-2');
  const BasisIcon = view.typical ? Info : ChartNoAxesColumn;
  return (
    <DetailSheet visible={visible} title="Bedtime plan" badge={plus && <PlusBadge />} onClose={onClose}>
      <Pressable
        accessibilityRole="link"
        accessibilityLabel={`${view.bedtimeLabel} ${view.bedtime}, change in Settings`}
        onPress={() => {
          onClose();
          router.push('/settings');
        }}
        className="flex-row items-center gap-3 rounded-button bg-surface px-3 py-2.5 active:opacity-80"
      >
        <View className="size-10 items-center justify-center rounded-tile bg-sleep-soft">
          <BedDouble size={20} color={sleep} strokeWidth={2.5} />
        </View>
        <View className="flex-1">
          <Text className="font-sans text-meta text-ink-2">{view.bedtimeLabel}</Text>
          <Text className="font-bold text-heading text-ink">{view.bedtime}</Text>
          <Text className="font-sans text-meta text-ink-2">{view.bedtimeRange}</Text>
        </View>
        <View className="h-9 flex-row items-center gap-1.5 rounded-[10px] bg-raised px-3">
          <Pencil size={14} color={ink} strokeWidth={2.5} />
          <Text className="font-semibold text-label text-ink">Change</Text>
        </View>
      </Pressable>
      <PlanBody view={view} />
      <View className={`flex-row items-start gap-2 rounded-tile px-3 py-2.5 ${view.typical ? 'bg-surface' : ''}`}>
        <BasisIcon size={15} color={muted} strokeWidth={2.5} style={{ marginTop: 2 }} />
        <Text className="flex-1 font-sans text-meta text-ink-2">{view.basis}</Text>
      </View>
      {hiding?.hide && (
        <Pressable
          accessibilityRole="button"
          disabled={hiding.busy}
          onPress={() => void hiding.hide?.()}
          className={`h-tap flex-row items-center justify-center gap-2 rounded-button bg-surface active:opacity-80 ${hiding.busy ? 'opacity-60' : ''}`}
        >
          <EyeOff size={16} color={ink} strokeWidth={2.5} />
          <Text className="font-semibold text-label text-ink">
            {view.night ? 'Hide until morning' : 'Hide until tomorrow'}
          </Text>
        </Pressable>
      )}
      {hiding?.error && <StatusMessage tone="danger">{hiding.error}</StatusMessage>}
    </DetailSheet>
  );
}

function PlanButton({
  view,
  plus,
  hiding,
  label,
  late,
  className,
  children,
}: {
  view: BedtimePlanView;
  plus: boolean;
  hiding?: BedtimePlanHiding;
  label: string;
  late: boolean;
  className: string;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const chevron = useTokenColor(late ? '--on-caution' : '--on-sleep');
  return (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${label}. Open the full plan`}
        onPress={() => setOpen(true)}
        className={`flex-row items-center active:opacity-80 ${late ? 'bg-caution-soft' : 'bg-sleep-soft'} ${className}`}
      >
        {children}
        <ChevronRight size={18} color={chevron} strokeWidth={2.5} />
      </Pressable>
      <BedtimePlanSheet view={view} plus={plus} hiding={hiding} visible={open} onClose={() => setOpen(false)} />
    </>
  );
}

export function BedtimePlanSummary({
  view,
  plus = false,
  hiding,
}: {
  view: BedtimePlanView;
  plus?: boolean;
  hiding?: BedtimePlanHiding;
}) {
  const { summary } = view;
  const Icon = summary.late ? Hourglass : KIND_ICONS[summary.kind];
  const iconColor = useTokenColor(summary.late ? '--on-caution' : '--sleep');
  const ink = summary.late ? 'text-on-caution' : 'text-on-sleep';
  return (
    <PlanButton
      view={view}
      plus={plus}
      hiding={hiding}
      label={`Bedtime plan: ${summary.title}`}
      late={summary.late}
      className="gap-2.5 rounded-tile py-2 pl-3 pr-1"
    >
      <Icon size={18} color={iconColor} strokeWidth={2.5} />
      <View className="flex-1">
        <View className="flex-row items-center gap-1.5">
          <Text className={`font-bold text-caption uppercase tracking-wider opacity-85 ${ink}`}>Bedtime plan</Text>
          {plus && <PlusBadge />}
        </View>
        <Text className={`font-bold text-body ${ink}`}>{summary.title}</Text>
        <Text numberOfLines={1} className={`font-sans text-meta opacity-90 ${ink}`}>
          {summary.sub}
        </Text>
      </View>
    </PlanButton>
  );
}

export function BedtimePlanLine({
  view,
  plus = false,
  hiding,
}: {
  view: BedtimePlanView;
  plus?: boolean;
  hiding?: BedtimePlanHiding;
}) {
  const { timeline } = view;
  const ink = timeline.late ? 'text-on-caution' : 'text-on-sleep';
  return (
    <PlanButton
      view={view}
      plus={plus}
      hiding={hiding}
      label={`Bedtime plan: ${timeline.title} ${timeline.sub}`}
      late={timeline.late}
      className="gap-2.5 rounded-button py-2.5 pl-3.5 pr-2.5"
    >
      <View
        className={`size-3.5 rounded-[4px] border-[1.5px] border-dashed bg-raised ${timeline.late ? 'border-caution' : 'border-sleep'}`}
      />
      <Text className={`flex-1 font-sans text-meta ${ink}`}>
        <Text className="font-bold">{timeline.title}</Text> {timeline.sub}
      </Text>
      {plus && <PlusBadge />}
    </PlanButton>
  );
}

export function BedtimePlanHidden({ hiding }: { hiding: BedtimePlanHiding }) {
  const muted = useTokenColor('--ink-2');
  if (!hiding.hiddenUntil) return null;
  return (
    <View className="gap-2">
      <View className="flex-row items-center gap-2.5 rounded-tile bg-surface py-1 pl-3 pr-1">
        <EyeOff size={16} color={muted} strokeWidth={2.5} />
        <Text className="flex-1 py-2 font-sans text-meta text-ink-2">
          Bedtime plan hidden until {hiding.hiddenUntil}
        </Text>
        {hiding.show && (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Show the bedtime plan"
            disabled={hiding.busy}
            hitSlop={4}
            onPress={() => void hiding.show?.()}
            className={`h-9 justify-center rounded-[10px] bg-raised px-3 active:opacity-80 ${hiding.busy ? 'opacity-60' : ''}`}
          >
            <Text className="font-semibold text-label text-ink">Show</Text>
          </Pressable>
        )}
      </View>
      {hiding.error && <StatusMessage tone="danger">{hiding.error}</StatusMessage>}
    </View>
  );
}

export function WindDownBanner({ text }: { text: string }) {
  const color = useTokenColor('--on-sleep');
  return (
    <View accessibilityRole="text" className="flex-row items-center gap-3 rounded-card bg-sleep-soft px-4 py-3">
      <BedDouble size={20} color={color} strokeWidth={2.75} />
      <Text className="flex-1 font-semibold text-body text-on-sleep">{text}</Text>
    </View>
  );
}
