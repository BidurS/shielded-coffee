import { Check, ExternalLink, Eye, FlaskConical, Loader2, Lock, Wallet, WalletCards } from 'lucide-react';
import { useEffect, useId, useMemo, useReducer, useRef, useState, type ReactNode } from 'react';
import type { CoffeePage } from '@shared/anomapay';
import {
  checkConfig, creatorRefs, MAX_TIP, PERMIT2, PERMIT_SECONDS, pendingState, pinsFor, readPending, screeningRejection, settlementPaused, tipAmount,
  TipCheckError, waitEnds, wireBody, writePending, type PendingTip, type TipPins, type WireParameters,
} from '@shared/walletpay';
import { Notice, Reveal } from '@/components/coffee/Disclosure';
import { Fingerprint } from '@/components/ui';
import {
  allowanceOf, approveExact, assertAdapterLive, balanceOf, chainIdOf, connect, fetchConfig, injectedWallet, messageOf, sendTip, submitTip, switchChain, TipSendError, WalletError, watchTip,
} from '@/lib/walletPay/wallet';
import { useDisclosure } from '@/lib/disclosure';
import { useT } from '@/i18n/context';

/**
 * Pay with your wallet (beta): the tip page's second way to pay, below "Open in AnomaPay", which
 * stays the default. Shown only while switched on (shared/walletpay.ts WALLET_PAY_ENABLED, or
 * ?walletpay=1). The AnomaPay SDK and its WebAssembly load on the first click, not with the page.
 *
 * Steps: the supporter ticks that the fingerprint matches what the creator published; then
 * connect → right chain → AnomaPay's settings checked against the pins → the Protocol Adapter read
 * through the wallet (not paused, its verifier not paused; fail closed) → balance → the SDK loaded
 * and the action built for the creator's Pay Address (checked against references computed without
 * the SDK) → an exact Permit2 approval if the allowance is short → review → one Permit2 signature
 * (locked in localStorage first, wallet.ts sendTip) → AnomaPay → its answer.
 */

type Sdk = typeof import('@/lib/walletPay/walletPaySdk');
type Prepared = { wallet: string; network: string; units: bigint; draft: ReturnType<Sdk['draftTip']>; deadline: number; nonce: Uint8Array };
type Phase =
  | { k: 'idle' }
  | { k: 'busy'; step: 'connect' | 'chain' | 'config' | 'approve' | 'build' | 'sign' | 'submit' | 'watch'; status?: string }
  | { k: 'review'; prep: Prepared }
  | { k: 'done'; txHash: string | null }
  /** `wallet`: a signature (or an accepted request) exists, so the page points at the wallet's transfers on the explorer */
  | { k: 'error'; text: string; wallet?: string };

const store = (): Storage | null => {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
};
const now = () => Math.floor(Date.now() / 1000);
const time = (unix: number) => new Date(unix * 1000).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

export default function CoffeeWalletPay({ page, address, head, tail, amount }: { page: CoffeePage; address: string; head: string; tail: string; amount: string }) {
  const t = useT();
  const id = useId();
  const [checked, setChecked] = useState(false);
  const [ackUnknown, setAckUnknown] = useState(false);
  const [phase, setPhase] = useState<Phase>({ k: 'idle' });
  const [pending, setPending] = useState<PendingTip | null>(() => {
    const s = store();
    return s ? readPending(s) : null;
  });
  const [, rerender] = useReducer((n: number) => n + 1, 0);
  const abort = useRef<AbortController | null>(null);
  const reviewHeading = useRef<HTMLHeadingElement | null>(null);
  const why = useDisclosure();
  useEffect(() => () => abort.current?.abort(), []);
  // A review is for one amount: another choice on the page sends it back to the start.
  const [reviewed, setReviewed] = useState(amount);
  if (reviewed !== amount) {
    setReviewed(amount);
    if (phase.k === 'review') setPhase({ k: 'idle' });
  }

  const pinned = useMemo(() => pinsFor(page.token), [page.token]);
  const pins: TipPins | null = pinned.ok ? pinned.pins : null;
  const symbol = (page.token.split(':')[1] ?? '').toUpperCase();
  const chain = pins?.chain.name ?? '';
  const amt = pins ? tipAmount(page, amount, pins.token.decimals) : null;
  const lock = pendingState(pending, now());
  const busy = phase.k === 'busy';
  const unknownLast = pending?.status === 'unknown';

  // A 'wait' lock lifts at a set time: render again then, so the panel does not keep saying "wait".
  useEffect(() => {
    if (lock !== 'wait' || !pending) return;
    const ms = Math.max(0, (waitEnds(pending) - now()) * 1000);
    const timer = setTimeout(rerender, Math.min(ms, 2 ** 31 - 1));
    return () => clearTimeout(timer);
  }, [lock, pending]);
  // The review appears in place of the busy line: move focus to it so a screen reader says so.
  useEffect(() => {
    if (phase.k === 'review') reviewHeading.current?.focus();
  }, [phase.k]);

  const save = (p: PendingTip) => {
    const s = store();
    if (s) writePending(s, p);
    setPending(p);
  };
  const reload = () => {
    const s = store();
    setPending(s ? readPending(s) : null);
  };

  /** Why it stopped, said without claiming anything about a signature (the callers add that). */
  const reason = (e: unknown): string => {
    if (e instanceof WalletError) {
      if (e.code === 'rejected') return t('cof.w.err.rejected');
      if (e.code === 'wrongChain') return t('cof.w.err.wrongChain', { chain });
      if (e.code === 'unknownChain') return t('cof.w.err.unknownChain', { chain });
      if (e.code === 'walletBusy') return t('cof.w.err.walletBusy');
      if (e.code === 'blocked') return t('cof.w.why.blocked');
      if (e.code === 'unreachable') return t('cof.w.why.unreachable');
      if (e.code === 'noWallet') return t('cof.w.noWallet');
      if (e.code === 'short') return t('cof.w.err.short', { amount, symbol, chain });
      if (e.code === 'locked') return t('cof.w.err.locked');
      if (e.code === 'timeout') return t('cof.w.err.timeout');
      if (e.code === 'paused') return t('cof.w.why.paused');
      if (e.code === 'adapterUnreadable') return t('cof.w.why.adapterUnreadable');
      // The settlement contract refused the proof (its verifier changed or is paused, or it is paused).
      if (e.code === 'refused' && settlementPaused(e.message)) return t('cof.w.why.paused');
      // AnomaPay's server refused the paying wallet at its address screening: its words, said to be its check.
      if (e.code === 'refused' && screeningRejection(e.message)) return t('cof.w.err.screened', { error: e.message.replace(/^refused: /, '').slice(0, 200) });
      return t('cof.w.err.other', { error: e.message.slice(0, 200) });
    }
    if (e instanceof TipCheckError) return t('cof.w.err.check', { reason: e.code });
    return t('cof.w.err.other', { error: messageOf(e).slice(0, 200) });
  };
  /** Before any signature exists. */
  const unsigned = (e: unknown): string => {
    if (e instanceof WalletError && (e.code === 'paused' || (e.code === 'refused' && settlementPaused(e.message)))) return t('cof.w.err.paused');
    if (e instanceof WalletError && e.code === 'adapterUnreadable') return t('cof.w.err.adapterUnreadable');
    if (e instanceof WalletError && (e.code === 'blocked' || e.code === 'unreachable')) return `${reason(e)} ${t('cof.w.err.nothingSigned')}`;
    return reason(e);
  };
  /**
   * At the signature, before one exists: prepare may already have made the exact Permit2 approval, so a
   * pause or a failed adapter read found here says only that nothing was signed, never "nothing approved".
   */
  const unsignedAtSign = (e: unknown): string =>
    e instanceof WalletError && (e.code === 'paused' || e.code === 'adapterUnreadable') ? `${reason(e)} ${t('cof.w.err.nothingSigned')}` : unsigned(e);
  /** After the wallet signed: the signature may still be used until its deadline, whatever went wrong here. */
  const signedError = (e: unknown, deadline: number, wallet: string): Phase => ({ k: 'error', text: t('cof.w.err.signed', { reason: reason(e), time: time(deadline) }), wallet });

  /** Everything up to the review: nothing here can move tokens but the exact approval the wallet shows. */
  async function prepare() {
    if (!pins || !amt?.ok || !checked || lock !== 'free' || (unknownLast && !ackUnknown)) return;
    const w = injectedWallet();
    if (!w) return setPhase({ k: 'error', text: t('cof.w.noWallet') });
    abort.current?.abort();
    const ctl = (abort.current = new AbortController());
    try {
      setPhase({ k: 'busy', step: 'connect' });
      const wallet = await connect(w);
      if ((await chainIdOf(w)) !== pins.chain.chainId) {
        setPhase({ k: 'busy', step: 'chain' });
        await switchChain(w, pins.chain.chainId);
      }
      setPhase({ k: 'busy', step: 'config' });
      const cfg = checkConfig(await fetchConfig(), pins);
      if (!cfg.ok) return setPhase({ k: 'error', text: t('cof.w.err.config', { reason: cfg.reason }) });
      // Before the approval and the signature: the adapter and its verifier, read through the wallet.
      await assertAdapterLive(w, pins.chain.protocolAdapter);
      if ((await balanceOf(w, pins.token.address, wallet)) < amt.units) throw new WalletError('short');
      // The SDK, its WebAssembly and the checked action come before the approval, so a failure here costs no gas.
      setPhase({ k: 'busy', step: 'build' });
      const sdk: Sdk = await import('@/lib/walletPay/walletPaySdk');
      await sdk.loadSdk();
      const logic = await sdk.transferLogic(pins);
      // `address` is the page's one checked Pay Address (tipTarget), the one the fingerprint shows.
      const refs = await creatorRefs(address, pins.chain.forwarder, pins.token.address);
      const draft = sdk.draftTip(logic, { pins, payAddress: address, wallet, units: amt.units, refs });
      if ((await allowanceOf(w, pins.token.address, wallet, PERMIT2)) < amt.units) {
        setPhase({ k: 'busy', step: 'approve' });
        await approveExact(w, { token: pins.token.address, owner: wallet, spender: PERMIT2, units: amt.units, decimals: pins.token.decimals, signal: ctl.signal });
      }
      if (ctl.signal.aborted) return;
      setPhase({ k: 'review', prep: { wallet, network: cfg.network, units: amt.units, draft, deadline: now() + PERMIT_SECONDS, nonce: crypto.getRandomValues(new Uint8Array(32)) } });
    } catch (e) {
      if (!ctl.signal.aborted) setPhase({ k: 'error', text: unsigned(e) });
    }
  }

  /** The one signature, then AnomaPay (wallet.ts sendTip writes the lock before the wallet is asked). */
  async function signAndSend(prep: Prepared) {
    // A review is for one amount, and stale after five minutes (its deadline was set when it opened).
    if (!pins || !amt?.ok || amt.units !== prep.units || prep.deadline - now() < PERMIT_SECONDS - 300) return setPhase({ k: 'error', text: t('cof.w.err.stale') });
    const s = store();
    if (!s) return setPhase({ k: 'error', text: t('cof.w.err.storage') });
    const w = injectedWallet();
    if (!w) return setPhase({ k: 'error', text: t('cof.w.noWallet') });
    const ctl = (abort.current = new AbortController());
    let record: PendingTip;
    try {
      record = await sendTip(
        { w, store: s, now, submit: submitTip, onStep: (step) => setPhase({ k: 'busy', step }) },
        { pins, token: page.token, tip: { wallet: prep.wallet, network: prep.network, units: prep.units, deadline: prep.deadline, nonce: prep.nonce, root: prep.draft.root, finish: (permit) => wireBody(prep.draft.finish(permit) as unknown as WireParameters) } },
      );
    } catch (e) {
      reload();
      if (ctl.signal.aborted) return;
      const inner = e instanceof TipSendError ? e.inner : e;
      return setPhase(e instanceof TipSendError && e.signed ? signedError(inner, prep.deadline, prep.wallet) : { k: 'error', text: unsignedAtSign(inner) });
    }
    setPending(record);
    try {
      await follow(record, ctl.signal);
    } catch (e) {
      if (!ctl.signal.aborted) setPhase(signedError(e, record.deadline, record.wallet));
    }
  }

  async function follow(record: PendingTip, signal: AbortSignal) {
    if (!record.requestId) return;
    setPhase({ k: 'busy', step: 'watch' });
    const r = await watchTip(record.requestId, { deadline: record.deadline, now, onStatus: (status) => setPhase({ k: 'busy', step: 'watch', status }), signal });
    if (r.state === 'completed') {
      save({ ...record, status: 'completed', txHash: r.txHash ?? undefined });
      setPhase({ k: 'done', txHash: r.txHash });
    } else if (r.state === 'failed') {
      save({ ...record, status: 'failed' });
      // AnomaPay's address screening is its own check on its server: its message as is, with the request id for its support.
      const text = screeningRejection(r.error)
        ? t('cof.w.screened', { error: r.error, id: record.requestId })
        : settlementPaused(r.error) ? t('cof.w.failedPaused') : t('cof.w.failed', { error: r.error });
      setPhase({ k: 'error', text, wallet: record.wallet });
    } else if (r.state === 'lost') {
      save({ ...record, status: 'unknown' });
      setAckUnknown(false);
      // The panel's own notice (cof.w.lost, with the explorer link and an acknowledgement) says it.
      setPhase({ k: 'idle' });
    }
  }

  function resume() {
    if (!pending?.requestId) return;
    abort.current?.abort();
    const ctl = (abort.current = new AbortController());
    const record = pending;
    follow(record, ctl.signal).catch((e) => !ctl.signal.aborted && setPhase(signedError(e, record.deadline, record.wallet)));
  }

  const explorer = pins?.chain.explorer ?? 'https://bscscan.com';
  const txUrl = (hash: string) => `${explorer}/tx/${hash}`;
  const walletUrl = (wallet: string) => `${explorer}/address/${wallet}#tokentxns`;
  const walletLink = (wallet: string) => <ExtLink href={walletUrl(wallet)}>{t('cof.w.walletLink')}</ExtLink>;
  const stepText = (p: Extract<Phase, { k: 'busy' }>): string => {
    switch (p.step) {
      case 'approve': return t('cof.w.step.approve', { amount, symbol });
      case 'chain': return t('cof.w.step.chain', { chain });
      case 'watch': return t('cof.w.step.watch', { status: p.status ?? '…' });
      case 'connect': return t('cof.w.step.connect');
      case 'config': return t('cof.w.step.config');
      case 'build': return t('cof.w.step.build');
      case 'sign': return t('cof.w.step.sign');
      case 'submit': return t('cof.w.step.submit');
    }
  };
  const net = chain || page.token;

  return (
    <section aria-labelledby={`${id}-title`} className="slip-container min-w-0 rounded-xl border border-slip-line bg-surface shadow-card">
      <div className="divide-y divide-line">
        <div className="space-y-4 px-5 py-4 @min-[640px]:p-6">
          <div className="grid grid-cols-[40px_minmax(0,1fr)] items-center gap-x-4">
            <span aria-hidden className="inline-grid size-10 place-items-center rounded-lg bg-surface-2 text-fg">
              <Wallet className="size-5" />
            </span>
            <div className="flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-1">
              <h2 id={`${id}-title`} tabIndex={-1} data-coffee-wallet-heading className="scroll-mt-4 text-[17px] font-semibold leading-6 text-fg outline-none">{t('cof.w.title')}</h2>
              <span className="inline-flex items-center rounded-full border border-[color-mix(in_oklab,var(--warning)_55%,transparent)] bg-warning-soft px-2 text-[13px] font-medium leading-6 text-warning-fg">{t('cof.w.beta')}</span>
            </div>
          </div>
          <ul className="space-y-2.5">
            <Fact icon={<WalletCards className="size-[18px] text-fg-2" />}>{t('cof.w.f.account', { chain: net })}</Fact>
            <Fact icon={<Lock className="size-[18px] text-good-fg" />}>{t('cof.w.f.private', { name: page.name })}</Fact>
            <Fact icon={<Eye className="size-[18px] text-fg-3" />}>{t('cof.w.f.public', { chain: net })}</Fact>
            <Fact icon={<FlaskConical className="size-[18px] text-warning-fg" />}>{t('cof.w.f.beta', { max: MAX_TIP, symbol })}</Fact>
          </ul>
          <p className="text-[13px] leading-5 text-fg-2">{t('cof.w.lead')}</p>
          <Notice tone="warning" role="note" title={t('cof.w.riskTitle')}>
            {t('cof.w.risk')}{' '}
            <button {...why.button} className="clink">{t('cof.p.why')}</button>
            <Reveal {...why.panel} className="pt-2">
              <p>{t('cof.w.riskWhy')}</p>
            </Reveal>
          </Notice>
        </div>

        <div className="space-y-4 px-5 py-4 @min-[640px]:p-6">
          {!pinned.ok ? (
            <Notice tone="info">{pinned.reason === 'notEnabled' ? t('cof.w.notEnabled', { token: page.token }) : t('cof.w.unsupported', { token: page.token })}</Notice>
          ) : lock === 'resume' ? (
            <Notice tone="warning">
              <div className="space-y-2">
                <p>{t('cof.w.resume')}</p>
                {(phase.k === 'idle' || phase.k === 'error') && <button type="button" onClick={resume} className="cbtn cbtn-line">{t('cof.w.resumeBtn')}</button>}
                {pending && <div>{walletLink(pending.wallet)}</div>}
              </div>
            </Notice>
          ) : lock === 'wait' && pending ? (
            <Notice tone="info">{t('cof.w.wait', { time: time(pending.deadline) })}</Notice>
          ) : !amt?.ok ? (
            <Notice tone="info">{amt?.reason === 'overCap' ? t('cof.w.overCap', { max: MAX_TIP, symbol }) : t('cof.w.notOffered', { name: page.name })}</Notice>
          ) : (
            <>
              {unknownLast && pending && (
                <div className="space-y-2 rounded-lg border border-[color-mix(in_oklab,var(--warning)_55%,transparent)] bg-warning-soft p-3.5 text-[13px] leading-5 text-fg">
                  <p>{t('cof.w.lost')}</p>
                  <div>{walletLink(pending.wallet)}</div>
                  <CheckRow checked={ackUnknown} disabled={busy || phase.k === 'review'} onChange={setAckUnknown}>{t('cof.w.unknownAck')}</CheckRow>
                </div>
              )}
              <div>
                <h3 className="text-[15px] font-semibold leading-[22px] text-fg">{t('cof.w.checkTitle')}</h3>
                <p className="mt-1 text-[15px] leading-[22px] text-fg-2">{t('cof.w.checkLead', { name: page.name })}</p>
                <div id={`${id}-fp`} className="mt-3">
                  <Fingerprint head={head} tail={tail} />
                </div>
              </div>
              <CheckRow checked={checked} disabled={busy || phase.k === 'review'} onChange={setChecked} describedBy={`${id}-fp`}>{t('cof.w.confirm', { name: page.name })}</CheckRow>
              {(phase.k === 'idle' || phase.k === 'error') && (
                <button type="button" disabled={!checked || (unknownLast && !ackUnknown)} onClick={() => void prepare()} className="cbtn cbtn-ink w-full">
                  <Wallet aria-hidden className="size-[18px] shrink-0" /> {t('cof.w.connect', { amount, symbol })}
                </button>
              )}
            </>
          )}

          {phase.k === 'busy' && (
            <p role="status" aria-live="polite" className="grid grid-cols-[18px_minmax(0,1fr)] gap-x-3 rounded-lg bg-surface-2 p-3.5 text-[15px] leading-[22px] text-fg">
              <Loader2 aria-hidden className="mt-0.5 size-[18px] animate-spin text-fg-2" /> <span className="min-w-0">{stepText(phase)}</span>
            </p>
          )}
          {phase.k === 'review' && pins && (
            <div role="region" aria-labelledby={`${id}-review`} className="rise rounded-lg border border-field-line bg-surface">
              <h3 id={`${id}-review`} ref={reviewHeading} tabIndex={-1} className="px-4 pt-4 text-[17px] font-semibold leading-6 text-fg outline-none">{t('cof.w.review')}</h3>
              <ul className="mt-2 divide-y divide-line px-4 text-[15px] leading-[22px] text-fg">
                <li className="py-2.5">{t('cof.w.reviewAmount', { amount, symbol, chain })}</li>
                <li className="py-2.5 [overflow-wrap:anywhere]">{t('cof.w.reviewTo', { head, tail })}</li>
                <li className="py-2.5 text-[13px] leading-5 text-fg-2 [overflow-wrap:anywhere]">{t('cof.w.reviewSign', { amount, symbol, spender: pins.chain.forwarder, time: time(phase.prep.deadline) })}</li>
                <li className="mono break-all py-2.5 text-[13px] leading-5 text-fg-3">root {phase.prep.draft.root}</li>
              </ul>
              <div className="grid gap-2 border-t border-line p-4">
                <button type="button" onClick={() => void signAndSend(phase.prep)} className="cbtn cbtn-pay">{t('cof.w.sign')}</button>
                <button type="button" onClick={() => setPhase({ k: 'idle' })} className="cbtn cbtn-ghost">{t('cof.w.cancel')}</button>
              </div>
            </div>
          )}
          {phase.k === 'done' && (
            <div role="status" className="grid grid-cols-[40px_minmax(0,1fr)] gap-x-4">
              <span aria-hidden className="inline-grid size-10 place-items-center rounded-lg bg-surface-2 text-good-fg"><Check className="size-5" /></span>
              <div className="min-w-0 space-y-1">
                <p className="text-[15px] font-semibold leading-[22px] text-fg">{t('cof.w.done', { name: page.name })}</p>
                {phase.txHash && (
                  <ExtLink href={txUrl(phase.txHash)}>
                    <span className="mono">{phase.txHash.slice(0, 10)}…{phase.txHash.slice(-8)}</span> {t('cof.w.tx')}
                  </ExtLink>
                )}
              </div>
            </div>
          )}
          {phase.k === 'error' && (
            <div className="space-y-2">
              <Notice tone="error" role="alert">{phase.text}</Notice>
              {phase.wallet && lock !== 'resume' && !unknownLast && <div>{walletLink(phase.wallet)}</div>}
            </div>
          )}
          {pending?.status === 'completed' && pending.txHash && phase.k !== 'done' && (
            <p className="text-[15px] leading-[22px] text-fg-2">
              {t('cof.w.last')}{' '}
              <a href={txUrl(pending.txHash)} target="_blank" rel="noopener noreferrer" className="clink mono">{pending.txHash.slice(0, 10)}…</a>
            </p>
          )}
        </div>
      </div>
    </section>
  );
}

/** One plain fact about wallet pay: an icon and a line of 15 px text. */
function Fact({ icon, children }: { icon: ReactNode; children: ReactNode }) {
  return (
    <li className="grid grid-cols-[18px_minmax(0,1fr)] gap-x-3 text-[15px] leading-[22px] text-fg">
      <span aria-hidden className="mt-0.5">{icon}</span>
      <span className="min-w-0">{children}</span>
    </li>
  );
}

/** A checkbox whose whole row is the target (44 px and up), drawn like the slip's fields. */
function CheckRow({ checked, disabled, onChange, describedBy, children }: { checked: boolean; disabled: boolean; onChange: (v: boolean) => void; describedBy?: string; children: ReactNode }) {
  return (
    <label className="grid min-h-11 cursor-pointer grid-cols-[20px_minmax(0,1fr)] items-start gap-x-3 rounded-lg border border-field-line bg-surface p-3 text-[15px] leading-[22px] text-fg transition has-[:checked]:border-fg has-[:disabled]:cursor-not-allowed has-[:disabled]:opacity-70">
      <input type="checkbox" className="mt-px size-5 accent-[var(--fg)]" checked={checked} disabled={disabled} aria-describedby={describedBy} onChange={(e) => onChange(e.target.checked)} />
      <span className="min-w-0">{children}</span>
    </label>
  );
}

/** An outside link (a new tab), 44 px tall where it stands alone. */
function ExtLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <a href={href} target="_blank" rel="noopener noreferrer" className="clink inline-flex min-h-11 items-center gap-1.5 text-[15px] leading-[22px]">
      {children} <ExternalLink aria-hidden className="size-4 shrink-0 opacity-70" />
    </a>
  );
}
