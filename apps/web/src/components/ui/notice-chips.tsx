import { ChevronDown, type LucideIcon } from 'lucide-react';
import { useId, useState, type ReactNode } from 'react';
import { cn } from '#/lib/cn';

export type NoticeTone = 'feed' | 'sleep' | 'caution';

export interface Notice {
  key: string;
  tone: NoticeTone;
  icon: LucideIcon;
  short: string;
  text: string;
  badge?: ReactNode;
}

const TONE: Record<NoticeTone, string> = {
  feed: 'bg-feed-right-soft text-on-feed-right',
  sleep: 'bg-sleep-soft text-on-sleep',
  caution: 'bg-caution-soft text-on-caution ring-1 ring-inset ring-caution',
};

const STAGGER_MS = 70;

export function NoticeChips({ notices }: { notices: readonly Notice[] }) {
  const id = useId();
  const [openKey, setOpenKey] = useState<string | null>(null);
  if (notices.length === 0) return null;
  return (
    <div>
      <div className="flex flex-wrap gap-2">
        {notices.map(({ key, tone, icon: Icon, short }, index) => {
          const open = key === openKey;
          return (
            <button
              key={key}
              type="button"
              aria-expanded={open}
              aria-controls={`${id}-${key}`}
              onClick={() => setOpenKey(open ? null : key)}
              style={{ animationDelay: `${index * STAGGER_MS}ms` }}
              className={cn(
                'relative flex h-9 animate-chip-in items-center gap-1.5 rounded-chip px-3 text-label font-semibold transition-[background-color,color,scale] after:absolute after:-inset-1 active:scale-95 motion-reduce:animate-none motion-reduce:transition-none',
                TONE[tone],
              )}
            >
              <Icon aria-hidden className="size-4 shrink-0" strokeWidth={2.75} />
              <span className="tabular">{short}</span>
              <ChevronDown
                aria-hidden
                className={cn(
                  'size-3.5 shrink-0 opacity-70 transition-transform duration-300 motion-reduce:transition-none',
                  open && 'rotate-180',
                )}
                strokeWidth={3}
              />
            </button>
          );
        })}
      </div>
      {notices.map(({ key, tone, text, badge }) => {
        const open = key === openKey;
        return (
          <div
            key={key}
            id={`${id}-${key}`}
            inert={!open}
            className={cn(
              'grid transition-[grid-template-rows,opacity,visibility] duration-300 ease-out motion-reduce:transition-none',
              open ? 'visible grid-rows-[1fr] opacity-100' : 'invisible grid-rows-[0fr] opacity-0',
            )}
          >
            <div className="overflow-hidden">
              <p
                className={cn(
                  'mt-2 flex items-center gap-3 rounded-card px-4 py-3 text-body font-semibold',
                  TONE[tone],
                )}
              >
                <span className="flex-1">{text}</span>
                {badge}
              </p>
            </div>
          </div>
        );
      })}
    </div>
  );
}
