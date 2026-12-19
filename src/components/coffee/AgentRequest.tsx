import { BadgeCheck, Bot, ChevronDown, Lock } from 'lucide-react';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { networkLabel, payFingerprint, type CoffeePage as Page } from '@shared/anomapay';
import { decodeTipRequest, refText, replyLine, tipRequestPage, type TipRequest } from '@shared/agenttip';
import { LOCALE_META } from '@shared/i18n/locales';
import { CopyControl, Fingerprint } from '@/components/ui';
import { lookupCoffeeEns, type EnsLookup } from '@/lib/coffee-links';
import { groupAmount } from '@/lib/coffee';
import { recordSettled, requestView, type KeyValue } from '@/lib/agentTip';
import { pairedKeys, pairedSigner, unpairKey, type PairedKey } from '@/lib/agentPair';
import { useDisclosure } from '@/lib/disclosure';
import { cx } from '@/lib/cx';
import { useI18n } from '@/i18n/context';
import { lazyT, type LazyT } from '@/i18n/lazy';
import { agentTipMessages } from '@/i18n/lazy/agenttip';
import { Notice, Reveal } from './Disclosure';
import { PairedList } from './PairedList';
import { Tip } from './Tip';

/**
 * A tip request link's page (/coffee#<version 3 payload>, shared/agenttip.ts): what an AI agent
 * hands a person who should tip someone. Its own chunk, loaded only for such a link.
 *
 * What it adds to the tip page, and why:
 * - the banner leads with "This link says an AI agent made it. Anyone can make such a link." The
 *   link can't prove who made it, so the page never claims more; the agent's label and the reason
 *   are folded away below the fingerprint as the link's words, never "requested by";
 * - pay controls only for an address that hashes to the link's `h` (an ENS name is looked up again
 *   and refused if it now points elsewhere); the fingerprint shown is computed from that address;
 * - one locked amount; the first time this browser pays a recipient, and when it already paid this
 *   request, a tick before any way to pay appears;
 * - once expired, a notice and the creator's normal tip page;
 * - after a settled wallet payment, the line to paste back to the agent;
 * - a link signed by a key the person paired on this browser (lib/agentPair.ts) gets the paired
 *   title with the name the person typed; nothing else changes, the fingerprint and the ticks stay.
 *   The paired keys are listed with a remove button on every request page.
 * No new network call: the ENS lookup is the ENS link's own (integrations/link-api/coffee.ts).
 */

type At = LazyT<(typeof agentTipMessages)['en']>;

const store = (): KeyValue | null => {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
};
const nowSeconds = () => Math.floor(Date.now() / 1000);
const symbolOf = (token: string) => (token.split(':')[1] ?? token).toUpperCase();

export default function AgentRequestPage({ payload, walletPay }: { payload: string; walletPay: boolean }) {
  const { t, locale } = useI18n();
  const at = useMemo(() => lazyT(agentTipMessages, locale), [locale]);
  const req = useMemo(() => decodeTipRequest(payload), [payload]);
  const [lookup, setLookup] = useState<{ name: string; result: EnsLookup } | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [now, setNow] = useState(nowSeconds);
  const ens = req?.kind === 'ens' ? req.ens : null;

  useEffect(() => {
    if (!ens) return;
    const ac = new AbortController();
    lookupCoffeeEns(ens, ac.signal).then((result) => setLookup({ name: ens, result }), () => {});
    return () => ac.abort();
  }, [ens, attempt]);

  // The request turns into the normal tip page at its expiry, without a reload.
  useEffect(() => {
    if (!req) return;
    const ms = (req.intent.expires - nowSeconds()) * 1000;
    if (ms <= 0 || ms > 2 ** 31 - 1) return;
    const timer = setTimeout(() => setNow(nowSeconds()), ms + 500);
    return () => clearTimeout(timer);
  }, [req]);

  const result = lookup?.name === ens ? lookup.result : null;
  const address = req?.kind === 'address' ? req.page.to : result?.kind === 'ok' ? result.answer.address : null;
  const page = req && address ? tipRequestPage(req, address) : null;

  useEffect(() => {
    document.title = page ? t('cof.p.docTitle', { name: page.name }) : t('cof.title');
  }, [page, t]);

  const wrap = (children: ReactNode) => <div className="gutter mx-auto max-w-[560px] pt-10">{children}</div>;
  const make = <div className="mt-4"><Link to="/labs/coffee" className="cbtn cbtn-ink">{t('cof.shell.make')}</Link></div>;
  const incomplete = wrap(<Notice tone="info" title={t('cof.p.incompleteTitle')}>{t('cof.p.incomplete')}<p className="mt-3">{t('cof.p.incompleteWhat')}</p>{make}</Notice>);

  if (!req) return incomplete;
  if (ens && !result) return wrap(<p role="status" className="text-[15px] leading-[22px] text-fg-2">{t('cof.ens.loading', { name: ens })}</p>);
  if (ens && result?.kind === 'unavailable') {
    return wrap(
      <Notice tone="info" title={t('cof.ens.downTitle', { name: ens })}>
        {t('cof.ens.down')}
        <div className="mt-4"><button type="button" onClick={() => { setLookup(null); setAttempt((n) => n + 1); }} className="cbtn cbtn-line">{t('cof.ens.retry')}</button></div>
      </Notice>,
    );
  }
  if (ens && result?.kind !== 'ok') return wrap(<Notice tone="info" title={t('cof.ens.noneTitle', { name: ens })}>{t('cof.ens.none')}{make}</Notice>);
  if (!address || !page) return incomplete;

  const view = requestView(req, address, now, store());
  if (view.kind === 'stop') {
    if (view.why === 'too_far') return incomplete;
    return wrap(
      <Notice tone="error" role="alert" title={ens ? at('cof.agent.ensChangedTitle', { name: ens }) : at('cof.agent.hashMismatchTitle')}>
        {ens ? at('cof.agent.ensChanged') : at('cof.agent.hashMismatch')}
      </Notice>,
    );
  }
  if (view.kind === 'expired') {
    // The creator's normal tip page: the amount is a suggestion again, and no banner claims an agent.
    return (
      <>
        <div className="gutter mx-auto max-w-[560px] pt-6 @5xl:max-w-[1040px]">
          <Notice tone="info" title={at('cof.agent.expiredTitle')}>
            {at('cof.agent.expired')} {at('cof.agent.expiredFallback', { name: page.name })}
          </Notice>
        </div>
        <Tip page={page} walletPay={walletPay} ens={ens ?? undefined} />
      </>
    );
  }
  return <Request req={req} page={page} view={view} at={at} ens={ens} walletPay={walletPay} locale={LOCALE_META[locale].intl} />;
}

function Request({ req, page, view, at, ens, walletPay, locale }: { req: TipRequest; page: Page; view: Extract<ReturnType<typeof requestView>, { kind: 'ok' }>; at: At; ens: string | null; walletPay: boolean; locale: string }) {
  const [ticked, setTicked] = useState<Record<string, boolean>>({});
  const [settled, setSettled] = useState<{ requestId: string | null } | null>(null);
  const [keys, setKeys] = useState<PairedKey[]>(() => pairedKeys(store()));
  const [signer, setSigner] = useState<{ keys: PairedKey[]; key: PairedKey | null } | null>(null);
  // Only a key the person paired here counts; a signature from any other key reads as unverified.
  useEffect(() => {
    let live = true;
    pairedSigner(req, keys).then((key) => live && setSigner({ keys, key }), () => {});
    return () => { live = false; };
  }, [req, keys]);
  const paired = signer?.keys === keys ? signer.key : null;
  const unpair = (key: string) => {
    unpairKey(store(), key);
    setKeys(pairedKeys(store()));
  };
  const open = view.confirms.every((c) => ticked[c]);
  const fp = payFingerprint(page.to)!;
  const when = (unix: number) => new Date(unix * 1000).toLocaleString(locale, { dateStyle: 'medium', timeStyle: 'short' });

  const onSettled = (requestId: string | null) => {
    recordSettled(store(), req.intent.h, req.intent.ref, Date.now());
    setSettled({ requestId });
  };

  const gate = open ? undefined : (
    <div className="space-y-3">
      {view.confirms.map((c) => (
        <label key={c} className="grid min-h-11 cursor-pointer grid-cols-[20px_minmax(0,1fr)] items-start gap-x-3 rounded-lg border border-field-line bg-surface p-3 text-[15px] leading-[22px] text-fg transition has-[:checked]:border-fg">
          <input type="checkbox" className="mt-px size-5 accent-[var(--fg)]" checked={!!ticked[c]} onChange={(e) => setTicked({ ...ticked, [c]: e.target.checked })} />
          <span className="min-w-0">{c === 'firstTime' ? at('cof.agent.firstTimeConfirm') : at('cof.agent.payAgain')}</span>
        </label>
      ))}
      <p className="text-[13px] leading-5 text-fg-2">{at('cof.agent.confirmToPay')}</p>
    </div>
  );

  const reply = settled && (
    <section className="space-y-3 rounded-xl border border-slip-line bg-surface p-5 shadow-card" aria-live="polite">
      <p className="text-[15px] font-semibold leading-[22px] text-fg">{at('cof.agent.reply')}</p>
      <code className="mono block select-all break-all rounded-lg bg-surface-2 p-3 text-[14px] leading-5 text-fg">{replyLine(req.intent.ref, settled.requestId)}</code>
      <CopyControl text={replyLine(req.intent.ref, settled.requestId)} what={at('cof.agent.replyWhat')} label={at('cof.agent.copyReply')} />
    </section>
  );

  return (
    <Tip
      page={page}
      walletPay={walletPay}
      ens={ens ?? undefined}
      locked
      banner={<AgentBanner req={req} page={page} head={fp.head} tail={fp.tail} view={view} at={at} when={when} paired={paired} keys={keys} onUnpair={unpair} />}
      gate={gate}
      settleTag={`${req.intent.h}:${req.intent.ref}`}
      onWalletSettled={onSettled}
      after={reply}
    />
  );
}

/** The banner, in the order the design fixes: title, warnings, amount, fingerprint, the link's words (folded), recipient, expiry. */
function AgentBanner({ req, page, head, tail, view, at, when, paired, keys, onUnpair }: { req: TipRequest; page: Page; head: string; tail: string; view: Extract<ReturnType<typeof requestView>, { kind: 'ok' }>; at: At; when: (unix: number) => string; paired: PairedKey | null; keys: PairedKey[]; onUnpair: (key: string) => void }) {
  const words = useDisclosure();
  const symbol = symbolOf(page.token);
  const network = networkLabel(page.token.split(':')[0]);
  const { label, reason } = req.intent;
  const row = 'grid gap-1 py-3 first:pt-0';
  const cap = 'text-[13px] font-medium leading-5 text-fg-3';
  return (
    <section aria-labelledby="agent-request-title" data-agent-request>
      <h2 id="agent-request-title" className="flex items-start gap-2.5 text-[16px] font-semibold leading-[24px] text-fg" data-paired={paired ? '' : undefined}>
        {paired ? <BadgeCheck aria-hidden className="mt-0.5 size-5 shrink-0 text-good-fg" /> : <Bot aria-hidden className="mt-0.5 size-5 shrink-0 text-fg-2" />}
        <span className="min-w-0 break-words">{paired ? at('cof.agent.titlePaired', { date: when(Math.floor(paired.pairedAt / 1000)), label: paired.label }) : at('cof.agent.titleUnverified')}</span>
      </h2>
      {paired && <p className="mt-1.5 pl-[30px] text-[14px] leading-[21px] text-fg-2">{at('cof.agent.pairedNote')}</p>}
      <div className="mt-3 space-y-3">
        {view.firstTime && <Notice tone="warning" role="note" title={at('cof.agent.firstTime')}>{at('cof.agent.firstTimeBody')}</Notice>}
        {view.paidAt !== null && <Notice tone="info" role="note">{at('cof.agent.alreadyPaid', { date: when(Math.floor(view.paidAt / 1000)) })}</Notice>}
      </div>
      <dl className="mt-4 divide-y divide-line">
        <div className={row}>
          <dt className={cap}>{at('cof.agent.amount')}</dt>
          <dd className="flex flex-wrap items-baseline gap-x-2">
            <span className="num text-[28px] font-semibold leading-[34px] text-fg">{groupAmount(page.amounts[0])} {symbol}</span>
            <span className="inline-flex items-center gap-1 text-[13px] leading-5 text-fg-3"><Lock aria-hidden className="size-3.5" /> {network}</span>
          </dd>
        </div>
        <div className={row}>
          <dt className={cap}>{at('cof.agent.fingerprint')}</dt>
          <dd>
            <Fingerprint head={head} tail={tail} />
            <button {...words.button} className="clink mt-2 inline-flex min-h-9 items-center gap-1 text-[13px] leading-5 text-fg-2">
              {at('cof.agent.linkSays')} <ChevronDown aria-hidden className={cx('size-3.5 transition-transform', words.open && 'rotate-180')} />
            </button>
            <Reveal {...words.panel} className="pt-1">
              <div className="space-y-1 rounded-lg bg-surface-2 p-3 text-[14px] leading-[21px] text-fg-2">
                {label && <p className="break-words">{at('cof.agent.label', { label })}</p>}
                {reason && <p className="break-words">{at('cof.agent.reason', { reason })}</p>}
                {!label && !reason && <p>{at('cof.agent.noWords')}</p>}
                <p className="text-[12.5px] leading-5 text-fg-3">{at('cof.agent.linkWords')}</p>
              </div>
            </Reveal>
          </dd>
        </div>
        <div className={row}>
          <dt className={cap}>{at('cof.agent.recipient')}</dt>
          <dd className="break-words text-[15px] leading-[22px] text-fg">{at('cof.agent.asNamed', { name: page.name })}</dd>
        </div>
        <div className={row}>
          <dt className={cap}>{at('cof.agent.expires')}</dt>
          <dd className="text-[15px] leading-[22px] text-fg">{when(req.intent.expires)}</dd>
        </div>
      </dl>
      <p className="mt-3 text-[14px] leading-[21px] text-fg-2">{at('cof.agent.neverAsks')}</p>
      <p className="mono mt-2 text-[12.5px] leading-5 text-fg-3">{at('cof.agent.ref', { ref: refText(req.intent.ref) })}</p>
      {keys.length > 0 && <PairedList keys={keys} at={at} when={when} onRemove={onUnpair} className="mt-4 border-t border-line pt-4" />}
    </section>
  );
}
