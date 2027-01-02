import type { BedtimePlanHiding } from '@babble/api/react';
import type { BabyRow } from '@babble/api';
import {
  formatDuration,
  latestMeta,
  TRACKERS,
  type BabyEvent,
  type BedtimePlanView,
  type DaySummary,
  type FeedDueText,
  type StatusText,
  type Units,
} from '@babble/domain';
import { Link } from '@tanstack/react-router';
import { Plus } from 'lucide-react';
import type { ReactNode } from 'react';
import { Card } from '#/components/ui/card';
import { NoticeChips } from '#/components/ui/notice-chips';
import { TrackerIcon } from '#/components/ui/tracker-icon';
import { BedtimePlanSummary, WindDownBanner } from '#/features/bedtime-plan';
import { feedNotice, sleepNotice } from '#/features/status-notices';

export interface HomeOverviewProps {
  baby: BabyRow;
  running: BabyEvent[];
  latest: BabyEvent[];
  summary: Pick<DaySummary, 'sleepMs' | 'feeds' | 'nappies'> | null;
  units: Units;
  now: Date;
  renderRunning: (event: BabyEvent) => ReactNode;
  feedDue?: FeedDueText | null;
  prediction?: StatusText | null;
  predictionPlus?: boolean;
  bedtimePlan?: BedtimePlanView | null;
  planHiding?: BedtimePlanHiding;
  windDown?: string | null;
  canLog?: boolean;
}

export function HomeOverview({
  baby,
  running,
  latest,
  summary,
  units,
  now,
  renderRunning,
  feedDue = null,
  prediction = null,
  predictionPlus = false,
  bedtimePlan = null,
  planHiding,
  windDown = null,
  canLog = true,
}: HomeOverviewProps) {
  const notices = [feedDue && feedNotice(feedDue), prediction && sleepNotice(prediction, predictionPlus)].filter(
    (notice) => notice !== null,
  );
  return (
    <div className="flex flex-col gap-6">
      <div className="hidden md:block">
        <h1 className="text-title font-bold">Today</h1>
        <p className="mt-1 text-body text-ink-2">{baby.name}'s day so far.</p>
      </div>

      {running.map((event) => (
        <div key={event.id}>{renderRunning(event)}</div>
      ))}

      <NoticeChips notices={notices} />

      {windDown && <WindDownBanner text={windDown} />}

      <Card className="grid grid-cols-3 divide-x divide-line">
        {[
          ['Sleep today', summary ? formatDuration(summary.sleepMs, { seconds: false }) : '—'],
          ['Feeds', summary ? String(summary.feeds) : '—'],
          ['Nappies', summary ? String(summary.nappies) : '—'],
        ].map(([label, value]) => (
          <div key={label} className="px-4 py-4">
            <div className="text-meta text-ink-2">{label}</div>
            <div className="tabular text-heading font-bold">{value}</div>
          </div>
        ))}
      </Card>

      <Card className="divide-y divide-line overflow-hidden">
        {TRACKERS.map((tracker) => {
          const event = latest.find((item) => item.type === tracker.key);
          const live = event?.endedAt === null && tracker.key !== 'bottle';
          return (
            <div key={tracker.key}>
              <div className="flex items-center transition-colors duration-fast hover:bg-surface">
                <Link
                  to="/track/$type"
                  params={{ type: tracker.key }}
                  className="flex min-w-0 flex-1 items-center gap-4 px-4 py-3 focus-visible:bg-surface"
                >
                  <TrackerIcon tracker={tracker} />
                  <span className="min-w-0 flex-1">
                    <span className="block text-row-title font-semibold">{tracker.label}</span>
                    <span
                      className={
                        live
                          ? 'block truncate text-meta font-semibold text-primary'
                          : 'block truncate text-meta text-ink-2'
                      }
                    >
                      {latestMeta(event, now, units, baby.timezone)}
                    </span>
                  </span>
                </Link>
                {canLog && (
                  <Link
                    to="/track/$type/new"
                    params={{ type: tracker.key }}
                    aria-label={`Log ${tracker.label.toLowerCase()}`}
                    className="mr-3 grid size-tap shrink-0 place-items-center rounded-full border border-line bg-raised text-ink hover:border-line-strong hover:bg-bg"
                  >
                    <Plus className="size-5" strokeWidth={2.75} />
                  </Link>
                )}
              </div>
              {tracker.key === 'sleep' && bedtimePlan && (
                <div className="pr-3 pb-3 pl-4 sm:pl-[72px]">
                  <BedtimePlanSummary view={bedtimePlan} plus={predictionPlus} hiding={planHiding} />
                </div>
              )}
            </div>
          );
        })}
      </Card>
    </div>
  );
}
