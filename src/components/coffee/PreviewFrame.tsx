import { Monitor, Smartphone } from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { CoffeePage } from '@shared/anomapay';
import { Fingerprint, Segmented } from '@/components/ui';
import { cx } from '@/lib/cx';
import { useT } from '@/i18n/context';
import { Trans } from '@/i18n/Trans';
import { AmountPicker } from './AmountPicker';
import { CreatorHeader } from './CreatorHeader';
import { PayHeader } from './PayShell';
import { Tip } from './Tip';

export type PreviewKind = 'tip' | 'button';
export type PreviewDevice = 'phone' | 'desktop';

/**
 * The builder's live preview: the real tip page (the same component supporters get, in preview
 * mode: no request to AnomaPay, links inert) in a phone or desktop frame, or the embed at its exact
 * size. Before an address is pasted, the card with an empty comb and one line saying what fills it.
 */
export function PreviewFrame({ page, placeholder, kind, onKind, device, onDevice, button, compact }: {
  page: CoffeePage | null;
  /** The name is the stand-in "Your name". */
  placeholder: boolean;
  kind: PreviewKind;
  onKind: (k: PreviewKind) => void;
  device: PreviewDevice;
  onDevice: (d: PreviewDevice) => void;
  /** The embed preview (iframe on a backdrop), or null until there is a link. */
  button: ReactNode;
  /** Phones: no device switch, the phone frame fits the column. */
  compact?: boolean;
}) {
  const t = useT();
  const [toast, setToast] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  const onPay = () => {
    setToast(true);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setToast(false), 3200);
  };
  const tip = page ? <Tip page={page} preview placeholder={placeholder} onPreviewPay={onPay} /> : <EmptyTip />;
  return (
    <figure className="m-0 min-w-0">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0 max-w-full">
          <Segmented<PreviewKind> label={t('cof.b.preview')} size="lg" value={kind} onChange={onKind} options={[{ value: 'tip', label: t('cof.b.pv.tip') }, { value: 'button', label: t('cof.b.pv.button') }]} />
        </div>
        {kind === 'tip' && !compact && (
          <Segmented<PreviewDevice>
            label={t('cof.b.pv.device')}
            size="lg"
            value={device}
            onChange={onDevice}
            options={[
              { value: 'phone', label: <span className="inline-flex items-center gap-1.5"><Smartphone aria-hidden className="size-4" />{t('cof.b.pv.phone')}</span> },
              { value: 'desktop', label: <span className="inline-flex items-center gap-1.5"><Monitor aria-hidden className="size-4" />{t('cof.b.pv.desktop')}</span> },
            ]}
          />
        )}
      </div>
      <div className={cx('dot-grid relative flex justify-center overflow-hidden rounded-2xl border border-line', compact ? 'min-h-[240px] p-3' : 'min-h-[420px] p-6')}>
        {kind === 'button' ? (
          <div className="flex w-full items-center justify-center">{button}</div>
        ) : compact ? (
          <div className="w-full overflow-hidden rounded-2xl border border-slip-line bg-bg shadow-pop">
            <PayHeader variant="tip" inert />
            {tip}
          </div>
        ) : device === 'desktop' ? (
          <Frame w={720} h={450} scale={0.6} radius="rounded-xl">{tip}</Frame>
        ) : (
          <Frame w={322} h={660} scale={0.82} radius="rounded-[28px]">{tip}</Frame>
        )}
        {toast && (
          <p role="status" className="rise absolute inset-x-6 bottom-6 mx-auto max-w-[300px] rounded-lg bg-fg px-3.5 py-2.5 text-center text-[13px] leading-5 text-bg shadow-pop">{t('cof.p.previewOnly')}</p>
        )}
      </div>
      <figcaption className="mt-3 flex flex-wrap justify-between gap-x-4 gap-y-1 text-[13px] leading-5 text-fg-2">
        <span><Trans k="cof.b.pv.caption" tags={{ b: (c) => <strong className="font-semibold text-fg">{c}</strong> }} /></span>
        <span className="text-fg-3">{t('cof.b.pv.live')}</span>
      </figcaption>
    </figure>
  );
}

/**
 * A device frame: the page laid out at the device's width and scaled down to fit. When the preview
 * column is narrower than the frame (a 1024 px window with the site sidebar open), the whole frame
 * shrinks with it, so the page inside is scaled, never clipped on its right edge.
 */
function Frame({ w, h, scale, radius, children }: { w: number; h: number; scale: number; radius: string; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  const [fit, setFit] = useState(1);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const measure = () => {
      const avail = el.clientWidth;
      setFit(avail > 0 ? Math.min(1, avail / w) : 1);
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [w]);
  const fw = Math.floor(w * fit);
  // The page fills the frame inside its 1 px border, at the device's own layout width.
  const s = (fw - 2) / (w / scale);
  return (
    <div ref={box} className="flex w-full min-w-0 justify-center">
      <div className={cx('relative shrink-0 overflow-hidden border border-slip-line bg-bg shadow-pop', radius)} style={{ width: fw, height: Math.floor(h * fit) }}>
        <div className="origin-top-left overflow-y-auto overflow-x-hidden" style={{ width: w / scale, height: h / scale, transform: `scale(${s})` }}>
          <PayHeader variant="tip" inert />
          {children}
        </div>
      </div>
    </div>
  );
}

/** Before a valid address: the card's shape with an empty comb, and what will fill it. */
function EmptyTip() {
  const t = useT();
  return (
    <div className="@container">
      <div className="mx-auto grid max-w-[560px] gap-5 px-4 pb-6 pt-3">
        <CreatorHeader name={t('cof.b.pv.name')} placeholder heading={false} />
        <div className="slip-container relative divide-y divide-line rounded-xl border border-slip-line bg-surface shadow-card" inert>
          <div className="px-5 py-4">
            <AmountPicker amounts={['1', '3', '5']} symbol="USDT" network="BNB Chain" choice={0} onChoice={() => {}} other="" onOther={() => {}} problem={null} onOtherBlur={() => {}} />
          </div>
          <div className="px-5 py-4">
            <div className="text-[15px] font-semibold leading-[22px] text-fg">{t('cof.p.check')}</div>
            <Fingerprint head="" tail="" className="mt-3" />
          </div>
          <div className="absolute inset-0 grid place-items-center rounded-xl bg-[color-mix(in_oklab,var(--surface)_70%,transparent)] p-6">
            <p className="max-w-[240px] rounded-lg bg-surface px-4 py-3 text-center text-[15px] font-medium leading-[22px] text-fg shadow-pop">{t('cof.b.pv.empty')}</p>
          </div>
        </div>
      </div>
    </div>
  );
}
