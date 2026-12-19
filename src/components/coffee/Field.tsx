import { Check, TriangleAlert } from 'lucide-react';
import type { ReactNode } from 'react';
import { useT } from '@/i18n/context';

/**
 * A builder field: label and meta ("Required", "Optional", a counter), the control, help, then an
 * error or OK line. The caller ties help and messages to the control with `${id}-help` / `${id}-msg`.
 */
export function Field({ id, label, meta, help, error, ok, children }: {
  id: string;
  label: string;
  meta?: ReactNode;
  help?: ReactNode;
  error?: ReactNode;
  ok?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="min-w-0">
      <div className="mb-2 flex flex-wrap items-baseline justify-between gap-x-3">
        <label htmlFor={id} className="text-[15px] font-semibold leading-[22px] text-fg">{label}</label>
        {meta && <span className="num text-[13px] leading-5 text-fg-3">{meta}</span>}
      </div>
      {children}
      {help && <p id={`${id}-help`} className="mt-2 text-[13px] leading-5 text-fg-3">{help}</p>}
      <div id={`${id}-msg`}>
        {error && (
          <p role="alert" className="mt-1.5 flex items-start gap-1.5 text-[13px] leading-5 text-critical-fg">
            <TriangleAlert aria-hidden className="mt-0.5 size-4 shrink-0" /> {error}
          </p>
        )}
        {!error && ok && (
          <p className="mt-1.5 flex items-center gap-1.5 text-[13px] leading-5 text-good-fg">
            <Check aria-hidden className="size-4 shrink-0" /> {ok}
          </p>
        )}
      </div>
    </div>
  );
}

/** "Required · 14 / 40" */
export function FieldMeta({ required, count, max }: { required: boolean; count?: number; max?: number }) {
  const t = useT();
  const word = t(required ? 'cof.b.required' : 'cof.b.optional');
  return <>{max !== undefined ? `${word} · ${t('cof.b.count', { n: count ?? 0, max })}` : word}</>;
}
