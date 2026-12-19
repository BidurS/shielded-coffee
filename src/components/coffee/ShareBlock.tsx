import { Download, ExternalLink, QrCode, Share2 } from 'lucide-react';
import { useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { coffeeLinks, type CoffeePage, type TipTarget } from '@shared/anomapay';
import { CopyControl } from '@/components/ui';
import { Qr } from '@/components/Qr';
import { selectText } from '@/lib/announce';
import { middleTruncate } from '@/lib/coffee';
import { cx } from '@/lib/cx';
import { useDisclosure } from '@/lib/disclosure';
import { qrSvgFile } from '@/lib/qr';
import { coffeeMarkdown } from '@/lib/widgets';
import { useT } from '@/i18n/context';
import { Trans } from '@/i18n/Trans';
import { HASH_ROUTER } from '@/i18n/boot';
import { DisclosureButton, Reveal } from './Disclosure';

const symbolOf = (token: string) => (token.split(':')[1] ?? token).toUpperCase();

/**
 * A long link in one line, middle left out (the full text is the copy value and the title), with
 * its copy button inside the right edge.
 */
export function LinkField({ text, what, copyLabel, primary, size = 'lg' }: { text: string; what: string; copyLabel: string; primary?: boolean; size?: 'lg' | 'md' }) {
  const scheme = text.startsWith('https://') ? 'https://' : '';
  const { head, tail } = middleTruncate(text.slice(scheme.length));
  const ref = useRef<HTMLSpanElement>(null);
  return (
    <div className={cx('flex min-w-0 items-center gap-2 rounded-lg border border-field-line bg-surface-2 pl-3.5 pr-1.5', size === 'lg' ? 'min-h-[52px]' : 'min-h-12')}>
      <span ref={ref} title={text} className="mono flex min-w-0 flex-1 text-[14px] leading-5 text-fg">
        {/* Exactly `text`, once: the scheme is hidden from the eye but read and selected (a hand copy after a refused clipboard). */}
        {scheme && <span className="sr-only">{scheme}</span>}
        <span className="truncate">{head}</span>
        <span className="shrink-0">{tail}</span>
      </span>
      <CopyControl text={text} what={what} label={copyLabel} variant={primary ? 'primary' : 'icon'} className={cx('shrink-0', primary && 'min-h-10 px-3.5')} onFail={() => selectText(ref.current)} />
    </div>
  );
}

/**
 * Step 3: the link (the gnoma.eth copy first: no server of Gnoma's can change it), the ways to open
 * and share it, the QR code, the line to publish beside it, one self-check, and the other links.
 */
export function ShareBlock({ page, payload, target, lang, copyRef }: {
  page: CoffeePage;
  payload: string;
  target: TipTarget;
  lang: string;
  /** The link row, watched by the phones' link-ready bar. */
  copyRef?: React.Ref<HTMLDivElement>;
}) {
  const t = useT();
  const links = coffeeLinks(payload, { lang });
  const qr = useDisclosure();
  const more = useDisclosure();
  const [tested, setTested] = useState(false);
  const [canShare] = useState(() => typeof navigator !== 'undefined' && typeof navigator.share === 'function');
  const first = page.amounts[0];
  const symbol = symbolOf(page.token);
  const quote = useRef<HTMLParagraphElement>(null);
  const publishText = t('cof.b.publishText', { head: target.head, tail: target.tail });
  const download = () => {
    const url = URL.createObjectURL(new Blob([qrSvgFile(links.ipfs)], { type: 'image/svg+xml' }));
    const a = Object.assign(document.createElement('a'), { href: url, download: 'tip-qr.svg' });
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  const B = (c: React.ReactNode) => <strong className="mono whitespace-nowrap font-semibold text-fg">{c}</strong>;
  return (
    <div className="space-y-4">
      <div ref={copyRef}>
        <LinkField text={links.ipfs} what={t('cof.copyWhat.link')} copyLabel={t('cof.b.copyLink')} primary />
      </div>
      <div className="flex flex-wrap gap-2">
        {/* A full page load, like any visitor's: the tip page's policy comes with its own document. */}
        <Link to={{ pathname: '/coffee', hash: payload }} reloadDocument={!HASH_ROUTER} target="_blank" rel="noopener" className="cbtn cbtn-line">
          <ExternalLink aria-hidden className="size-4" /> {t('cof.b.open')}
        </Link>
        {canShare && (
          <button type="button" onClick={() => void navigator.share({ url: links.ipfs }).catch(() => {})} className="cbtn cbtn-line">
            <Share2 aria-hidden className="size-4" /> {t('cof.b.share')}
          </button>
        )}
        <button {...qr.button} className="cbtn cbtn-line">
          <QrCode aria-hidden className="size-4" /> {t('cof.b.qr')}
        </button>
      </div>
      <Reveal {...qr.panel}>
        <div className="flex flex-col items-center gap-3 rounded-2xl border border-line bg-surface p-5 lg:shadow-pop">
          {qr.open && <Qr text={links.ipfs} label={t('cof.b.qr')} large />}
          <p className="text-center text-[13px] leading-5 text-fg-2">
            <Trans k="cof.b.qrCaption" values={{ host: 'gnoma.eth.limo', head: target.head, tail: target.tail }} tags={{ m: (c) => <span className="mono text-fg">{c}</span> }} />
          </p>
          <button type="button" onClick={download} className="cbtn cbtn-line">
            <Download aria-hidden className="size-4" /> {t('cof.b.qrDownload')}
          </button>
        </div>
      </Reveal>

      <section aria-labelledby="cof-publish" className="rounded-xl bg-surface-2 p-4 sm:p-5">
        <h3 id="cof-publish" className="text-[15px] font-semibold leading-[22px] text-fg">{t('cof.b.publish')}</h3>
        <p className="mt-1 text-[15px] leading-[22px] text-fg-2">{t('cof.b.publishHelp')}</p>
        <p ref={quote} className="mt-3 rounded-md border border-line bg-surface p-3.5 text-[15px] leading-[24px] text-fg">
          <Trans k="cof.b.publishRich" values={{ head: target.head, tail: target.tail }} tags={{ b: B, n: (c) => <span className="whitespace-nowrap">{c}</span> }} />
        </p>
        <CopyControl text={publishText} what={t('cof.copyWhat.text')} label={t('cof.b.copyText')} className="mt-3" onFail={() => selectText(quote.current)} />
      </section>

      <label className="flex min-h-11 cursor-pointer items-start gap-3 py-1 text-[15px] leading-[22px] text-fg">
        <input type="checkbox" checked={tested} onChange={(e) => setTested(e.target.checked)} className="mt-0.5 size-5 shrink-0 accent-[var(--fg)]" />
        <span>{t('cof.b.testedTick')}</span>
      </label>
      {/* What to do when the self-check fails, until the creator has seen it pass. */}
      {!tested && <p className="-mt-2 pl-8 text-[13px] leading-5 text-fg-2">{t('cof.b.testedNo')}</p>}

      <div className="border-t border-line pt-2">
        <div className="flex flex-wrap items-center justify-between gap-x-3">
          <DisclosureButton {...more.button} open={more.open} className="-ml-2 text-fg">{t('cof.b.more')}</DisclosureButton>
          {!more.open && <span className="text-[13px] leading-5 text-fg-3">{t('cof.b.moreMeta')}</span>}
        </div>
        <Reveal {...more.panel} className="space-y-5 pb-1 pt-3">
          <MoreLink label={t('cof.b.link')} text={links.web} help={t('cof.b.linkHelp')} />
          {target.payUrl && <MoreLink label={t('cof.b.direct', { amount: first, symbol })} text={target.payUrl} help={t('cof.b.directHelp')} />}
          <MoreLink label={t('cof.b.markdown')} text={coffeeMarkdown(links.ipfs, t('cof.e.label.tip'), page.name)} help={t('cof.b.markdownHelp')} />
          <p className="text-[13px] leading-5 text-fg-2">{t('cof.b.realMoney')}</p>
        </Reveal>
      </div>
    </div>
  );
}

function MoreLink({ label, text, help }: { label: string; text: string; help: string }) {
  const t = useT();
  return (
    <div className="min-w-0">
      <div className="mb-1.5 text-[15px] font-semibold leading-[22px] text-fg">{label}</div>
      <LinkField text={text} what={label} copyLabel={t('cof.b.copyOf', { what: label })} size="md" />
      <p className="mt-1.5 text-[13px] leading-5 text-fg-3">{help}</p>
    </div>
  );
}
