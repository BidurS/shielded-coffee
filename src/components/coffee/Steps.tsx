import { Eye, Lock } from 'lucide-react';
import { useT } from '@/i18n/context';

/** "What happens next": the three steps of a tip, beside the slip on desktop (the slip's own order carries them on phones). */
export function NextSteps({ symbol, network }: { symbol: string; network: string }) {
  const t = useT();
  const steps = [
    [t('cof.n.s1'), t('cof.n.s1b', { symbol, network })],
    [t('cof.n.s2'), t('cof.n.s2b')],
    [t('cof.n.s3'), t('cof.n.s3b')],
  ];
  return (
    <section aria-labelledby="cof-next">
      <h2 id="cof-next" className="text-[15px] font-semibold leading-[22px] text-fg">{t('cof.n.title')}</h2>
      <ol className="steps mt-4">
        {steps.map(([title, body], i) => (
          <li key={i}>
            <span className="step-dot" data-now={i === 0}>{i + 1}</span>
            <div className="min-w-0 pt-0.5">
              <div className="text-[15px] font-semibold leading-[22px] text-fg">{title}</div>
              <p className="mt-0.5 text-[15px] leading-[22px] text-fg-2">{body}</p>
            </div>
          </li>
        ))}
      </ol>
    </section>
  );
}

/** What this payment keeps private and what it does not, side by side. */
export function PrivacySplit() {
  const t = useT();
  const col = (icon: React.ReactNode, title: string, items: string[]) => (
    <div className="min-w-0 p-5">
      <h3 className="flex items-center gap-2 text-[15px] font-semibold leading-[22px] text-fg">{icon} {title}</h3>
      <ul className="mt-2 space-y-2">
        {items.map((x) => <li key={x} className="text-[15px] leading-[22px] text-fg-2">{x}</li>)}
      </ul>
    </div>
  );
  return (
    <section className="grid overflow-hidden rounded-xl border border-line bg-surface @min-[480px]:grid-cols-2 @min-[480px]:divide-x divide-line @max-[479px]:divide-y">
      {col(<Lock aria-hidden className="size-4 text-good-fg" />, t('cof.priv.yes'), [t('cof.priv.yes1'), t('cof.priv.yes2'), t('cof.priv.yes3')])}
      {col(<Eye aria-hidden className="size-4 text-fg-3" />, t('cof.priv.no'), [t('cof.priv.no1'), t('cof.priv.no2'), t('cof.priv.no3')])}
    </section>
  );
}
