import { ExternalLink } from 'lucide-react';
import { useEffect, useRef } from 'react';
import { Fingerprint } from '@/components/ui';
import { announce } from '@/lib/announce';
import { useT } from '@/i18n/context';
import { Trans } from '@/i18n/Trans';
import { Notice } from './Disclosure';

/**
 * After Pay: "Continue in AnomaPay". Local state only (no storage, no network, nothing counted), so
 * a reload returns to the slip. The page never learns whether a payment happened, so there is no
 * receipt and no success mark: what it can still do is put the check in front of the payer once
 * more, ringed in the accent, at the moment it matters most.
 *
 * anomapay.app forgets the payment request when it has to ask for a sign-in, so a short note under
 * the lead says so and makes "Open AnomaPay again" (the same tipTarget link as Pay) the primary
 * action: after signing in, the payer comes back and the recipient and amount fill in again. Ink,
 * not cobalt: cobalt stays the slip's Pay. With wallet pay on the page (`onWallet`), the note also
 * points to it as the way to pay without an AnomaPay sign-in.
 */
export function HandOff({ name, amount, symbol, head, tail, payUrl, onChange, onWallet }: {
  name: string;
  amount: string;
  symbol: string;
  head: string;
  tail: string;
  payUrl: string;
  onChange: () => void;
  /** Wallet pay is shown below the slip: scroll to it and focus its heading. */
  onWallet?: () => void;
}) {
  const t = useT();
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    heading.current?.focus({ preventScroll: true });
    announce(t('cof.h.title'));
    // Phones: bring the hand-off's top into view (the slip may have been scrolled past).
    const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (matchMedia('(max-width: 1023px)').matches) heading.current?.closest('section')?.scrollIntoView({ block: 'start', behavior: reduce ? 'auto' : 'smooth' });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const rest = [
    [t('cof.h.s2'), t('cof.h.s2b')],
    [t('cof.h.s3'), t('cof.h.s3b')],
  ];
  return (
    <section aria-labelledby="cof-handoff" className="rise scroll-mt-4 p-5 @min-[640px]:p-6">
      <div className="grid grid-cols-[40px_minmax(0,1fr)] gap-x-4">
        <span aria-hidden className="inline-grid size-10 place-items-center rounded-lg bg-accent-tint text-accent">
          <ExternalLink className="size-5" />
        </span>
        <div className="min-w-0">
          <h2 ref={heading} id="cof-handoff" tabIndex={-1} className="text-[17px] font-semibold leading-6 text-fg outline-none">{t('cof.h.title')}</h2>
          <p className="mt-1 text-[15px] leading-[22px] text-fg-2">
            <Trans k="cof.h.lead" values={{ amount, symbol, name }} tags={{ b: (c) => <strong className="font-semibold text-fg">{c}</strong> }} />
          </p>
        </div>
      </div>
      <div className="mt-4">
        <Notice tone="info" role="note" title={t('cof.h.signinTitle')}>
          <p>{t('cof.h.signin')}</p>
          {onWallet && (
            <p className="mt-1.5">
              {t('cof.h.walletQ')}{' '}
              <button type="button" onClick={onWallet} className="clink text-left">{t('cof.h.walletGo')}</button>
            </p>
          )}
        </Notice>
      </div>
      <ol className="steps mt-6">
        <li>
          <span className="step-dot" data-now="true">1</span>
          <div className="min-w-0 pt-0.5">
            <div className="text-[15px] font-semibold leading-[22px] text-fg">{t('cof.h.s1')}</div>
            <p className="mt-0.5 text-[15px] leading-[22px] text-fg-2">{t('cof.h.s1b')}</p>
            <Fingerprint head={head} tail={tail} size="lg" tone="on" className="mt-3 -ml-10 @min-[480px]:ml-0" />
            <p className="mt-2 text-[13px] leading-5 text-fg-2">{t('cof.h.stop', { name })}</p>
          </div>
        </li>
        {rest.map(([title, body], i) => (
          <li key={i}>
            <span className="step-dot">{i + 2}</span>
            <div className="min-w-0 pt-0.5">
              <div className="text-[15px] font-semibold leading-[22px] text-fg">{title}</div>
              <p className="mt-0.5 text-[15px] leading-[22px] text-fg-2">{body}</p>
            </div>
          </li>
        ))}
      </ol>
      <div className="mt-6 flex flex-wrap items-center gap-2">
        <a href={payUrl} target="_blank" rel="noopener noreferrer" className="cbtn cbtn-ink" data-coffee-again>
          {t('cof.h.again')} <ExternalLink aria-hidden className="size-4 shrink-0 opacity-70" />
        </a>
        <button type="button" onClick={onChange} className="cbtn cbtn-ghost">{t('cof.h.change')}</button>
      </div>
    </section>
  );
}
