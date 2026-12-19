import { Coffee as CoffeeIcon, Gift, Heart, Lock, Sparkles, Zap, type LucideIcon } from 'lucide-react';
import { useMemo, useRef, type CSSProperties, type ReactNode } from 'react';
import { useLocation } from 'react-router-dom';
import { readCoffeeHash, tokenLabel } from '@shared/anomapay';
import { useI18n } from '@/i18n/context';
import { HASH_ROUTER } from '@/i18n/boot';
import { useSizeReports, useThemeSurface, useTransparent } from '@/components/embed/look';
import { coffeeHref } from '@/lib/coffeeHref';
import { COFFEE_SIZE_STYLE, contrastRatio, contrastText, embedQuery, FILL_CONTRAST, parseCoffeeStyle, RADIUS_PX, TEXT_CONTRAST, type CoffeeIcon as IconName } from '@/lib/widgets';

const SITE = typeof location === 'undefined' ? '' : location.origin;
const ICONS: Record<Exclude<IconName, 'none'>, LucideIcon> = { coffee: CoffeeIcon, heart: Heart, sparkles: Sparkles, gift: Gift, zap: Zap };
const JUSTIFY = { start: 'justify-start', center: 'justify-center', end: 'justify-end' } as const;
/** The focus ring never depends on the accent: the theme's ink, offset from the button. */
const ring = 'outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-fg';

/**
 * The Shielded Coffee button (/embed/coffee#<page>), loaded only for that widget so the data widgets
 * never download AnomaPay's code: the creator's name and note from the fragment, and a link that
 * opens their tip page in a new tab on this same site (the hash route on the IPFS copy). No request at all.
 *
 * The query (?layout=, ?accent=, ?label=, … lib/widgets.ts parseCoffeeStyle) changes how the button
 * looks and nothing else: the link is built by coffeeHref from the fragment alone, no style value is
 * passed on to the tip page, and the tip page reads no query, so it always shows its own warning,
 * fingerprint, amounts, token and Pay Address from the page in the link.
 */
export default function CoffeeButton() {
  const { hash } = useLocation();
  const { t, locale } = useI18n();
  const page = useMemo(() => readCoffeeHash(hash), [hash]);
  const query = useMemo(() => embedQuery(location), []);
  const style = useMemo(() => parseCoffeeStyle(query), [query]);
  const surface = useThemeSurface(style.theme);
  useTransparent(style.bg === 'transparent');
  // ?resize=1, as on the data widgets: the frame is told the content's height. The root then has
  // no minimum height (min-h-screen would report the frame's own height and never let it shrink).
  const root = useRef<HTMLDivElement>(null);
  const fit = query.get('resize') === '1';
  useSizeReports(fit, root);
  const fill = fit ? '' : 'min-h-screen';
  if (!page) return <div ref={root} className={`flex ${fill} items-center bg-surface text-fg`}><p className="p-4 text-[13px] text-fg-2">{t('cof.e.bad')}</p></div>;

  const href = coffeeHref({ site: SITE, pathname: location.pathname, hashRouter: HASH_ROUTER, locale, hash });
  const title = page.name;
  const symbol = (page.token.split(':')[1] ?? page.token).toUpperCase();
  // The chain is in the title and the description, the visible line stays short.
  const chain = tokenLabel(page.token);
  const label = style.label === 'custom' && style.text ? style.text : t(`cof.e.label.${style.label === 'custom' ? 'tip' : style.label}`);
  const via = t('cof.e.via', { symbol });
  const z = COFFEE_SIZE_STYLE[style.size];
  const radius = RADIUS_PX[style.radius];
  const { accent } = style;
  // Under 3:1 against the surface (or a surface that cannot be read) the fill gets an outline of the theme's ink (WCAG 1.4.11).
  const weak = !!accent && (!surface || !(contrastRatio(accent, surface) >= FILL_CONTRAST));
  const vars = { '--brand': accent ?? 'var(--fg)', '--brand-fg': accent ? contrastText(accent) : 'var(--bg)' } as CSSProperties;
  const Icon = style.icon === 'none' ? null : ICONS[style.icon];
  const icon = (size: number) => (Icon ? <Icon aria-hidden style={{ width: size, height: size }} className="shrink-0" /> : null);
  // The button's name says where it goes; the name is not shown in the button and link layouts, so it is in the name there.
  const named = style.layout === 'button' || style.layout === 'link';
  const aria = t('emb.newTab', { text: named ? `${label} – ${page.name}` : label });
  const hiddenVia = style.via ? chain : `${via} (${chain})`;

  const button = (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      aria-label={aria}
      aria-description={hiddenVia}
      title={named ? aria : hiddenVia}
      // The height as a property, so the 44 px touch minimum (pointer-coarse) can win over it.
      className={`inline-flex min-h-(--h) max-w-full items-center justify-center gap-1.5 font-semibold transition hover:opacity-90 pointer-coarse:min-h-11 ${ring}`}
      style={{ '--h': `${z.height}px`, background: 'var(--brand)', color: 'var(--brand-fg)', border: weak ? '1px solid var(--fg)' : undefined, borderRadius: radius, padding: `0 ${z.padX}px`, fontSize: z.font } as CSSProperties}
    >
      {icon(z.icon)}
      <span className="truncate">{label}</span>
    </a>
  );
  const tile = (size: number) =>
    Icon && (
      <span aria-hidden className="inline-flex shrink-0 items-center justify-center" style={{ width: size, height: size, background: 'var(--brand)', color: 'var(--brand-fg)', border: weak ? '1px solid var(--fg)' : undefined, borderRadius: Math.min(radius, size / 2) }}>
        {icon(Math.round(size / 2))}
      </span>
    );
  const shell = (cls: string, children: ReactNode) => (
    <div ref={root} className={`flex ${fill} ${style.bg === 'transparent' ? 'bg-transparent' : 'bg-surface'} text-fg ${cls}`} style={vars}>
      {children}
    </div>
  );

  switch (style.layout) {
    case 'link': {
      // Text on the surface: the accent only where it reads as text (4.5:1), else the theme's ink.
      const color = accent && surface && contrastRatio(accent, surface) >= TEXT_CONTRAST ? accent : 'var(--fg)';
      return shell(`items-stretch p-1 ${JUSTIFY[style.align]}`, (
        <a href={href} target="_blank" rel="noopener noreferrer" aria-label={aria} title={aria} className={`inline-flex max-w-full items-center gap-1.5 rounded-sm py-1.5 font-medium underline underline-offset-2 ${ring}`} style={{ color, fontSize: z.font }}>
          {icon(z.icon)}
          <span className="truncate">{label}</span>
        </a>
      ));
    }
    case 'button':
      return shell(`items-center px-1 ${JUSTIFY[style.align]}`, button);
    case 'row':
      return shell('items-center gap-3 px-4', (
        <>
          {/* The row is one strip: the name always starts it (align would leave it floating mid-strip). */}
          <div className="flex min-w-0 flex-1 items-center gap-3">
            {tile(style.size === 'sm' ? 28 : style.size === 'md' ? 32 : 40)}
            <div className="min-w-0">
              <h1 title={`${title} · ${chain}`} className="truncate font-semibold tracking-tight" style={{ fontSize: z.font + 1 }}>{title}</h1>
              {style.note && style.size !== 'sm' && page.note && <p title={page.note} className="truncate text-[13px] text-fg-2 max-[419px]:hidden">{page.note}</p>}
              {style.via && style.size === 'lg' && <p className="truncate text-[13px] text-fg-3 max-[479px]:hidden">{via}</p>}
            </div>
          </div>
          {button}
        </>
      ));
    default:
      // Fits the fixed frame in every size and language: one title line beside a note, two without; the via line may wrap under the button.
      return shell('flex-col justify-center gap-2.5 px-4 py-3', (
        <>
          {/* Align moves the whole card's content, title included, not the button alone. */}
          <div className={`flex items-center gap-3 ${JUSTIFY[style.align]}`}>
            {tile(style.size === 'sm' ? 36 : style.size === 'md' ? 40 : 44)}
            <div className={`min-w-0 ${style.align === 'center' ? 'text-center' : style.align === 'end' ? 'text-right' : ''}`}>
              <h1 title={`${title} · ${chain}`} className={`${style.note && page.note ? 'line-clamp-1' : 'line-clamp-2'} break-words font-semibold leading-tight tracking-tight`} style={{ fontSize: { sm: 15, md: 16, lg: 18 }[style.size] }}>{title}</h1>
              {style.note && page.note && <p title={page.note} className={`${style.size === 'sm' ? 'line-clamp-1' : 'line-clamp-2'} break-words text-[13px] leading-snug text-fg-2`}>{page.note}</p>}
            </div>
          </div>
          {/* The via line drops under the button rather than being cut. */}
          <div className={`flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 ${JUSTIFY[style.align]}`}>
            {button}
            {style.via && <span title={chain} className="inline-flex min-w-0 items-center gap-1 text-[13px] text-fg-3"><Lock aria-hidden className="size-3.5 shrink-0" /><span className="truncate">{via}</span></span>}
          </div>
        </>
      ));
  }
}
