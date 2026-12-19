import { Check, Copy, TriangleAlert } from 'lucide-react';
import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { cx } from '@/lib/cx';
import { fingerprintGroups, spellOut } from '@/lib/fingerprint';
import { announce, copyText, setStatusRegion } from '@/lib/announce';
import { useT } from '@/i18n/context';

/*
 * The small UI kit the Shielded Coffee pages use, copied from the Gnoma Explorer's kit (which has
 * many more components for the explorer itself).
 */

export function Card({ title, eyebrow, action, children, className, bodyClassName, id, lang }: {
  title?: ReactNode;
  eyebrow?: ReactNode;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
  bodyClassName?: string;
  id?: string;
  /** The card's language, when it differs from its surroundings (a translated card on an English page). */
  lang?: string;
}) {
  return (
    <section id={id} lang={lang} className={cx('min-w-0 rounded-xl border border-line bg-surface shadow-card', className)}>
      {(title || action || eyebrow) && (
        <header className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-4 py-3 sm:px-5">
          <div className="min-w-0">
            {eyebrow && <div className="eyebrow mb-0.5">{eyebrow}</div>}
            {title && <h2 className="truncate text-[15px] font-semibold tracking-tight text-fg">{title}</h2>}
          </div>
          {action && <div className="flex flex-wrap items-center gap-2">{action}</div>}
        </header>
      )}
      <div className={cx(bodyClassName)}>{children}</div>
    </section>
  );
}

type Tone = 'neutral' | 'good' | 'warning' | 'critical' | 'accent' | 'outline';

export function Badge({ tone = 'neutral', children, className, title }: { tone?: Tone; children: ReactNode; className?: string; title?: string }) {
  const tones: Record<Tone, string> = {
    neutral: 'bg-surface-2 text-fg-2',
    outline: 'border border-line text-fg-2',
    good: 'bg-[color-mix(in_oklab,var(--good)_14%,transparent)] text-good-fg',
    warning: 'bg-[color-mix(in_oklab,var(--warning)_18%,transparent)] text-warning-fg',
    critical: 'bg-[color-mix(in_oklab,var(--critical)_14%,transparent)] text-critical-fg',
    accent: 'bg-accent-soft text-accent',
  };
  return (
    <span title={title} className={cx('inline-flex items-center gap-1 whitespace-nowrap rounded-md px-1.5 py-0.5 text-[11.5px] font-medium', tones[tone], className)}>
      {children}
    </span>
  );
}

// ─── Announcements, copying and the address fingerprint (shared by the coffee pages and the support dialog) ───

/**
 * The one polite live region a page announces through (copy results, "Your link is ready"). Rendered
 * once per shell; announce() (lib/announce.ts) makes one itself where no shell rendered it.
 */
export function StatusRegion() {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current;
    setStatusRegion(el);
    return () => setStatusRegion(null, el);
  }, []);
  return <div ref={ref} role="status" aria-live="polite" className="sr-only" />;
}

/**
 * A copy button that says what happened: "Copied" for 1.2 s, or "Couldn't copy" for 4 s with the
 * value selected for the person to copy by hand (onFail). Announced once through StatusRegion; the
 * button keeps the width of its longest label so nothing moves.
 *   primary   ink, the one main copy of a step ("Copy link", "Copy code")
 *   secondary bordered ("Copy text", "Copy Pay Address")
 *   icon      a square icon button; `label` is its accessible name
 */
export function CopyControl({ text, what, label, variant = 'secondary', className, onFail }: {
  text: string;
  /** What is copied, in words ("tip link"), for the announcement. */
  what: string;
  label: string;
  variant?: 'primary' | 'secondary' | 'icon';
  className?: string;
  onFail?: () => void;
}) {
  const t = useT();
  const [state, setState] = useState<'idle' | 'done' | 'failed'>('idle');
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  const show = (next: 'done' | 'failed', ms: number) => {
    clearTimeout(timer.current);
    setState(next);
    timer.current = setTimeout(() => setState('idle'), ms);
  };
  const onClick = async () => {
    if (await copyText(text)) {
      show('done', 1200);
      announce(t('cof.copiedWhat', { what }));
    } else {
      show('failed', 4000);
      onFail?.();
      announce(t(onFail ? 'cof.copyFailedLong' : 'cof.copyFailed'));
    }
  };
  const icon = state === 'done' ? <Check aria-hidden className="size-4 shrink-0 text-good-fg" /> : state === 'failed' ? <TriangleAlert aria-hidden className="size-4 shrink-0 text-critical-fg" /> : <Copy aria-hidden className="size-4 shrink-0" />;
  if (variant === 'icon') {
    return (
      <button type="button" onClick={() => void onClick()} aria-label={label} title={state === 'done' ? t('cof.copied') : state === 'failed' ? t('cof.copyFailed') : label} className={cx('cbtn cbtn-line cbtn-icon', className)}>
        {icon}
      </button>
    );
  }
  const labels = [label, t('cof.copied'), t('cof.copyFailed')];
  const shown = state === 'done' ? labels[1] : state === 'failed' ? labels[2] : labels[0];
  return (
    <button type="button" onClick={() => void onClick()} className={cx('cbtn', variant === 'primary' ? 'cbtn-ink' : 'cbtn-line', className)}>
      {icon}
      <span className="grid">
        {labels.map((l) => (
          <span key={l} aria-hidden className="invisible col-start-1 row-start-1 whitespace-nowrap">{l}</span>
        ))}
        <span className="col-start-1 row-start-1 whitespace-nowrap">{shown}</span>
      </span>
    </button>
  );
}

const pad = (part: string) => part.padEnd(10, ' ');

/**
 * The recipient fingerprint: the first and last ten characters of a Pay Address, always whole, boxed
 * in groups of five ("the comb"), with Starts and Ends. Screen readers hear each character. One
 * component everywhere a person compares an address (tip page, hand-off, builder, support dialog).
 *   md  tip page, builder, Labs, support dialog     lg  the hand-off
 *   sm  one plain line for the sticky pay bar and summaries ("To 7Kp2Q m9XvR … Zt4Lw 8nHcB")
 *   tone="on" rings it in the accent: only in the hand-off, the moment the check matters most.
 * An empty head/tail draws empty cells (the builder's preview before an address is pasted).
 */
export function Fingerprint({ head, tail, size = 'md', tone = 'plain', className }: { head: string; tail: string; size?: 'sm' | 'md' | 'lg'; tone?: 'plain' | 'on'; className?: string }) {
  const t = useT();
  const spoken = head && tail ? `${t('cof.fp.starts')} ${spellOut(head)}. ${t('cof.fp.ends')} ${spellOut(tail)}.` : '';
  if (size === 'sm') {
    return (
      <span role="group" aria-label={t('cof.fp.label')} className={cx('inline-flex min-w-0 flex-wrap items-baseline gap-x-2', className)}>
        <span className="text-[13px] leading-5 text-fg-3">{t('cof.fp.to')}</span>
        <span aria-hidden className="fp-sm">
          {fingerprintGroups(head).join('  ')} <span className="text-fg-3">…</span> {fingerprintGroups(tail).join('  ')}
        </span>
        <span className="sr-only">{spoken}</span>
      </span>
    );
  }
  const row = (cap: string, part: string) => (
    <div className="fp-row">
      <dt className="fp-cap">{cap}</dt>
      <dd className="fp-groups">
        <span aria-hidden className="contents">
          {fingerprintGroups(pad(part)).map((g, i) => (
            <span key={i} className="fp-group">
              {[...g].map((c, j) => <span key={j} className="fp-cell">{c.trim()}</span>)}
            </span>
          ))}
        </span>
        <span className="sr-only">{part ? spellOut(part) : ''}</span>
      </dd>
    </div>
  );
  return (
    <div role="group" aria-label={t('cof.fp.label')} className={cx('fp', size === 'lg' && 'fp-lg', tone === 'on' && 'fp-on', className)}>
      <dl className="fp-list">
        {row(t('cof.fp.starts'), head)}
        {row(t('cof.fp.ends'), tail)}
      </dl>
    </div>
  );
}

export function Skeleton({ className }: { className?: string }) {
  return <div className={cx('skeleton', className)} />;
}

export function Button({ children, onClick, variant = 'secondary', className, disabled, type = 'button', title }: {
  children: ReactNode;
  onClick?: () => void;
  variant?: 'primary' | 'secondary' | 'ghost';
  className?: string;
  disabled?: boolean;
  type?: 'button' | 'submit';
  title?: string;
}) {
  const v = {
    primary: 'bg-fg text-bg hover:opacity-90',
    secondary: 'border border-line bg-surface text-fg hover:bg-surface-2',
    ghost: 'text-fg-2 hover:bg-surface-2 hover:text-fg',
  }[variant];
  return (
    <button type={type} title={title} disabled={disabled} onClick={onClick} className={cx('inline-flex h-8 items-center justify-center gap-1.5 rounded-lg px-3 text-[13px] font-medium transition disabled:opacity-50 pointer-coarse:h-10 pointer-coarse:px-4', v, className)}>
      {children}
    </button>
  );
}

/**
 * A role=radiogroup that behaves like one (the WAI-ARIA radio group pattern): arrows, Home and End
 * move the selection and focus together, wrapping at the ends. Its role=radio children, in the
 * order of `values`, set tabIndex={checked ? 0 : -1} so the group is a single tab stop.
 */
export function RadioGroup<T>({ label, values, value, onChange, className, children }: {
  label: string;
  values: readonly T[];
  value: T;
  onChange: (v: T) => void;
  className?: string;
  children: ReactNode;
}) {
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const i = Math.max(values.indexOf(value), 0);
    const to = ({ ArrowRight: i + 1, ArrowDown: i + 1, ArrowLeft: i - 1, ArrowUp: i - 1, Home: 0, End: values.length - 1 } as Record<string, number>)[e.key];
    if (to === undefined || e.altKey || e.ctrlKey || e.metaKey) return;
    e.preventDefault();
    const n = (to + values.length) % values.length;
    onChange(values[n]);
    e.currentTarget.querySelectorAll<HTMLElement>('[role="radio"]')[n]?.focus();
  };
  return (
    <div role="radiogroup" aria-label={label} onKeyDown={onKeyDown} className={className}>
      {children}
    </div>
  );
}

/**
 * Segmented choice. `sm`/`md` are the explorer's dense sizes; `lg` is the Shielded Coffee size
 * (15 px labels, 40 px targets, 44 px on touch screens). The `lg` group wraps into rows of equal
 * chips instead of overflowing or breaking a label; `block` makes it fill its container.
 */
export function Segmented<T extends string>({ options, value, onChange, label, size = 'md', block }: {
  options: { value: T; label: ReactNode; title?: string }[];
  value: T;
  onChange: (v: T) => void;
  label: string;
  size?: 'sm' | 'md' | 'lg';
  block?: boolean;
}) {
  // The tab stop is the checked option, or the first when none is.
  const stop = options.some((o) => o.value === value) ? value : options[0]?.value;
  return (
    <RadioGroup
      label={label}
      values={options.map((o) => o.value)}
      value={value}
      onChange={onChange}
      className={cx('rounded-lg border border-line bg-surface-2 p-0.5', size === 'lg' ? 'flex max-w-full flex-wrap gap-0.5' : 'inline-flex', block ? 'w-full' : size === 'lg' && 'w-fit')}
    >
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={value === o.value}
          tabIndex={o.value === stop ? 0 : -1}
          title={o.title}
          onClick={() => onChange(o.value)}
          className={cx(
            'rounded-md font-medium transition',
            size === 'lg'
              ? 'inline-flex min-h-10 flex-[1_0_auto] items-center justify-center gap-1.5 whitespace-nowrap px-3.5 text-[15px] leading-5 pointer-coarse:min-h-11'
              : size === 'sm' ? 'h-6 px-2 text-[12px] pointer-coarse:h-8 pointer-coarse:px-2.5' : 'h-7 px-2.5 text-[12.5px] pointer-coarse:h-9',
            value === o.value ? 'bg-surface text-fg shadow-card' : 'text-fg-3 hover:text-fg',
          )}
        >
          {o.label}
        </button>
      ))}
    </RadioGroup>
  );
}
