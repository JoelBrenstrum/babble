import type { BedtimePlanHiding } from '@babble/api/react';
import type { BedtimePlanRow, BedtimePlanView, BedtimeRowKind } from '@babble/domain';
import { Link } from '@tanstack/react-router';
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
} from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { DetailSheet, DetailSheetLabel } from '#/components/ui/detail-sheet';
import { Segmented } from '#/components/ui/segmented';
import { StatusMessage } from '#/components/ui/status';
import { PlusBadge } from '#/features/plus-dialog';
import { cn } from '#/lib/cn';

const KIND_ICONS: Record<BedtimeRowKind, LucideIcon> = { nap: Moon, up: Sun, bed: BedDouble, napping: Moon };

function PlanRow({ row }: { row: BedtimePlanRow }) {
  const next = row.status === 'next';
  const late = row.status === 'late';
  const running = row.status === 'running';
  const Icon = late ? Hourglass : KIND_ICONS[row.kind];
  const accent = late ? 'text-on-caution' : next || running ? 'text-on-sleep' : null;
  return (
    <li
      className={cn(
        'flex min-h-12 items-center gap-3 rounded-tile py-1.5 pr-3 pl-2',
        next && 'bg-sleep-soft',
        late && 'bg-caution-soft',
        (next || late) && 'min-h-[60px]',
      )}
    >
      <span
        className={cn(
          'grid size-8 shrink-0 place-items-center rounded-[10px]',
          next || late ? 'bg-raised' : running ? 'bg-sleep-soft' : 'bg-surface',
          late ? 'text-on-caution' : next || row.kind === 'bed' ? 'text-sleep' : 'text-ink-2',
        )}
      >
        {running ? (
          <span className="relative grid size-2.5 place-items-center">
            <span data-pulse className="absolute inset-0 animate-timer-pulse rounded-full bg-sleep" />
            <span className="size-2.5 rounded-full bg-sleep" />
          </span>
        ) : (
          <Icon aria-hidden className="size-4" strokeWidth={2.5} />
        )}
      </span>
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="flex items-center gap-2">
          <span
            className={cn(
              'min-w-0 flex-1 text-body',
              next || late ? 'font-bold' : running || row.kind === 'bed' ? 'font-semibold' : 'font-medium',
              accent,
            )}
          >
            {row.title}
          </span>
          {row.tag && (
            <span
              className={cn(
                'tabular inline-flex h-6 shrink-0 items-center rounded-full px-2 text-caption font-bold',
                accent ?? 'text-ink-2',
                accent ? 'bg-raised' : 'bg-surface',
              )}
            >
              {row.tag}
            </span>
          )}
          <span
            className={cn(
              'tabular shrink-0 text-right text-body whitespace-nowrap',
              accent ?? (row.kind === 'bed' ? 'text-ink' : 'text-ink-2'),
              next || late || row.kind === 'bed' ? 'font-bold' : running ? 'font-semibold' : 'font-medium',
            )}
          >
            {row.time}
          </span>
        </span>
        {row.hint && <span className={cn('text-meta', late ? 'text-on-caution' : 'text-ink-2')}>{row.hint}</span>}
      </span>
    </li>
  );
}

function PlanRows({ label, rows }: { label: string; rows: readonly BedtimePlanRow[] }) {
  return (
    <ol aria-label={label} className="flex flex-col gap-0.5">
      {rows.map((row) => (
        <PlanRow key={`${row.kind} ${row.time}`} row={row} />
      ))}
    </ol>
  );
}

function PastRows({ past }: { past: NonNullable<BedtimePlanView['past']> }) {
  return (
    <>
      <DetailSheetLabel>{past.title}</DetailSheetLabel>
      <PlanRows label={past.title} rows={past.rows} />
      {past.note && <p className="px-3 text-meta text-ink-2">{past.note}</p>}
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
          label="What to show"
          value={unchanged ? 'unchanged' : 'aim'}
          onChange={(choice) => setShowUnchanged(choice === 'unchanged')}
          options={[
            { value: 'aim', label: 'Aim for bedtime' },
            { value: 'unchanged', label: 'No changes' },
          ]}
        />
      )}
      <p
        className={cn(
          'tabular rounded-tile px-3 py-2.5 text-body font-semibold',
          shown.outlook.offTarget ? 'bg-caution-soft text-on-caution' : 'bg-sleep-soft text-on-sleep',
        )}
      >
        {shown.outlook.text}
      </p>
      {view.past && !view.night && <PastRows past={view.past} />}
      <DetailSheetLabel>{unchanged ? 'If nothing changes' : 'Aim for these times'}</DetailSheetLabel>
      <PlanRows label="Steps to bedtime" rows={shown.rows} />
      {view.past && view.night && <PastRows past={view.past} />}
    </>
  );
}

function BedtimePlanSheet({
  view,
  plus,
  hiding,
  onClose,
}: {
  view: BedtimePlanView;
  plus: boolean;
  hiding?: BedtimePlanHiding;
  onClose: () => void;
}) {
  const BasisIcon = view.typical ? Info : ChartNoAxesColumn;
  return (
    <DetailSheet title="Bedtime plan" badge={plus && <PlusBadge />} onClose={onClose}>
      <Link
        to="/settings"
        onClick={onClose}
        className="flex items-center gap-3 rounded-button bg-surface px-3 py-2.5 hover:bg-bg"
      >
        <span className="grid size-10 shrink-0 place-items-center rounded-tile bg-sleep-soft text-sleep">
          <BedDouble aria-hidden className="size-5" strokeWidth={2.5} />
        </span>
        <span className="flex flex-1 flex-col">
          <span className="text-meta text-ink-2">{view.bedtimeLabel}</span>
          <span className="tabular text-heading font-bold">{view.bedtime}</span>
          <span className="tabular text-meta text-ink-2">{view.bedtimeRange}</span>
        </span>
        <span className="flex h-9 items-center gap-1.5 rounded-[10px] bg-raised px-3 text-label font-semibold">
          <Pencil aria-hidden className="size-3.5" strokeWidth={2.5} />
          Change
        </span>
      </Link>
      <PlanBody view={view} />
      <p
        className={cn(
          'flex items-start gap-2 rounded-tile px-3 py-2.5 text-meta text-ink-2',
          view.typical && 'bg-surface',
        )}
      >
        <BasisIcon aria-hidden className="mt-0.5 size-4 shrink-0" strokeWidth={2.5} />
        <span>{view.basis}</span>
      </p>
      {hiding?.hide && (
        <button
          type="button"
          disabled={hiding.busy}
          onClick={() => void hiding.hide?.()}
          className="flex h-tap shrink-0 items-center justify-center gap-2 rounded-button bg-surface text-label font-semibold hover:bg-bg disabled:opacity-60"
        >
          <EyeOff aria-hidden className="size-4" strokeWidth={2.5} />
          {view.night ? 'Hide until morning' : 'Hide until tomorrow'}
        </button>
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
  return (
    <>
      <button
        type="button"
        aria-haspopup="dialog"
        aria-label={`${label}. Open the full plan`}
        onClick={() => setOpen(true)}
        className={cn(
          'flex w-full items-center text-left hover:opacity-90',
          late ? 'bg-caution-soft text-on-caution' : 'bg-sleep-soft text-on-sleep',
          className,
        )}
      >
        {children}
        <ChevronRight aria-hidden className="size-[18px] shrink-0" strokeWidth={2.5} />
      </button>
      {open && <BedtimePlanSheet view={view} plus={plus} hiding={hiding} onClose={() => setOpen(false)} />}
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
  return (
    <PlanButton
      view={view}
      plus={plus}
      hiding={hiding}
      label={`Bedtime plan: ${summary.title}`}
      late={summary.late}
      className="gap-2.5 rounded-tile py-2 pr-1 pl-3"
    >
      <Icon aria-hidden className={cn('size-[18px] shrink-0', !summary.late && 'text-sleep')} strokeWidth={2.5} />
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="flex items-center gap-1.5 text-caption font-bold tracking-wider uppercase opacity-85">
          Bedtime plan
          {plus && <PlusBadge className="tracking-normal normal-case" />}
        </span>
        <span className="tabular text-body font-bold">{summary.title}</span>
        <span className="tabular truncate text-meta opacity-90">{summary.sub}</span>
      </span>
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
  return (
    <PlanButton
      view={view}
      plus={plus}
      hiding={hiding}
      label={`Bedtime plan: ${timeline.title} ${timeline.sub}`}
      late={timeline.late}
      className="gap-2.5 rounded-button py-2.5 pr-2.5 pl-3.5"
    >
      <span
        aria-hidden
        className={cn(
          'size-3.5 shrink-0 rounded-[4px] border-[1.5px] border-dashed bg-raised',
          timeline.late ? 'border-caution' : 'border-sleep',
        )}
      />
      <span className="tabular min-w-0 flex-1 text-meta">
        <b>{timeline.title}</b> {timeline.sub}
      </span>
      {plus && <PlusBadge />}
    </PlanButton>
  );
}

export function BedtimePlanHidden({ hiding }: { hiding: BedtimePlanHiding }) {
  if (!hiding.hiddenUntil) return null;
  return (
    <div className="flex flex-col gap-2">
      <p className="flex items-center gap-2.5 rounded-tile bg-surface py-1 pr-1 pl-3 text-meta text-ink-2">
        <EyeOff aria-hidden className="size-4 shrink-0" strokeWidth={2.5} />
        <span className="tabular flex-1 py-2">Bedtime plan hidden until {hiding.hiddenUntil}</span>
        {hiding.show && (
          <button
            type="button"
            disabled={hiding.busy}
            aria-label="Show the bedtime plan"
            onClick={() => void hiding.show?.()}
            className="h-9 rounded-[10px] bg-raised px-3 text-label font-semibold text-ink hover:bg-bg disabled:opacity-60"
          >
            Show
          </button>
        )}
      </p>
      {hiding.error && <StatusMessage tone="danger">{hiding.error}</StatusMessage>}
    </div>
  );
}

export function WindDownBanner({ text }: { text: string }) {
  return (
    <p
      role="status"
      className="tabular flex items-center gap-3 rounded-card bg-sleep-soft px-4 py-3 text-body font-semibold text-on-sleep"
    >
      <BedDouble aria-hidden className="size-5 shrink-0" strokeWidth={2.75} />
      {text}
    </p>
  );
}
