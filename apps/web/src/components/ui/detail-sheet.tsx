import { X } from 'lucide-react';
import { useId, useRef, type ReactNode } from 'react';
import { cn } from '#/lib/cn';
import { ModalSheet } from './modal-sheet';

export function DetailSheet({
  title,
  badge,
  onClose,
  children,
}: {
  title: string;
  badge?: ReactNode;
  onClose: () => void;
  children: ReactNode;
}) {
  const titleId = useId();
  const close = useRef<HTMLButtonElement>(null);
  return (
    <ModalSheet labelledBy={titleId} initialFocus={close} padding="snug" className="max-h-[90dvh]" onClose={onClose}>
      <div className="flex items-center gap-2 px-1">
        <h2 id={titleId} className="text-heading font-bold">
          {title}
        </h2>
        {badge}
        <span className="flex-1" />
        <button
          ref={close}
          type="button"
          aria-label="Close"
          onClick={onClose}
          className="grid size-11 shrink-0 place-items-center rounded-full bg-surface hover:bg-bg"
        >
          <X aria-hidden className="size-5" strokeWidth={2.75} />
        </button>
      </div>
      <div className="flex min-h-0 flex-1 flex-col gap-2.5 overflow-y-auto">{children}</div>
    </ModalSheet>
  );
}

export function DetailSheetLabel({ className, children }: { className?: string; children: ReactNode }) {
  return <h3 className={cn('px-1 pt-1 text-section font-semibold text-ink-2 uppercase', className)}>{children}</h3>;
}
