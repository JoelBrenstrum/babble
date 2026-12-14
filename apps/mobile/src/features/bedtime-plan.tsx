import type { BedtimePlanRow, BedtimePlanView, BedtimeRowKind } from '@babble/domain';
import { router } from 'expo-router';
import {
  BedDouble,
  ChartNoAxesColumn,
  ChevronRight,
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
            <View className="h-6 justify-center rounded-full bg-raised px-2">
              <Text className={`font-bold text-caption ${accent ?? 'text-ink'}`}>{row.tag}</Text>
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

function BedtimePlanSheet({
  view,
  plus,
  visible,
  onClose,
}: {
  view: BedtimePlanView;
  plus: boolean;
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
        accessibilityLabel={`Bedtime tonight ${view.bedtime}, change in Settings`}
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
          <Text className="font-sans text-meta text-ink-2">Bedtime tonight</Text>
          <Text className="font-bold text-heading text-ink">{view.bedtime}</Text>
        </View>
        <View className="h-9 flex-row items-center gap-1.5 rounded-[10px] bg-raised px-3">
          <Pencil size={14} color={ink} strokeWidth={2.5} />
          <Text className="font-semibold text-label text-ink">Change</Text>
        </View>
      </Pressable>
      <DetailSheetLabel>Aim for these times</DetailSheetLabel>
      <View className="gap-0.5">
        {view.rows.map((row) => (
          <PlanRow key={`${row.kind} ${row.time}`} row={row} />
        ))}
      </View>
      <View className={`flex-row items-start gap-2 rounded-tile px-3 py-2.5 ${view.typical ? 'bg-surface' : ''}`}>
        <BasisIcon size={15} color={muted} strokeWidth={2.5} style={{ marginTop: 2 }} />
        <Text className="flex-1 font-sans text-meta text-ink-2">{view.basis}</Text>
      </View>
    </DetailSheet>
  );
}

function PlanButton({
  view,
  plus,
  label,
  late,
  className,
  children,
}: {
  view: BedtimePlanView;
  plus: boolean;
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
      <BedtimePlanSheet view={view} plus={plus} visible={open} onClose={() => setOpen(false)} />
    </>
  );
}

export function BedtimePlanSummary({ view, plus = false }: { view: BedtimePlanView; plus?: boolean }) {
  const { summary } = view;
  const Icon = summary.late ? Hourglass : KIND_ICONS[summary.kind];
  const iconColor = useTokenColor(summary.late ? '--on-caution' : '--sleep');
  const ink = summary.late ? 'text-on-caution' : 'text-on-sleep';
  return (
    <PlanButton
      view={view}
      plus={plus}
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

export function BedtimePlanLine({ view, plus = false }: { view: BedtimePlanView; plus?: boolean }) {
  const { timeline } = view;
  const ink = timeline.late ? 'text-on-caution' : 'text-on-sleep';
  return (
    <PlanButton
      view={view}
      plus={plus}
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
