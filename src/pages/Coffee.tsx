import { Check, ExternalLink, Lock, Minus, Plus, Send, TriangleAlert } from 'lucide-react';
import { lazy, Suspense, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Link, useLocation, useParams } from 'react-router-dom';
import {
  checkCoffeePage, COFFEE_NAME_MAX, COFFEE_NOTE_MAX, coffeeLinks, encodeCoffeePage, FALLBACK_TOKENS, isAmount,
  networkLabel, payAddressProblem, payFingerprint, readCoffeeHash, tipTarget, type CoffeePage as Page,
} from '@shared/anomapay';
import { walletPayRequested } from '@shared/walletpay';
import { COFFEE_ENS_NAME, coffeeEnsAmounts, coffeeEnsNameFits, coffeeEnsPage } from '@shared/coffee-links';
import { API_ELSEWHERE, lookupCoffeeEns, type EnsLookup } from '@/lib/coffee-links';
import { TIP_BOT, TIP_BOT_URL } from '@shared/tips';
import { CopyControl, Fingerprint, Segmented } from '@/components/ui';
import { BuilderStep, type StepState } from '@/components/coffee/BuilderStep';
import { Notice } from '@/components/coffee/Disclosure';
import { ButtonPreview, EmbedStep } from '@/components/coffee/EmbedStep';
import { EMBED_START, type EmbedState } from '@/lib/coffee-embed';
import { Field, FieldMeta } from '@/components/coffee/Field';
import { PreviewFrame, type PreviewDevice, type PreviewKind } from '@/components/coffee/PreviewFrame';
import { ShareBlock } from '@/components/coffee/ShareBlock';
import { Tip } from '@/components/coffee/Tip';
import { landOn } from '@/lib/anchor';
import { announce } from '@/lib/announce';
import { useAnomaPay } from '@/lib/anomapay';
import { amountProblem, middleTruncate } from '@/lib/coffee';
import { cx } from '@/lib/cx';
import { useTitle } from '@/lib/hooks';
import { useI18n, useT } from '@/i18n/context';
import { lazyT } from '@/i18n/lazy';
import { coffeeMessages } from '@/i18n/lazy/coffee';
import { Trans } from '@/i18n/Trans';

/**
 * Shielded Coffee: a tip page that lives entirely in its link.
 *   /labs/coffee   the creator's builder: Pay Address, name, token, amounts, note → links, QR, button
 *   /coffee#<page> the tip page a supporter opens; it hands the payment to the official AnomaPay app
 * The page (shared/anomapay.ts CoffeePage) is base64url JSON after the `#`, which browsers never
 * send, so no server, Gnoma's included, sees who is asking for tips. Neither page reads Gnoma's API:
 * the only network call is the visitor's browser asking AnomaPay's own server for its token list,
 * so both keep working on the IPFS copy when the Worker is down. Two link styles the creator may
 * choose instead do use it (shared/coffee-links.ts): an ENS name link (/coffee/<name>.eth, below,
 * which asks the API for the name's Pay Address) and a short code (/c/<code>, a redirect the Worker
 * answers before this app loads).
 */

const fieldClass = 'cfield w-full min-w-0 rounded-lg border border-field-line bg-surface px-3.5 text-[16px] text-fg placeholder:text-fg-3 pointer-fine:text-[15px]';
const btnSecondary = 'cbtn cbtn-line';
const DEFAULT_AMOUNTS = ['1', '3', '5'];
const FALLBACK = FALLBACK_TOKENS.map((x) => ({ ...x }));
const symbolOf = (token: string) => (token.split(':')[1] ?? token).toUpperCase();
const DESKTOP = '(min-width: 1024px)';
const isDesktop = () => typeof matchMedia === 'function' && matchMedia(DESKTOP).matches;

/** Tip pages are found through their links, never through search: the address alone shows nothing. */
function useNoindex() {
  useEffect(() => {
    if ([...document.querySelectorAll<HTMLMetaElement>('meta[name="robots"]')].some((m) => /noindex/i.test(m.content))) return;
    const meta = document.createElement('meta');
    meta.name = 'robots';
    meta.content = 'noindex';
    document.head.appendChild(meta);
    return () => meta.remove();
  }, []);
}

// ─── The creator's builder (/labs/coffee) ─────────────────────────

export function CoffeeBuilder() {
  const { t, locale } = useI18n();
  const ct = useMemo(() => lazyT(coffeeMessages, locale), [locale]);
  useTitle(t('cof.b.h1'));
  useNoindex();
  const reach = useAnomaPay();
  const tokens = reach?.tokens ?? FALLBACK;
  const [to, setTo] = useState('');
  // The address is judged on paste and on leaving the field, never at every keystroke.
  const [judged, setJudged] = useState(false);
  const [mine, setMine] = useState(false);
  const [name, setName] = useState('');
  const [token, setToken] = useState('bsc:usdt');
  const [amounts, setAmounts] = useState<string[]>(DEFAULT_AMOUNTS);
  const [note, setNote] = useState('');
  const [open, setOpen] = useState<Record<1 | 2, boolean>>({ 1: true, 2: true });
  const [kind, setKind] = useState<PreviewKind>('tip');
  const [device, setDevice] = useState<PreviewDevice>('phone');
  const [view, setView] = useState<'edit' | 'preview'>('edit');
  const [embed, setEmbed] = useState<EmbedState>(EMBED_START);
  // The link of the style chosen in step 3 (ShareBlock), for the phones' link-ready bar.
  const [shareLink, setShareLink] = useState<string | null>(null);

  // The choice stands while the list offers it; otherwise the list's first token.
  const tokenId = tokens.some((x) => x.id === token) ? token : (tokens[0]?.id ?? token);
  const tokenInfo = tokens.find((x) => x.id === tokenId);
  const symbol = symbolOf(tokenId);
  const network = networkLabel(tokenId.split(':')[0] ?? '');
  const address = to.trim();
  const problem = address === '' ? null : payAddressProblem(address);
  const addressOk = address !== '' && problem === null;
  const fp = addressOk ? payFingerprint(address) : null;
  const cleanAmounts = amounts.map((a) => a.trim());
  const page = useMemo(
    () => checkCoffeePage({ to: address, name, token: tokenId, amounts: cleanAmounts, note: note.trim() || undefined }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [address, name, tokenId, cleanAmounts.join('|'), note],
  );
  const payload = page ? encodeCoffeePage(page) : null;
  const target = useMemo(() => (page ? tipTarget(page, page.amounts[0]) : null), [page]);
  const links = payload ? coffeeLinks(payload, { lang: locale }) : null;
  // Every field is filled in and still no page: something no field shows (a control character pasted in).
  const textBad = !page && addressOk && name.trim() !== '' && cleanAmounts.every(isAmount);
  const amountsBad = cleanAmounts.some((a) => a !== '' && !isAmount(a));
  const ready = !!(page && payload && target && links);

  // The preview shows the creator's page as it stands; before an address, the empty card.
  const previewPage: Page | null = addressOk
    ? { to: address, name: name.trim() || t('cof.b.pv.name'), token: tokenId, amounts: cleanAmounts.filter(isAmount).length ? cleanAmounts.filter(isAmount) : DEFAULT_AMOUNTS, note: note.trim() || undefined }
    : null;

  // "Your link is ready", said once. On wide screens steps 1 and 2 fold away the first time, but
  // never under the creator's hands: while focus is in them (typing the name, the note) the fold
  // waits until focus leaves both steps, so no keystroke is lost and the Note field is seen.
  const wasReady = useRef(false);
  const foldPending = useRef(false);
  const firstSteps = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (ready && !wasReady.current) {
      wasReady.current = true;
      announce(t('cof.b.ready'));
      if (!isDesktop()) return;
      if (firstSteps.current?.contains(document.activeElement)) foldPending.current = true;
      else setOpen({ 1: false, 2: false });
    }
  }, [ready, t]);
  const foldOnLeave = (e: React.FocusEvent<HTMLDivElement>) => {
    if (!foldPending.current || e.currentTarget.contains(e.relatedTarget as Node | null)) return;
    foldPending.current = false;
    if (ready && isDesktop()) setOpen({ 1: false, 2: false });
  };
  // Phones: Edit and Preview each start at their top, not at the other's scroll position.
  const switchView = (v: 'edit' | 'preview') => {
    setView(v);
    requestAnimationFrame(() => window.scrollTo({ top: 0, behavior: 'auto' }));
  };

  const s1: StepState = addressOk ? (open[1] ? 'now' : 'done') : 'now';
  const s2: StepState = page ? (open[2] ? 'now' : 'done') : addressOk ? 'now' : 'todo';
  const s3: StepState = ready ? 'now' : 'todo';
  const amountsText = (page?.amounts ?? cleanAmounts.filter(isAmount)).join(', ');
  const linkRow = useRef<HTMLDivElement>(null);

  const steps = (
    <div className="space-y-4">
      <div ref={firstSteps} onBlur={foldOnLeave} className="space-y-4">
      <BuilderStep
        n={1}
        id="step-address"
        title={t('cof.b.s1')}
        state={s1}
        collapsed={addressOk && !open[1]}
        onToggle={addressOk ? () => setOpen({ ...open, 1: !open[1] }) : undefined}
        summary={fp && <Fingerprint head={fp.head} tail={fp.tail} size="sm" />}
      >
        <Field
          id="cof-address"
          label={t('cof.b.address')}
          meta={<FieldMeta required />}
          help={t('cof.b.addressHelp')}
          error={judged && problem ? t(`cof.b.err.${problem === 'checksum' ? 'crc' : problem}`, { n: address.length }) : null}
          ok={addressOk ? t('cof.b.addressOk') : null}
        >
          <textarea
            id="cof-address"
            value={to}
            // A Pay Address has no spaces; a copy that picked up a line break still counts.
            onChange={(e) => {
              setTo(e.target.value.replace(/\s+/g, ''));
              setMine(false);
              if (e.target.value === '') setJudged(false);
            }}
            onPaste={() => setJudged(true)}
            onBlur={() => setJudged(address !== '')}
            rows={4}
            spellCheck={false}
            autoComplete="off"
            autoCapitalize="off"
            aria-required
            aria-invalid={judged && !!problem}
            data-ok={addressOk}
            aria-describedby="cof-address-help cof-address-msg"
            className={cx(fieldClass, 'mono block resize-y break-all py-3 text-[14px] leading-[22px] [field-sizing:content] pointer-fine:text-[14px]')}
          />
        </Field>
        {fp && (
          <div className="slip-container mt-4 rounded-xl bg-surface-2 p-3 min-[400px]:p-4">
            <p className="text-[15px] font-semibold leading-[22px] text-fg">{t('cof.b.mine')}</p>
            <Fingerprint head={fp.head} tail={fp.tail} className="mt-3" />
            <label className="mt-3 flex min-h-11 cursor-pointer items-start gap-3 py-1 text-[15px] leading-[22px] text-fg">
              <input type="checkbox" checked={mine} onChange={(e) => setMine(e.target.checked)} className="mt-0.5 size-5 shrink-0 accent-[var(--fg)]" />
              <span>{t('cof.b.mineTick')}</span>
            </label>
          </div>
        )}
      </BuilderStep>

      <BuilderStep
        n={2}
        id="step-page"
        title={t('cof.b.s2')}
        state={s2}
        collapsed={!!page && !open[2]}
        onToggle={page ? () => setOpen({ ...open, 2: !open[2] }) : undefined}
        summary={page && t('cof.b.pageSummary', { name: page.name, amounts: page.amounts.join(' / '), symbol })}
      >
        <div className="space-y-5">
          <Field id="cof-name" label={t('cof.b.name')} meta={<FieldMeta required count={[...name].length} max={COFFEE_NAME_MAX} />} help={addressOk && name.trim() === '' ? t('cof.b.nameNeeded') : undefined}>
            <input id="cof-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={COFFEE_NAME_MAX} placeholder={t('cof.b.namePh')} autoComplete="off" aria-required aria-describedby="cof-name-help" className={cx(fieldClass, 'h-12')} />
          </Field>
          <Field id="cof-note" label={t('cof.b.note')} meta={<FieldMeta required={false} count={[...note].length} max={COFFEE_NOTE_MAX} />}>
            <input id="cof-note" value={note} onChange={(e) => setNote(e.target.value)} maxLength={COFFEE_NOTE_MAX} placeholder={t('cof.b.notePh')} autoComplete="off" className={cx(fieldClass, 'h-12')} />
          </Field>
          <Field
            id="cof-token"
            label={t('cof.b.token')}
            help={!reach ? t('cof.b.tokensLoading') : reach.state === 'blocked' ? t('cof.b.tokensBlocked') : reach.state === 'unreachable' ? t('cof.b.tokensUnreachable') : undefined}
          >
            <select id="cof-token" value={tokenId} onChange={(e) => setToken(e.target.value)} aria-describedby="cof-token-help" className={cx(fieldClass, 'h-12')}>
              {tokens.map((x) => <option key={x.id} value={x.id}>{x.label}</option>)}
            </select>
          </Field>
          <fieldset className="min-w-0" aria-describedby="cof-amounts-help cof-amounts-msg">
            <div className="mb-2 flex flex-wrap items-baseline justify-between gap-x-3">
              <legend className="float-left text-[15px] font-semibold leading-[22px] text-fg">{t('cof.b.amounts')}</legend>
              <span className="text-[13px] leading-5 text-fg-3">{t('cof.b.amountsMeta')}</span>
            </div>
            <p id="cof-amounts-help" className="clear-both mb-2 text-[13px] leading-5 text-fg-3">{t('cof.b.optionsSummary', { symbol: tokenInfo ? symbol : symbol, network, amounts: amountsText || '…' })}</p>
            <div className="flex flex-wrap gap-2">
              {amounts.map((a, i) => {
                const bad = a.trim() !== '' && amountProblem(a.trim()) !== null;
                return (
                  <div key={i} className="relative">
                    <input
                      value={a}
                      onChange={(e) => setAmounts(amounts.map((x, j) => (j === i ? e.target.value : x)))}
                      inputMode="decimal"
                      autoComplete="off"
                      aria-label={t('cof.b.amount', { n: i + 1 })}
                      aria-invalid={bad}
                      className={cx(fieldClass.replace('w-full ', ''), 'num h-12 w-[104px] pr-10 text-center')}
                    />
                    {amounts.length > 1 && (
                      <button type="button" onClick={() => setAmounts(amounts.filter((_, j) => j !== i))} aria-label={t('cof.b.remove', { amount: a.trim() || String(i + 1) })} className="absolute right-0.5 top-0.5 inline-grid size-11 place-items-center rounded-md text-fg-3 hover:text-fg">
                        <Minus aria-hidden className="size-4" />
                      </button>
                    )}
                  </div>
                );
              })}
              {amounts.length < 4 && (
                <button type="button" onClick={() => setAmounts([...amounts, ''])} className="inline-flex h-12 items-center gap-1.5 rounded-lg border border-dashed border-field-line px-4 text-[15px] font-medium text-fg-2 hover:border-fg hover:text-fg">
                  <Plus aria-hidden className="size-4" /> {t('cof.b.add')}
                </button>
              )}
            </div>
            <div id="cof-amounts-msg">
              {amountsBad && <p role="alert" className="mt-2 flex items-start gap-1.5 text-[13px] leading-5 text-critical-fg"><TriangleAlert aria-hidden className="mt-0.5 size-4 shrink-0" /> {t('cof.b.amountBad')}</p>}
            </div>
            {/* Deposits into the pool are public (amount and sender); a round amount is one of many. */}
            <p className="mt-2 text-[13px] leading-5 text-fg-3">{ct('cof.b.roundHint')}</p>
          </fieldset>
          {textBad && <p role="alert" className="text-[13px] leading-5 text-critical-fg">{t('cof.b.textBad')}</p>}
        </div>
      </BuilderStep>
      </div>

      <BuilderStep n={3} id="step-share" title={t('cof.b.s3')} state={s3}>
        {/* Only the one-line placeholder is a live region; "Your link is ready" is said once by announce(). */}
        {ready ? (
          <>
            {!mine && <p className="mb-3 text-[15px] leading-[22px] text-fg-2">{t('cof.b.mineNot')}</p>}
            <ShareBlock page={page} payload={payload} target={target} lang={locale} copyRef={linkRow} onLink={setShareLink} />
          </>
        ) : (
          <p role="status" className="text-[15px] leading-[22px] text-fg-2">{t(problem && judged ? 'cof.b.fixAddress' : addressOk && name.trim() !== '' && !textBad ? 'cof.b.fixAmounts' : 'cof.b.waiting')}</p>
        )}
      </BuilderStep>

      <BuilderStep n={4} id="step-embed" title={t('cof.b.s4')} state={ready ? 'now' : 'todo'} meta={t('cof.b.optional')}>
        {ready ? (
          <EmbedStep page={page} payload={payload} lang={locale} links={links} state={embed} onState={setEmbed} onCustomize={() => setKind('button')} />
        ) : (
          <p className="text-[15px] leading-[22px] text-fg-3">{t('cof.b.waiting')}</p>
        )}
      </BuilderStep>
    </div>
  );

  const preview = (compact: boolean) => (
    <PreviewFrame
      page={previewPage}
      placeholder={name.trim() === ''}
      kind={kind}
      onKind={setKind}
      device={device}
      onDevice={setDevice}
      compact={compact}
      button={ready ? <ButtonPreview state={embed} onState={setEmbed} payload={payload} lang={locale} /> : <p className="max-w-[280px] rounded-lg bg-surface px-4 py-3 text-center text-[15px] text-fg-2 shadow-pop">{t('cof.b.waiting')}</p>}
    />
  );

  return (
    <div className="@container">
      {/* Phones and tablets: Edit | Preview, pinned under the header. */}
      <div className="sticky top-0 z-20 border-b border-line bg-bg/95 px-4 py-2 backdrop-blur lg:hidden">
        <Segmented<'edit' | 'preview'> label={t('cof.b.view')} size="lg" block value={view} onChange={switchView} options={[{ value: 'edit', label: t('cof.b.edit') }, { value: 'preview', label: t('cof.b.preview') }]} />
      </div>
      <div className="gutter mx-auto grid max-w-[1360px] gap-10 pb-[calc(7rem+var(--safe-b))] pt-6 lg:grid-cols-[minmax(0,600px)_minmax(0,1fr)] lg:pb-16 lg:pt-10">
        <div className={cx('min-w-0 space-y-6', view === 'preview' && 'max-lg:hidden')}>
          <header>
            {/* The product's tagline above the builder's heading (on exploreanoma.com it heads the Experiments page). */}
            <p className="mb-2 text-[15px] font-medium leading-[22px] text-fg-2">{t('cof.tagline')}</p>
            <h1 className="cof-h text-[24px] font-semibold leading-[30px] tracking-[-0.01em] text-fg lg:text-[30px] lg:leading-[38px]">{t('cof.b.h1')}</h1>
            <p className="mt-2 text-[15px] leading-[24px] text-fg-2 lg:text-[17px] lg:leading-[26px]">
              <span className="lg:hidden">{t('cof.b.leadShort')}</span>
              <span className="max-lg:hidden">{t('cof.b.lead')}</span>
            </p>
            <p className="mt-3 flex items-start gap-2 text-[13px] leading-5 text-good-fg">
              <Lock aria-hidden className="mt-0.5 size-4 shrink-0" />
              <span><span className="lg:hidden">{t('cof.b.localShort')}</span><span className="max-lg:hidden">{t('cof.b.local')}</span></span>
            </p>
          </header>
          {steps}
          <TelegramTips />
          <AgentGuide />
        </div>
        <aside aria-label={t('cof.b.preview')} className={cx('min-w-0', view === 'edit' && 'max-lg:hidden')}>
          <div className="lg:sticky lg:top-6">
            <div className="max-lg:hidden">{preview(false)}</div>
            <div className="lg:hidden">{preview(true)}</div>
          </div>
        </aside>
      </div>
      {ready && view === 'edit' && shareLink && <LinkReadyBar watch={linkRow} link={shareLink} />}
    </div>
  );
}

/** Phones: once the link exists and step 3's own Copy is out of view, a bottom bar with Copy link. */
function LinkReadyBar({ watch, link }: { watch: React.RefObject<HTMLDivElement | null>; link: string }) {
  const t = useT();
  const [show, setShow] = useState(false);
  useEffect(() => {
    const el = watch.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const mq = matchMedia(DESKTOP);
    let seen = true;
    const update = () => setShow(!seen && !mq.matches);
    const io = new IntersectionObserver(([e]) => {
      seen = e.isIntersecting;
      update();
    });
    io.observe(el);
    mq.addEventListener('change', update);
    return () => {
      io.disconnect();
      mq.removeEventListener('change', update);
    };
  }, [watch]);
  if (!show) return null;
  const { head, tail } = middleTruncate(link.replace(/^https:\/\//, ''));
  // One short line and the button: at most about 64 px tall in every language; under 400 px the link itself is left out.
  return (
    <div className="dock fixed inset-x-0 bottom-0 z-30 border-t border-line px-4 pb-[calc(10px+var(--safe-b))] pt-2.5 lg:hidden">
      <div className="mx-auto flex max-w-[560px] items-center gap-3">
        <div className="min-w-0 flex-1 max-[399px]:hidden">
          <div className="flex items-center gap-1.5 text-[15px] font-semibold leading-[22px] text-fg"><Check aria-hidden className="size-4 shrink-0 text-good-fg" /><span className="truncate">{t('cof.b.readyShort')}</span></div>
          <div className="mono flex min-w-0 text-[13px] leading-5 text-fg-3"><span className="truncate">{head}</span><span className="shrink-0">{tail}</span></div>
        </div>
        {/* Under 400 px the bar is the button alone: "Copy link" already says the link exists. */}
        <CopyControl text={link} what={t('cof.copyWhat.link')} label={t('cof.b.copyLink')} variant="primary" className="shrink-0 max-[399px]:flex-1" />
      </div>
    </div>
  );
}

const TgCode = (c: ReactNode) => <code className="mono text-[12.5px] text-fg">{c}</code>;
const TgBot = (c: ReactNode) => <a href={TIP_BOT_URL} target="_blank" rel="noopener noreferrer" className="font-medium text-fg underline underline-offset-2">{c}</a>;

/**
 * Tips in Telegram (/labs/coffee#telegram, where the Experiments card lands): the bot's commands
 * (integrations/telegram-bot) in three steps. Words and one link to the bot; nothing is asked of any server.
 */
function TelegramTips() {
  const t = useT();
  const { hash } = useLocation();
  // Not scrolled here and now: Shell's own effect runs after this one and scrolls to the top
  // (client-side navigation, as on the IPFS copy). landOn waits a moment first.
  useEffect(() => {
    if (hash === '#telegram') landOn(hash);
  }, [hash]);
  return (
    <section id="telegram" aria-labelledby="telegram-tips" className="scroll-mt-20 rounded-xl border border-line bg-surface p-5 shadow-card">
      <h2 id="telegram-tips" className="flex items-center gap-2 text-[16px] font-semibold tracking-tight text-fg"><Send className="size-4 text-accent" /> {t('cof.tg.title')}</h2>
      <p className="mt-1.5 max-w-3xl text-[13.5px] leading-relaxed text-fg-2">{t('cof.tg.lead')}</p>
      <ol className="mt-3 max-w-3xl list-decimal space-y-1.5 pl-5 text-[13px] leading-relaxed text-fg-2 marker:text-fg-3">
        <li><Trans k="cof.tg.step1" values={{ bot: TIP_BOT }} tags={{ bot: TgBot, c: TgCode }} /></li>
        <li><Trans k="cof.tg.step2" tags={{ c: TgCode }} /></li>
        <li><Trans k="cof.tg.step3" tags={{ c: TgCode }} /></li>
      </ol>
      <p className="mt-3 flex max-w-3xl gap-2 text-[13px] leading-relaxed text-fg-2"><TriangleAlert className="mt-0.5 size-4 shrink-0 text-warning" /> <span><Trans k="cof.tg.warn" tags={{ c: TgCode }} /></span></p>
      <a href={TIP_BOT_URL} target="_blank" rel="noopener noreferrer" className={cx(btnSecondary, 'mt-4')}><Send className="size-3.5" /> {t('cof.tg.open')} <ExternalLink className="size-3.5 opacity-70" /></a>
    </section>
  );
}


/** The integration guide's address: a static file beside the app, on the site and on the IPFS copy alike. */
const COFFEE_GUIDE_PATH = '/coffee/llms.txt';
const GuideLink = (c: ReactNode) => <a href={COFFEE_GUIDE_PATH} target="_blank" rel="noopener" className="font-medium text-fg-2 underline underline-offset-2 hover:text-fg">{c}</a>;

/** One quiet line for whoever builds on Shielded Coffee: the plain-text guide (public/coffee/llms.txt). */
function AgentGuide() {
  return <p className="px-1 text-[13px] leading-5 text-fg-3"><Trans k="cof.b.agents" tags={{ guide: GuideLink }} /></p>;
}

// ─── The tip page (/coffee#<page>) ────────────────────────────────

const AgentRequestPage = lazy(() => import('@/components/coffee/AgentRequest'));

export function CoffeePage() {
  // Under BrowserRouter (/coffee#p) and HashRouter (/#/coffee#p) alike, the router's own hash is #p.
  const { hash, search } = useLocation();
  const t = useT();
  const page = useMemo(() => readCoffeeHash(hash), [hash]);
  useTitle(page ? t('cof.p.title', { name: page.name }) : t('cof.title'));
  useNoindex();
  // A tip request link (payload version 3, starting "Aw"): its own chunk, which checks it fully.
  const request = !page && /^#Aw[A-Za-z0-9_-]+$/.test(hash) ? hash.slice(1) : null;
  // The tab reads "Tip {name} privately · Shielded Coffee": the product, not the explorer, is what the payer opened.
  useEffect(() => {
    if (!request) document.title = page ? t('cof.p.docTitle', { name: page.name }) : t('cof.title');
  }, [page, request, t]);
  if (request) return <Suspense fallback={null}><AgentRequestPage payload={request} walletPay={walletPayRequested(search)} /></Suspense>;
  if (!page) {
    return (
      <div className="gutter mx-auto max-w-[560px] pt-10">
        <Notice tone="info" title={t('cof.p.incompleteTitle')}>
          {t('cof.p.incomplete')}
          <p className="mt-3">{t('cof.p.incompleteWhat')}</p>
          <div className="mt-4"><Link to="/labs/coffee" className="cbtn cbtn-ink">{t('cof.shell.make')}</Link></div>
        </Notice>
      </div>
    );
  }
  // On when shared/walletpay.ts WALLET_PAY_ENABLED is true; with the switch off, `?walletpay=1` shows it (also before the `#/` on the IPFS copy).
  return <Tip page={page} walletPay={walletPayRequested(search)} />;
}



// ─── An ENS name link's tip page (/coffee/<name>.eth) ─────────────

/**
 * The Pay Address comes from the name's `anomapay` ENS text record, read through Gnoma's API
 * (integrations/link-api/coffee.ts; on the IPFS copy only while that API is reachable). The page it builds is
 * checked by checkCoffeePage like any link's and shown by the same Tip, so the fingerprint the payer
 * checks is the one of the address the page pays. Name: the ENS name; USDT on BNB Chain; amounts
 * 1, 3, 5 or the link's ?a=.
 */
export function CoffeeEnsPage() {
  const t = useT();
  const { name: raw = '' } = useParams();
  const { search } = useLocation();
  const name = raw.trim().toLowerCase();
  // A name longer than a tip page's name may be (coffeeEnsNameFits) is an incomplete link, not a
  // name without a record: it is never looked up.
  const valid = COFFEE_ENS_NAME.test(name) && coffeeEnsNameFits(name);
  const [state, setState] = useState<{ name: string; result: EnsLookup } | null>(null);
  const [attempt, setAttempt] = useState(0);
  useNoindex();
  useEffect(() => {
    if (!valid) return;
    const ac = new AbortController();
    lookupCoffeeEns(name, ac.signal).then((result) => setState({ name, result }), () => {});
    return () => ac.abort();
  }, [name, valid, attempt]);
  const result = state?.name === name ? state.result : null;
  const page = useMemo(
    () => (result?.kind === 'ok' ? coffeeEnsPage(result.answer, coffeeEnsAmounts(search)) : null),
    [result, search],
  );
  useTitle(page ? t('cof.p.title', { name: page.name }) : t('cof.title'));
  useEffect(() => {
    document.title = page ? t('cof.p.docTitle', { name: page.name }) : t('cof.title');
  }, [page, t]);
  if (page) return <Tip page={page} walletPay={walletPayRequested(search)} ens={name} />;
  const make = <div className="mt-4"><Link to="/labs/coffee" className="cbtn cbtn-ink">{t('cof.shell.make')}</Link></div>;
  if (valid && !result) {
    return (
      <div className="gutter mx-auto max-w-[560px] pt-10">
        <p role="status" className="text-[15px] leading-[22px] text-fg-2">{t('cof.ens.loading', { name })}</p>
      </div>
    );
  }
  if (result?.kind === 'unavailable') {
    return (
      <div className="gutter mx-auto max-w-[560px] pt-10">
        <Notice tone="info" title={t('cof.ens.downTitle', { name })}>
          {t('cof.ens.down')}
          {API_ELSEWHERE && <p className="mt-3">{t('cof.ls.apiNote')}</p>}
          <div className="mt-4"><button type="button" onClick={() => { setState(null); setAttempt((n) => n + 1); }} className="cbtn cbtn-line">{t('cof.ens.retry')}</button></div>
        </Notice>
      </div>
    );
  }
  return (
    <div className="gutter mx-auto max-w-[560px] pt-10">
      <Notice tone="info" title={valid && result?.kind !== 'ok' ? t('cof.ens.noneTitle', { name }) : t('cof.p.incompleteTitle')}>
        {valid && result?.kind !== 'ok' ? t('cof.ens.none') : t('cof.p.incomplete')}
        <p className="mt-3">{t('cof.p.incompleteWhat')}</p>
        {make}
      </Notice>
    </div>
  );
}
