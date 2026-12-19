import { ChevronDown, Info, TriangleAlert, Ban, type LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { cx } from '@/lib/cx';

export function Reveal({ id, open, children, className }: { id: string; open: boolean; children: ReactNode; className?: string }) {
  return (
    <div id={id} className="reveal" data-open={open} inert={!open}>
      <div>
        <div className={className}>{children}</div>
      </div>
    </div>
  );
}

/** A centred "Other ways to pay ˅" style disclosure: 44 px tall, chevron turning as it opens. */
export function DisclosureButton({ open, children, className, ...rest }: { open: boolean; children: ReactNode; className?: string } & Record<string, unknown>) {
  return (
    <button {...rest} className={cx('inline-flex min-h-11 items-center gap-1.5 rounded-lg px-2 text-[15px] font-medium leading-[22px] text-fg-2 transition hover:text-fg', className)}>
      {children}
      <ChevronDown aria-hidden className={cx('size-4 shrink-0 transition-transform duration-[var(--dur-2)]', open && 'rotate-180')} />
    </button>
  );
}

type Tone = 'warning' | 'info' | 'error';
const TONE: Record<Tone, { box: string; icon: string; Icon: LucideIcon }> = {
  warning: { box: 'border-[color-mix(in_oklab,var(--warning)_55%,transparent)] bg-warning-soft', icon: 'text-warning-fg', Icon: TriangleAlert },
  info: { box: 'border-line-strong bg-surface-2', icon: 'text-fg-2', Icon: Info },
  error: { box: 'border-[color-mix(in_oklab,var(--critical)_55%,transparent)] bg-critical-soft', icon: 'text-critical-fg', Icon: TriangleAlert },
};

/** One notice shape for every state that can stop a payment: icon, title, body. */
export function Notice({ tone, title, children, icon, role = 'status', headingRef, headingId }: {
  tone: Tone;
  title?: ReactNode;
  children?: ReactNode;
  icon?: 'ban';
  /** `note` for a standing warning that is part of the page from the start (nothing to announce). */
  role?: 'status' | 'alert' | 'note';
  headingRef?: React.Ref<HTMLHeadingElement>;
  headingId?: string;
}) {
  const s = TONE[tone];
  const Icon = icon === 'ban' ? Ban : s.Icon;
  return (
    <div role={role} className={cx('grid grid-cols-[18px_minmax(0,1fr)] gap-x-3 rounded-lg border p-3.5', s.box)}>
      <Icon aria-hidden className={cx('mt-0.5 size-[18px]', s.icon)} />
      <div className="min-w-0">
        {title && <h3 ref={headingRef} id={headingId} tabIndex={headingRef ? -1 : undefined} className="text-[15px] font-semibold leading-[22px] text-fg outline-none">{title}</h3>}
        {children && <div className={cx('text-[13px] leading-5', title ? 'mt-0.5 text-fg-2' : 'text-fg')}>{children}</div>}
      </div>
    </div>
  );
}
