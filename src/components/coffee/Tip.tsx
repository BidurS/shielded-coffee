import { ExternalLink } from 'lucide-react';
import { lazy, Suspense, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { FALLBACK_TOKENS, networkLabel, tipTarget, type CoffeePage as Page } from '@shared/anomapay';
import { CopyControl } from '@/components/ui';
import { useAnomaPay, type AnomaPayReach } from '@/lib/anomapay';
import { amountProblem, defaultPick } from '@/lib/coffee';
import { useT } from '@/i18n/context';
import { AmountPicker, type Choice } from './AmountPicker';
import { CreatorHeader } from './CreatorHeader';
import { Notice } from './Disclosure';
import { HandOff } from './HandOff';
import { OtherWays } from './OtherWays';
import { PayButton, PayNeeds, SignInFirst } from './PayButton';
import { RecipientCheck } from './RecipientCheck';
import { StickyPayBar } from './StickyPayBar';
import { NextSteps, PrivacySplit } from './Steps';

const symbolOf = (token: string) => (token.split(':')[1] ?? token).toUpperCase();
const NO_REACH: AnomaPayReach = { state: 'ok', tokens: FALLBACK_TOKENS.map((x) => ({ ...x })) };

/** Pay with your wallet (beta): its own chunk, and the AnomaPay SDK a further one loaded on its first click. */
const CoffeeWalletPay = lazy(() => import('@/pages/CoffeeWalletPay'));

/**
 * The tip page: who it is for, then the slip (amount, the recipient check, Pay). Everything about
 * where the money goes (fingerprint, full address, copy, pay and send links) comes from one checked
 * address, tipTarget's: no second source. `preview` draws it inside the builder: no request to
 * AnomaPay, links inert, no sticky bar or hand-off. `walletPay` adds the wallet-pay beta below the
 * slip (never in the preview), built from the same checked address.
 *
 * A tip request link (components/coffee/AgentRequest.tsx) adds `banner` at the top of the slip and
 * `locked` (the one amount, no amount picker). While `gate` is set it stands in for every way to pay
 * (the Pay slot, the other ways, the sticky bar and the wallet panel) until the person confirms.
 * `onWalletSettled` hears that the wallet payment this page started for `settleTag` settled; `after` goes below the slip.
 */
export function Tip({ page, preview, onPreviewPay, placeholder, walletPay, ens, banner, locked, gate, settleTag, onWalletSettled, after }: {
  page: Page; preview?: boolean; onPreviewPay?: () => void; /** the builder's stand-in name, drawn faint */ placeholder?: boolean; walletPay?: boolean; /** an ENS name's page: the address came from this name's anomapay record */ ens?: string;
  banner?: ReactNode; locked?: boolean; gate?: ReactNode; /** which request a wallet payment is for (AgentRequest) */ settleTag?: string; onWalletSettled?: (requestId: string | null) => void; after?: ReactNode;
}) {
  const t = useT();
  const live = useAnomaPay(!preview);
  const reach = preview ? NO_REACH : live;
  const [choice, setChoice] = useState<Choice>(() => defaultPick(page.amounts.length));
  const [other, setOther] = useState('');
  const [otherShown, setOtherShown] = useState(false);
  const [handedOff, setHandedOff] = useState(false);
  const [slow, setSlow] = useState(false);
  const slot = useRef<HTMLDivElement>(null);
  const slip = useRef<HTMLDivElement>(null);
  const blockedHeading = useRef<HTMLHeadingElement>(null);
  const wallet = useRef<HTMLDivElement>(null);
  const amount = choice === 'other' ? other.trim() : page.amounts[choice] ?? page.amounts[0];
  const symbol = symbolOf(page.token);
  const network = networkLabel(page.token.split(':')[0]);
  const target = useMemo(() => tipTarget(page, amount), [page, amount]);
  const problem = choice === 'other' ? amountProblem(other) : null;
  const unknownToken = reach?.state === 'ok' && !reach.tokens.some((x) => x.id === page.token);
  const blocked = reach?.state === 'blocked';
  // "Checking AnomaPay…" only when the answer is slow: a quick answer never flashes a line.
  useEffect(() => {
    if (reach) return;
    const id = setTimeout(() => setSlow(true), 600);
    return () => clearTimeout(id);
  }, [reach]);
  if (!target) return null;

  const onPay = (e: React.MouseEvent<HTMLAnchorElement>) => {
    if (preview) {
      e.preventDefault();
      onPreviewPay?.();
      return;
    }
    // The browser opens AnomaPay first; the slip turns into the hand-off after.
    setTimeout(() => setHandedOff(true), 0);
  };
  const onDisabled = () => {
    setOtherShown(true);
    if (choice !== 'other') setChoice('other');
    requestAnimationFrame(() => slip.current?.querySelector<HTMLInputElement>('[data-coffee-other]')?.focus());
  };
  const changeAmount = () => {
    setHandedOff(false);
    requestAnimationFrame(() => slip.current?.querySelector<HTMLElement>('[role="radio"][aria-checked="true"]')?.focus());
  };
  const seeOptions = () => {
    slot.current?.scrollIntoView({ block: 'center', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
    blockedHeading.current?.focus({ preventScroll: true });
  };
  // The hand-off's "Pay with your wallet below": to the wallet panel's heading, which takes focus.
  const toWallet = () => {
    const h = wallet.current?.querySelector<HTMLElement>('[data-coffee-wallet-heading]');
    if (!h) return;
    h.scrollIntoView({ block: 'start', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
    h.focus({ preventScroll: true });
  };
  const pay = (ref?: React.Ref<HTMLAnchorElement>) => <PayButton href={problem ? null : target.payUrl} amount={amount} symbol={symbol} onPay={onPay} onDisabled={onDisabled} linkRef={ref} />;
  const pageUrl = typeof location === 'undefined' ? '' : location.href;
  const withWallet = !!walletPay && !preview && !gate;

  return (
    <div className="@container">
      <div className="gutter mx-auto grid max-w-[560px] gap-5 pb-6 pt-3 @min-[640px]:pt-8 @5xl:max-w-[1040px] @5xl:grid-cols-[minmax(0,1fr)_480px] @5xl:grid-rows-[auto_auto_1fr] @5xl:gap-x-14 @5xl:gap-y-10 @5xl:pt-16">
        <div className="min-w-0 @5xl:col-start-1 @5xl:row-start-1">
          <CreatorHeader name={page.name} note={page.note} placeholder={placeholder} heading={!preview} ens={ens} />
        </div>
        {/* The wallet panel is tall, so the column stops being sticky while it shows. */}
        <div className={`min-w-0 space-y-5 self-start @5xl:col-start-2 @5xl:row-span-3 @5xl:row-start-1 ${withWallet ? '' : '@5xl:sticky @5xl:top-6'}`}>
        <div ref={slip} className="slip-container min-w-0 rounded-xl border border-slip-line bg-surface shadow-card">
          {handedOff && target.payUrl ? (
            <HandOff name={page.name} amount={amount} symbol={symbol} head={target.head} tail={target.tail} payUrl={target.payUrl} onChange={changeAmount} onWallet={withWallet ? toWallet : undefined} />
          ) : (
            <div className="divide-y divide-line">
              {banner && <div className="px-5 py-4 @min-[640px]:p-6">{banner}</div>}
              {!locked && <div className="px-5 py-4 @min-[640px]:p-6">
                <AmountPicker amounts={page.amounts} symbol={symbol} network={network} choice={choice} onChoice={(c) => { setChoice(c); setOtherShown(false); }} other={other} onOther={setOther} problem={otherShown ? problem : null} onOtherBlur={() => setOtherShown(other.trim() !== '')} />
              </div>}
              <div className="px-5 py-4 @min-[640px]:p-6">
                <RecipientCheck name={page.name} head={target.head} tail={target.tail} address={target.address} />
              </div>
              <div ref={slot} className="space-y-3 px-5 py-4 @min-[640px]:p-6">
                {gate ? gate : blocked ? (
                  <Blocked name={page.name} address={target.address} payUrl={target.payUrl} headingRef={blockedHeading} inert={preview} />
                ) : (
                  <>
                    {unknownToken && <Notice tone="warning">{t('cof.p.unknownToken', { token: symbol, name: page.name })}</Notice>}
                    {pay()}
                    <PayNeeds unreachable={reach?.state === 'unreachable'} checking={!reach && slow} disabled={!!problem || !target.payUrl} inert={preview} />
                  </>
                )}
                {!gate && <OtherWays address={target.address} sendUrl={target.sendUrl} head={target.head} pageUrl={pageUrl} inert={preview} />}
              </div>
            </div>
          )}
        </div>
        {/* Below the slip, whose AnomaPay button stays the default: the same checked address, never a second source. */}
        {withWallet && (
          <div ref={wallet} className="scroll-mt-4">
            <Suspense fallback={null}>
              <CoffeeWalletPay page={page} address={target.address} head={target.head} tail={target.tail} amount={amount} settleTag={settleTag} onSettled={onWalletSettled} />
            </Suspense>
          </div>
        )}
        {after}
        </div>
        <div className="hidden min-w-0 @5xl:col-start-1 @5xl:row-start-2 @5xl:block">
          <NextSteps symbol={symbol} network={network} />
        </div>
        <div className="min-w-0 @5xl:col-start-1 @5xl:row-start-3">
          <PrivacySplit />
        </div>
      </div>
      {!preview && !handedOff && !gate && (
        <StickyPayBar slot={slot} head={target.head} tail={target.tail} blocked={blocked} onSeeOptions={seeOptions}>
          {pay()}
        </StickyPayBar>
      )}
    </div>
  );
}

/**
 * AnomaPay refused this region (HTTP 451): the Pay slot says so and offers what still works. Copy is
 * the ink primary (no money moves here), and the button stays, as a secondary, for a visitor whose
 * network differs from the one that was refused.
 */
function Blocked({ name, address, payUrl, headingRef, inert }: { name: string; address: string; payUrl: string | null; headingRef: React.Ref<HTMLHeadingElement>; inert?: boolean }) {
  const t = useT();
  return (
    <div className="space-y-3">
      <Notice tone="warning" icon="ban" title={t('cof.p.blockedTitle')} headingRef={headingRef}>{t('cof.p.blocked')}</Notice>
      <CopyControl text={address} what={t('cof.copyWhat.address')} label={t('cof.p.copyAddress')} variant="primary" className="min-h-[var(--pay-h)] w-full" />
      {payUrl && (
        <a href={payUrl} target="_blank" rel="noopener noreferrer" className="cbtn cbtn-line w-full">
          {t('cof.p.tryAnyway')} <ExternalLink aria-hidden className="size-4 shrink-0 opacity-70" />
        </a>
      )}
      <p className="text-center text-[13px] leading-5 text-fg-2">{t('cof.p.copyCheck', { name })}</p>
      {payUrl && <SignInFirst k="cof.p.signinAnyway" inert={inert} className="text-center text-[13px] leading-5 text-fg-2" />}
    </div>
  );
}
