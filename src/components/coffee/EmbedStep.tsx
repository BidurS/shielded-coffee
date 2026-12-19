import { Coffee as CoffeeIcon, Gift, Heart, Sparkles, Zap } from 'lucide-react';
import { useId, useRef, useState } from 'react';
import { COFFEE_WEB_ORIGIN, type CoffeePage } from '@shared/anomapay';
import { CopyControl, Segmented } from '@/components/ui';
import { StyleControls } from '@/components/embed/StyleControls';
import { COFFEE_STYLE_DEFAULT, COFFEE_WIDTHS, EMBED_START, type EmbedState } from '@/lib/coffee-embed';
import { selectText } from '@/lib/announce';
import { cx } from '@/lib/cx';
import { useDisclosure } from '@/lib/disclosure';
import {
  ALIGNS, BUTTON_TEXT_MAX, COFFEE_ICONS, COFFEE_LABELS, COFFEE_LAYOUTS, COFFEE_SIZES, coffeeEmbedUrl, coffeeFrame, coffeeHtmlLink, coffeeIframeSnippet, coffeeMarkdown,
  isSafeLabel, normalizeCoffeeStyle, type CoffeeIcon as CoffeeIconName, type CoffeeLabel, type CoffeeLayout, type CoffeeSize, type CoffeeStyleInput, type EmbedAlign, type EmbedWidth,
} from '@/lib/widgets';
import { useT } from '@/i18n/context';
import { HASH_ROUTER } from '@/i18n/boot';
import { DisclosureButton, Reveal } from './Disclosure';
import { LinkField } from './ShareBlock';

/**
 * Step 4, "Add a button to your site": three presets, the site's light or dark, one snippet, and
 * Customize holding every older control (layout, size, icon, text, theme, accent, background,
 * corners, note and token lines, width, link target). The look lives only in this state: the
 * snippet is the state, and nothing of it reaches the tip page.
 */

const ICON_OF: Record<Exclude<CoffeeIconName, 'none'>, typeof CoffeeIcon> = { coffee: CoffeeIcon, heart: Heart, sparkles: Sparkles, gift: Gift, zap: Zap };
const PRESETS = ['button', 'card', 'link'] as const satisfies readonly CoffeeLayout[];
const fieldClass = 'w-full min-w-0 rounded-lg border border-field-line bg-surface px-3 text-[15px] text-fg placeholder:text-fg-3';

/** What the state draws: the normalized style, the frame, and the preview's own URL. */
function useEmbed(s: EmbedState, payload: string, lang: string) {
  const style = normalizeCoffeeStyle({ ...s.base, ...s.look, text: s.customText, lang });
  const frameWidth: EmbedWidth | undefined = s.width === 'auto' ? undefined : s.width === 'full' ? 'full' : Number(s.width);
  const f = coffeeFrame(style, frameWidth);
  // The preview runs on this copy of the site (the hash route on IPFS); the snippet always points at the Worker's site.
  const here = typeof location === 'undefined' ? COFFEE_WEB_ORIGIN : HASH_ROUTER ? `${location.origin}${location.pathname.replace(/\/(index\.html)?$/, '')}` : location.origin;
  const previewUrl = coffeeEmbedUrl(here, payload, style, { hashRoute: HASH_ROUTER });
  const cut = previewUrl.lastIndexOf('#');
  const previewSrc = `${previewUrl.slice(0, cut)}${previewUrl.slice(0, cut).includes('?') ? '&' : '?'}preview=1${previewUrl.slice(cut)}`;
  return { style, frameWidth, f, previewSrc };
}

const BACKDROP = {
  light: { background: '#ffffff' },
  dark: { background: '#0d1014' },
  checker: { background: 'repeating-conic-gradient(#d4d4d8 0% 25%, #ffffff 0% 50%) 0 0 / 16px 16px' },
} as const;

/** The embed at the snippet's exact size, on a light, dark or checked backdrop (the preview column's "Button on a site"). */
export function ButtonPreview({ state, onState, payload, lang }: { state: EmbedState; onState: (s: EmbedState) => void; payload: string; lang: string }) {
  const t = useT();
  const { style, f, previewSrc } = useEmbed(state, payload, lang);
  return (
    <div className="flex w-full min-w-0 flex-col items-center gap-3">
      <div className="flex max-w-full flex-wrap items-center justify-center gap-x-3 gap-y-1.5">
        <span aria-hidden className="text-[13px] leading-5 text-fg-3">{t('dev.w.custom.backdrop')}</span>
        <Segmented<EmbedState['backdrop']> label={t('dev.w.custom.backdrop')} size="lg" value={state.backdrop} onChange={(backdrop) => onState({ ...state, backdrop })} options={(['light', 'dark', 'checker'] as const).map((b) => ({ value: b, label: t(`dev.w.custom.bd.${b}`) }))} />
      </div>
      <div className="w-full max-w-full overflow-hidden rounded-xl border border-line p-6" style={BACKDROP[state.backdrop]}>
        <iframe key={previewSrc} src={previewSrc} title={t('cof.b.style.preview')} width={f.width === 'full' ? '100%' : f.width} height={f.height} className="mx-auto block max-w-full" style={{ border: 0, borderRadius: f.radius, ...(style.bg === 'transparent' ? { background: 'transparent', colorScheme: 'light' } : {}) }} />
      </div>
    </div>
  );
}

export function EmbedStep({ page, payload, lang, links, state, onState, onCustomize }: {
  page: CoffeePage;
  payload: string;
  lang: string;
  links: { web: string; ipfs: string };
  state: EmbedState;
  onState: (s: EmbedState) => void;
  /** Customize opened: the preview column shows the button. */
  onCustomize: () => void;
}) {
  const t = useT();
  const id = useId();
  const custom = useDisclosure();
  const snippetRef = useRef<HTMLDivElement>(null);
  const { style, frameWidth } = useEmbed(state, payload, lang);
  const { base, look, customText } = state;
  const set = (patch: CoffeeStyleInput) => onState({ ...state, base: { ...base, ...patch } });
  const customBad = base.label === 'custom' && customText.trim() !== '' && !isSafeLabel(customText);
  const layoutWidth = COFFEE_LAYOUTS[style.layout].width;
  const label = style.label === 'custom' && style.text ? style.text : t(`cof.e.label.${style.label === 'custom' ? 'tip' : style.label}`);
  const href = state.target === 'ipfs' ? links.ipfs : links.web;
  const snippet = coffeeIframeSnippet(COFFEE_WEB_ORIGIN, payload, style, { title: t('cof.e.frameTitle'), width: frameWidth });
  const site: 'light' | 'dark' = look.theme === 'dark' ? 'dark' : 'light';
  const [presetPreview] = useState(() => (l: CoffeeLayout) => {
    const s = normalizeCoffeeStyle({ ...COFFEE_STYLE_DEFAULT, layout: l, theme: 'light', lang });
    const u = coffeeEmbedUrl(typeof location === 'undefined' ? COFFEE_WEB_ORIGIN : location.origin, payload, s, { hashRoute: HASH_ROUTER });
    return { url: u, f: coffeeFrame(s) };
  });
  const reset = () => onState({ ...EMBED_START, backdrop: state.backdrop, resets: state.resets + 1 });
  const seg = 'min-w-0';
  const heading = 'mb-1.5 text-[15px] font-semibold leading-[22px] text-fg';
  const toggle = () => {
    if (!custom.open) onCustomize();
    custom.setOpen(!custom.open);
  };

  return (
    <div className="space-y-5">
      <div role="radiogroup" aria-label={t('cof.b.style.layout')} className="grid grid-cols-1 gap-3 min-[420px]:grid-cols-3">
        {PRESETS.map((l) => {
          const on = style.layout === l;
          const pv = presetPreview(l);
          return (
            <button
              key={l}
              type="button"
              role="radio"
              aria-checked={on}
              onClick={() => set({ layout: l })}
              className={cx('flex min-h-11 min-w-0 flex-col items-stretch gap-2 rounded-xl border bg-surface p-2.5 text-left transition-colors', on ? 'border-fg outline-2 outline-fg' : 'border-field-line hover:border-line-strong')}
            >
              <span aria-hidden className="relative block h-[60px] overflow-hidden rounded-md bg-surface-2">
                <iframe src={pv.url} title="" tabIndex={-1} inert className="pointer-events-none absolute left-1.5 top-1.5 origin-top-left" width={pv.f.width === 'full' ? 360 : pv.f.width} height={pv.f.height} style={{ border: 0, transform: `scale(${l === 'card' ? 0.42 : 0.5})` }} />
              </span>
              <span className="flex items-center justify-between gap-2 text-[15px] font-medium text-fg">
                {t(`cof.b.preset.${l}`)}
                {on && <span aria-hidden className="size-1.5 rounded-full bg-accent" />}
              </span>
            </button>
          );
        })}
      </div>

      <div className={seg}>
        <div className={heading} id={`${id}-site`}>{t('cof.b.site')}</div>
        <Segmented<'light' | 'dark'>
          label={t('cof.b.site')}
          size="lg"
          value={site}
          onChange={(v) => onState({ ...state, look: { ...look, theme: v }, backdrop: v })}
          options={[{ value: 'light', label: t('cof.b.site.light') }, { value: 'dark', label: t('cof.b.site.dark') }]}
        />
      </div>

      <div ref={snippetRef} className="min-w-0">
        <div className={heading}>{t('cof.b.embed')}</div>
        {/* Narrow screens: Copy drops under the code, so the code stays readable. */}
        <div className="flex min-h-12 min-w-0 flex-wrap items-center gap-x-2 gap-y-1 rounded-lg border border-field-line bg-surface-2 py-1 pl-3.5 pr-1.5">
          <code title={snippet} className="mono min-w-[160px] flex-1 truncate py-2 text-[14px] text-fg">{snippet}</code>
          <CopyControl text={snippet} what={t('cof.copyWhat.code')} label={t('cof.b.copyCode')} variant="primary" className="min-h-10 shrink-0 px-3.5 max-[379px]:mb-0.5 max-[379px]:w-full" onFail={() => selectText(snippetRef.current?.querySelector('code') ?? null)} />
        </div>
        <p className="mt-1.5 text-[13px] leading-5 text-fg-3">{t('cof.b.embedHelp')}</p>
      </div>

      <div className="border-t border-line pt-2">
        <div className="flex flex-wrap items-center justify-between gap-x-3">
          <DisclosureButton {...custom.button} onClick={toggle} open={custom.open} className="-ml-2 text-fg">{t('cof.b.customize')}</DisclosureButton>
          {!custom.open && <span className="text-[13px] leading-5 text-fg-3">{t('cof.b.customizeMeta')}</span>}
        </div>
        <Reveal {...custom.panel}>
          <fieldset id="appearance" className="min-w-0 space-y-4 pt-3 text-[13px] text-fg-2">
            <legend className="sr-only">{t('cof.b.style.title')}</legend>
            <div className={seg}>
              <div className={heading}>{t('cof.b.style.layout')}</div>
              <Segmented<CoffeeLayout> label={t('cof.b.style.layout')} size="lg" value={style.layout} onChange={(layout) => set({ layout })} options={(['button', 'card', 'row', 'link'] as const).map((l) => ({ value: l, label: t(`cof.b.style.layout.${l}`) }))} />
            </div>
            <div className="flex flex-wrap gap-4">
              <div className={seg}>
                <div className={heading}>{t('cof.b.style.size')}</div>
                <Segmented<CoffeeSize> label={t('cof.b.style.size')} size="lg" value={style.size} onChange={(size) => set({ size })} options={COFFEE_SIZES.map((z) => ({ value: z, label: t(`cof.b.style.size.${z}`) }))} />
              </div>
              <div className={seg}>
                <div className={heading}>{t('cof.b.style.align')}</div>
                <Segmented<EmbedAlign> label={t('cof.b.style.align')} size="lg" value={style.align} onChange={(align) => set({ align })} options={ALIGNS.map((a) => ({ value: a, label: t(`cof.b.style.align.${a}`) }))} />
              </div>
            </div>
            {style.layout === 'link' && style.size !== 'lg' && <p className="text-[13px] leading-5 text-fg-3">{t('cof.b.linkTouch')}</p>}
            <div className={seg}>
              <div className={heading}>{t('cof.b.style.icon')}</div>
              <Segmented<CoffeeIconName>
                label={t('cof.b.style.icon')}
                size="lg"
                value={style.icon}
                onChange={(icon) => set({ icon })}
                options={COFFEE_ICONS.map((i) => {
                  const Icon = i === 'none' ? null : ICON_OF[i];
                  const name = t(`cof.b.style.icon.${i}`);
                  return { value: i, title: name, label: Icon ? <><Icon aria-hidden className="size-4" /><span className="sr-only">{name}</span></> : name };
                })}
              />
            </div>
            <div>
              <label htmlFor={`${id}-label`} className={heading + ' block'}>{t('cof.b.style.label')}</label>
              <select id={`${id}-label`} value={base.label} onChange={(e) => set({ label: e.target.value as CoffeeLabel })} className={cx('h-12', fieldClass)}>
                {COFFEE_LABELS.map((l) => <option key={l} value={l}>{l === 'custom' ? t('cof.b.style.custom') : t(`cof.e.label.${l}`)}</option>)}
              </select>
              {base.label === 'custom' && (
                <div className="mt-3">
                  <span className="flex justify-between gap-3"><label htmlFor={`${id}-text`} className="text-[15px] font-semibold text-fg">{t('cof.b.style.customText')}</label><span aria-hidden className="num text-fg-3">{t('cof.b.count', { n: [...customText].length, max: BUTTON_TEXT_MAX })}</span></span>
                  <input id={`${id}-text`} value={customText} onChange={(e) => onState({ ...state, customText: e.target.value })} maxLength={BUTTON_TEXT_MAX} placeholder={t('cof.b.style.customPh')} autoComplete="off" aria-invalid={customBad} aria-describedby={`${id}-text-help`} className={cx('cfield mt-1.5 h-12', fieldClass)} />
                  <div id={`${id}-text-help`}>
                    <span className="mt-1.5 block text-fg-3">{t('cof.b.style.customHelp')}{(style.layout === 'card' || style.layout === 'row') && <> {t('cof.b.style.customVia')}</>}</span>
                    {customBad && <span role="alert" className="mt-1 block text-critical-fg">{t('cof.b.style.textBad')}</span>}
                  </div>
                </div>
              )}
            </div>
            <StyleControls key={state.resets} value={look} onChange={(l) => onState({ ...state, look: l })} kind="coffee" size="lg" />
            {(style.layout === 'card' || style.layout === 'row') && (
              <div className="space-y-1">
                <label className="flex min-h-11 items-center gap-3 text-[15px] text-fg"><input type="checkbox" className="size-5" checked={style.note} onChange={(e) => set({ note: e.target.checked })} />{t('cof.b.style.note')}</label>
                <label className="flex min-h-11 items-center gap-3 text-[15px] text-fg"><input type="checkbox" className="size-5" checked={style.via} disabled={style.label === 'custom'} onChange={(e) => set({ via: e.target.checked })} />{t('cof.b.style.via')}</label>
              </div>
            )}
            <div className={seg}>
              <div className={heading}>{t('cof.b.style.width')}</div>
              <Segmented<(typeof COFFEE_WIDTHS)[number]>
                label={t('cof.b.style.width')}
                size="lg"
                value={state.width}
                onChange={(width) => onState({ ...state, width })}
                options={COFFEE_WIDTHS.map((w) => ({ value: w, label: w === 'auto' ? `${t('dev.th.auto')} (${layoutWidth === 'full' ? t('dev.w.full') : layoutWidth})` : w === 'full' ? t('dev.w.full') : w }))}
              />
            </div>
            <div className={seg}>
              <div className={heading}>{t('cof.b.style.target')}</div>
              <Segmented<'ipfs' | 'web'> label={t('cof.b.style.target')} size="lg" value={state.target} onChange={(target) => onState({ ...state, target })} options={[{ value: 'ipfs', label: t('cof.b.style.toIpfs') }, { value: 'web', label: t('cof.b.style.toWeb') }]} />
            </div>
            <Snip label={t('cof.b.style.html')} text={coffeeHtmlLink(href, style, label)} help={t('cof.b.style.htmlHelp')} />
            <Snip label={t('cof.b.style.markdown')} text={coffeeMarkdown(href, label, page.name)} />
            <Snip label={t('cof.b.style.url')} text={coffeeEmbedUrl(COFFEE_WEB_ORIGIN, payload, style)} />
            <button type="button" onClick={reset} className="cbtn cbtn-line">{t('cof.b.style.reset')}</button>
          </fieldset>
        </Reveal>
      </div>
    </div>
  );
}

function Snip({ label, text, help }: { label: string; text: string; help?: string }) {
  const t = useT();
  return (
    <div className="min-w-0">
      <div className="mb-1.5 text-[15px] font-semibold leading-[22px] text-fg">{label}</div>
      <LinkField text={text} what={label} copyLabel={t('cof.b.copyOf', { what: label })} size="md" />
      {help && <p className="mt-1.5 text-[13px] leading-5 text-fg-3">{help}</p>}
    </div>
  );
}
