import { Check } from 'lucide-react';
import type { ReactNode } from 'react';
import { cx } from '@/lib/cx';
import { useT } from '@/i18n/context';

export type StepState = 'todo' | 'now' | 'done';

/**
 * One step of the builder. Open, it shows its fields; done and collapsed, a one-line summary with
 * Edit. Steps are never locked: a todo step is only drawn quieter.
 */
export function BuilderStep({ n, title, state, meta, summary, collapsed, onToggle, children, id, className }: {
  n: number;
  title: string;
  state: StepState;
  meta?: ReactNode;
  summary?: ReactNode;
  /** Collapsed to its summary (only a done step collapses). */
  collapsed?: boolean;
  /** Edit (collapsed) or Done (open and valid); absent when the step cannot collapse. */
  onToggle?: () => void;
  children?: ReactNode;
  id?: string;
  className?: string;
}) {
  const t = useT();
  const headingId = `${id ?? `step-${n}`}-title`;
  return (
    <section id={id} aria-labelledby={headingId} className={cx('min-w-0 scroll-mt-16 rounded-xl border border-slip-line bg-surface shadow-card', collapsed ? 'px-[var(--step-pad)] py-3' : 'p-[var(--step-pad)]', className)}>
      <div className="flex min-h-11 flex-wrap items-center gap-x-4 gap-y-1">
        <span
          aria-hidden
          className={cx(
            'inline-grid size-[26px] shrink-0 place-items-center rounded-full text-[13px] font-semibold',
            state === 'done' ? 'bg-good-fg text-bg' : state === 'now' ? 'bg-fg text-bg' : 'border border-field-line text-fg-3',
          )}
        >
          {state === 'done' ? <Check className="size-4" strokeWidth={3} /> : n}
        </span>
        <h2 id={headingId} className={cx('min-w-0 flex-1 text-[17px] font-semibold leading-6', state === 'todo' ? 'text-fg-3' : 'text-fg')}>{title}</h2>
        {meta && !collapsed && <span className="text-[13px] leading-5 text-fg-3">{meta}</span>}
        {collapsed && summary && <span className="order-last basis-full pl-[42px] text-[13px] leading-5 text-fg-2 sm:order-none sm:basis-auto sm:pl-0">{summary}</span>}
        {onToggle && (
          <button type="button" onClick={onToggle} aria-expanded={!collapsed} aria-label={t(collapsed ? 'cof.b.editStepLabel' : 'cof.b.doneStepLabel', { step: title })} className="clink inline-flex min-h-11 items-center px-1 text-[15px]">
            {t(collapsed ? 'cof.b.editStep' : 'cof.b.doneStep')}
          </button>
        )}
      </div>
      {!collapsed && children && <div className="mt-4 min-w-0 sm:pl-[42px]">{children}</div>}
    </section>
  );
}
