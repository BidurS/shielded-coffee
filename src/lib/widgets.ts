/*
 * The Shielded Coffee button (pages/CoffeeButton.tsx, framed at /embed/coffee#<page>), the options a
 * host can set on it, and the snippets the builder hands out. Kept free of React and of path aliases,
 * so the tests can import it.
 *
 * The button reads nothing at all: its whole content is in the URL fragment, which no server sees.
 *
 * Options. Every option is presentation only and every value arrives in a URL anyone can write, so
 * one strict allow-list parser reads them all: unknown keys are ignored, a value that is not exactly
 * one the table allows falls back to its default (never echoed), enums come from frozen lists,
 * flags take only the literal "0", colours are 3 or 6 hex digits, and the one free-text option (the
 * button's own words) is length-capped and refused when it carries invisible characters or looks like
 * an address, a URL or a handle. Nothing here can change where a tip goes: the button's link is built
 * from the fragment alone (lib/coffeeHref.ts), and the tip page reads no query at all.
 *
 * (Extracted from the Gnoma Explorer, where the same module also serves its data widgets; only the
 * coffee button's half is here.)
 */
import { isLocale } from '../../shared/i18n/locales';
import { UNSAFE_TEXT } from '../../shared/text';

/** Look options a host can set. */
export const EMBED_THEMES = ['auto', 'light', 'dark', 'dim', 'contrast', 'aurora'] as const;
export type EmbedTheme = (typeof EMBED_THEMES)[number];
export const RADII = ['none', 'sm', 'md', 'lg', 'full'] as const;
export type EmbedRadius = (typeof RADII)[number];
/** Corners inside the coffee button's frame (card, button, icon tile). */
export const RADIUS_PX: Readonly<Record<EmbedRadius, number>> = Object.freeze({ none: 0, sm: 6, md: 10, lg: 14, full: 9999 });
/** Corners of the <iframe> itself; md is the 12 px every snippet has always had. */
export const FRAME_RADIUS_PX: Readonly<Record<EmbedRadius, number>> = Object.freeze({ none: 0, sm: 6, md: 12, lg: 16, full: 28 });

export const COFFEE_LAYOUT_NAMES = ['card', 'row', 'button', 'link'] as const;
export type CoffeeLayout = (typeof COFFEE_LAYOUT_NAMES)[number];
export const COFFEE_SIZES = ['sm', 'md', 'lg'] as const;
export type CoffeeSize = (typeof COFFEE_SIZES)[number];
export const COFFEE_LABELS = ['tip', 'coffee', 'support', 'thanks', 'custom'] as const;
export type CoffeeLabel = (typeof COFFEE_LABELS)[number];
export const COFFEE_ICONS = ['coffee', 'heart', 'sparkles', 'gift', 'zap', 'none'] as const;
export type CoffeeIcon = (typeof COFFEE_ICONS)[number];
export const ALIGNS = ['start', 'center', 'end'] as const;
export type EmbedAlign = (typeof ALIGNS)[number];

/**
 * Frame width and height per coffee layout and size: one table, so the snippet is deterministic.
 * Each holds its content at a touch screen's 44 px button (pointer-coarse:min-h-11) with the focus
 * ring's 4 px (2 px offset, 2 px outline) on both sides; the card also holds a two-line note.
 */
export const COFFEE_LAYOUTS: Readonly<Record<CoffeeLayout, Readonly<{ width: EmbedWidth; height: Readonly<Record<CoffeeSize, number>> }>>> = Object.freeze({
  card: Object.freeze({ width: 360, height: Object.freeze({ sm: 148, md: 156, lg: 176 }) }),
  row: Object.freeze({ width: 'full' as const, height: Object.freeze({ sm: 64, md: 72, lg: 84 }) }),
  button: Object.freeze({ width: 240, height: Object.freeze({ sm: 52, md: 56, lg: 68 }) }),
  link: Object.freeze({ width: 240, height: Object.freeze({ sm: 32, md: 36, lg: 44 }) }),
});
export const coffeeFrameHeight = (layout: CoffeeLayout, size: CoffeeSize): number => COFFEE_LAYOUTS[layout].height[size];

/** An accent colour: 3 or 6 hex digits, with or without '#'. */
export const ACCENT_RE = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i;
export const BUTTON_TEXT_MAX = 24;

// ─── Parameters ──────────────────────────────────────────────────

/** The one order parameters are written in, so the same choices always give the same address. lang stays last. */
export const PARAM_ORDER = ['layout', 'size', 'label', 'text', 'icon', 'align', 'radius', 'note', 'via', 'accent', 'bg', 'theme', 'lang'] as const;
export type EmbedParam = (typeof PARAM_ORDER)[number];

const oneOf = <T extends string>(list: readonly T[], raw: unknown, def: T): T => (typeof raw === 'string' && (list as readonly string[]).includes(raw) ? (raw as T) : def);

/** '#rrggbb' (lower case) for 3 or 6 hex digits with or without '#' (or a percent-encoded '%23'); undefined for anything else. */
export function normalizeAccent(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const m = ACCENT_RE.exec(raw.replace(/^%23/i, ''));
  if (!m) return undefined;
  const h = m[1].toLowerCase();
  return `#${h.length === 3 ? [...h].map((c) => c + c).join('') : h}`;
}

/**
 * The coffee button's own words, cleaned, or null when they may not be shown: NFC, trimmed, inner
 * whitespace collapsed, 1 to 24 characters (code points), no invisible or control characters
 * (UNSAFE_TEXT, checked before any whitespace is collapsed), and nothing that reads as an address,
 * a URL, a handle or an amount:
 *  - no digit of any script (so no amount, no address, no hex run), checked on the NFKC form, which
 *    folds fullwidth and other compatibility forms (０ｘ, ＠, ．) to their ASCII look-alikes;
 *  - on that NFKC form, no "0x", "://", "www.", "<", ">" or "@", and no dot between two letters (a domain);
 *  - letters from at most one of Latin, Greek and Cyrillic, whose look-alikes ("рayраl") spoof each other;
 *  - no token or coin name (USDT, USDC, BNB, ETH, …), so the button cannot name a token other than
 *    the one the tip page asks for.
 * The tip page shows the real amounts, token and Pay Address whatever the button says.
 */
export function cleanButtonText(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const nfc = raw.normalize('NFC');
  if (UNSAFE_TEXT.test(nfc)) return null;
  const s = nfc.trim().replace(/\s+/gu, ' ');
  const n = [...s].length;
  if (n < 1 || n > BUTTON_TEXT_MAX) return null;
  const k = s.normalize('NFKC');
  if (/\p{N}/u.test(k) || /0x|:\/\/|www\.|[<>@]/i.test(k) || /\p{L}[.\u3002\uFF0E\uFF61]\p{L}/u.test(k)) return null;
  const scripts = [/\p{Script=Latin}/u, /\p{Script=Greek}/u, /\p{Script=Cyrillic}/u].filter((re) => re.test(k)).length;
  if (scripts > 1) return null;
  if (TOKEN_WORD.test(k)) return null;
  return s;
}

/** Token and coin names a button's own words may not contain (whole words, any case). */
const TOKEN_WORD = /(?<![\p{L}])(?:usdt0?|usdc|usd1|usde|dai|busd|fdusd|bnb|wbnb|eth|weth|btc|wbtc|xan|sol|tether|bitcoin|ether(?:eum)?|binance)(?![\p{L}])/iu;
export const isSafeLabel = (text: unknown): boolean => cleanButtonText(text) !== null;

/** What every widget shares: look, language. */
interface CommonOptions {
  theme: EmbedTheme;
  /** '#rrggbb'; absent: the theme's own colours. */
  accent?: string;
  /** Only under an explicit theme: the host's background shows through. */
  bg?: 'transparent';
  lang: string;
}

/** The coffee button's look, every option resolved. */
export interface CoffeeStyle extends CommonOptions {
  layout: CoffeeLayout;
  size: CoffeeSize;
  label: CoffeeLabel;
  /** Only with label 'custom', and only when cleanButtonText accepts it. */
  text?: string;
  icon: CoffeeIcon;
  align: EmbedAlign;
  radius: EmbedRadius;
  note: boolean;
  via: boolean;
}

function common(o: { theme?: unknown; accent?: unknown; bg?: unknown; lang?: unknown }): CommonOptions {
  const theme = oneOf(EMBED_THEMES, o.theme, 'auto');
  const accent = normalizeAccent(o.accent);
  const out: CommonOptions = { theme, lang: isLocale(o.lang) ? o.lang : 'en' };
  if (accent) out.accent = accent;
  // A transparent widget is legible only on a host background of its own theme's kind, which
  // "auto" cannot promise: there it stays opaque.
  if (o.bg === 'transparent' && theme !== 'auto') out.bg = 'transparent';
  return out;
}

/** What a param reads as a flag: only the literal "0"; "00", "true", "no" are nothing. */
const flagOff = (q: URLSearchParams, name: EmbedParam) => q.get(name) === '0';

export type CoffeeStyleInput = Partial<CoffeeStyle>;

/** The coffee button's look from typed values; label 'custom' without acceptable text is the 'tip' preset. */
export function normalizeCoffeeStyle(o: CoffeeStyleInput = {}): CoffeeStyle {
  const text = o.label === 'custom' ? cleanButtonText(o.text) : null;
  const out: CoffeeStyle = {
    ...common(o),
    layout: oneOf(COFFEE_LAYOUT_NAMES, o.layout, 'card'),
    size: oneOf(COFFEE_SIZES, o.size, 'md'),
    label: o.label === 'custom' ? (text ? 'custom' : 'tip') : oneOf(COFFEE_LABELS, o.label, 'tip'),
    icon: oneOf(COFFEE_ICONS, o.icon, 'coffee'),
    align: oneOf(ALIGNS, o.align, 'start'),
    radius: oneOf(RADII, o.radius, 'md'),
    note: o.note !== false,
    // With the creator's own words the real token line is always kept, so the text cannot stand in for it.
    via: o.via !== false || !!text,
  };
  if (text) out.text = text;
  return out;
}

/** The coffee button's look from its address's query. Strict, never throws; nothing here reaches the tip link. */
export function parseCoffeeStyle(q: URLSearchParams): CoffeeStyle {
  return normalizeCoffeeStyle({
    theme: q.get('theme') as EmbedTheme,
    accent: q.get('accent') ?? undefined,
    bg: q.get('bg') === 'transparent' ? 'transparent' : undefined,
    lang: q.get('lang') ?? undefined,
    layout: q.get('layout') as CoffeeLayout,
    size: q.get('size') as CoffeeSize,
    label: q.get('label') as CoffeeLabel,
    text: q.get('text') ?? undefined,
    icon: q.get('icon') as CoffeeIcon,
    align: q.get('align') as EmbedAlign,
    radius: q.get('radius') as EmbedRadius,
    note: !flagOff(q, 'note'),
    via: !flagOff(q, 'via'),
  });
}

/**
 * The query of a widget's own address: location.search, or on the IPFS copy (hash routing,
 * /#/embed/coffee?theme=dark#<page>) the text between the hash route's first '?' and the next '#'.
 */
export function embedQuery(loc: { search: string; hash: string }): URLSearchParams {
  if (loc.search) return new URLSearchParams(loc.search);
  if (!loc.hash.startsWith('#/')) return new URLSearchParams();
  return new URLSearchParams((loc.hash.split('?')[1] ?? '').split('#')[0]);
}

function commonValues(o: CommonOptions): Partial<Record<EmbedParam, string>> {
  return {
    accent: o.accent?.slice(1),
    bg: o.bg,
    theme: o.theme !== 'auto' ? o.theme : undefined,
    lang: o.lang !== 'en' ? o.lang : undefined,
  };
}

function coffeeValues(s: CoffeeStyle): Partial<Record<EmbedParam, string>> {
  return {
    layout: s.layout !== 'card' ? s.layout : undefined,
    size: s.size !== 'md' ? s.size : undefined,
    label: s.label !== 'tip' ? s.label : undefined,
    text: s.label === 'custom' ? s.text : undefined,
    icon: s.icon !== 'coffee' ? s.icon : undefined,
    align: s.align !== 'start' ? s.align : undefined,
    radius: s.radius !== 'md' ? s.radius : undefined,
    note: s.note ? undefined : '0',
    via: s.via ? undefined : '0',
    ...commonValues(s),
  };
}

// ─── Colour and contrast (WCAG 2.x) ──────────────────────────────

/** Relative luminance of '#rgb' or '#rrggbb' (WCAG 2.x); NaN when it is not a hex colour. */
export function relativeLuminance(hex: string): number {
  const h = normalizeAccent(hex.trim());
  if (!h) return NaN;
  const ch = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * ch[0] + 0.7152 * ch[1] + 0.0722 * ch[2];
}

/** Contrast ratio between two hex colours, 1 to 21; NaN when either is not a hex colour. */
export function contrastRatio(a: string, b: string): number {
  const la = relativeLuminance(a);
  const lb = relativeLuminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

/** Black or white, whichever reads better on `hex` (always at least about 4.58:1). */
export const contrastText = (hex: string): '#000000' | '#ffffff' => (contrastRatio(hex, '#000000') >= contrastRatio(hex, '#ffffff') ? '#000000' : '#ffffff');

/** '#rrggbb' → 'r g b' for an rgb() with alpha. */
export const rgbOf = (hex: string): string => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(' ');

/** The theme surfaces, for builders that show contrast before the widget is framed (keep in step with index.css). */
export const THEME_SURFACES: Readonly<Record<Exclude<EmbedTheme, 'auto'>, string>> = Object.freeze({ light: '#ffffff', dark: '#151a21', dim: '#1c2129', aurora: '#141833', contrast: '#ffffff' });

/** Contrast an accent needs: 3:1 as a fill (WCAG 1.4.11; below it the coffee button gets a border), 4.5:1 as link text on a data widget. */
export const FILL_CONTRAST = 3;
export const TEXT_CONTRAST = 4.5;

export const MIN_FRAME_HEIGHT = 60;
export const MAX_FRAME_HEIGHT = 2000;
export const clampHeight = (n: unknown): number => Math.min(MAX_FRAME_HEIGHT, Math.max(MIN_FRAME_HEIGHT, Math.round(Number(n)) || MIN_FRAME_HEIGHT));
export const MIN_FRAME_WIDTH = 200;
export const MAX_FRAME_WIDTH = 1200;
export const FRAME_WIDTHS = ['full', '240', '320', '360', '480', '640'] as const;

/** Width of the frame: the host's column, or a fixed number of CSS pixels (200 to 1200). */
export type EmbedWidth = 'full' | number;
const widthAttr = (w: EmbedWidth | undefined) => (w === undefined || w === 'full' || !Number.isFinite(Number(w)) ? '100%' : String(Math.min(MAX_FRAME_WIDTH, Math.max(MIN_FRAME_WIDTH, Math.round(Number(w))))));

// ─── Resize (resize=1) ───────────────────────────────────────────

export const RESIZE_MESSAGE = 'gnoma:embed-size';

/**
 * The widget's side of resize=1: report(height) posts {type, v: 1, height} at most once per frame
 * and only when the clamped height changed. Outbound only; the widget listens to nothing.
 */
export function sizeReporter(post: (msg: { type: typeof RESIZE_MESSAGE; v: 1; height: number }) => void, schedule: (fn: () => void) => void): (height: number) => void {
  let last = -1;
  let pending: number | null = null;
  return (height: number) => {
    const first = pending === null;
    pending = clampHeight(Math.ceil(height));
    if (!first) return;
    schedule(() => {
      const h = pending!;
      pending = null;
      if (h === last) return;
      last = h;
      post({ type: RESIZE_MESSAGE, v: 1, height: h });
    });
  };
}

// ─── Snippets ────────────────────────────────────────────────────

export const escapeAttr = (s: string) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
export const escapeHtml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
/** Text for inside a Markdown link's [ ] (or a URL's ( )): no character can end it early or start code. */
export const escapeMarkdown = (s: string) => s.replace(/[\\[\]()`*_<>!]/g, (c) => `\\${c}`);
/** A URL for inside a Markdown link's ( ): parentheses and spaces percent-encoded. */
const markdownUrl = (u: string) => u.replace(/[()\s]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase().padStart(2, '0')}`);

/**
 * The <iframe> to paste. The attributes, each for a reason:
 *  - title: required for the frame to be announced (WCAG 4.1.2); never empty.
 *  - loading="lazy": a widget below the fold costs nothing until it is scrolled to.
 *  - sandbox: scripts and same-origin so the widget can run (it is on the tip page's origin, not
 *    the host's, so this grants it nothing on the host page); popups, and
 *    popups free of the sandbox, so its link opens the tip page in a normal new tab. No forms,
 *    no top navigation, no downloads: the widget never needs them.
 *  - referrerpolicy="strict-origin-when-cross-origin": the host serving the button learns which
 *    site it is on, never the host page's path or query.
 *  - style: from fixed values only (corners from the radius table, a transparent background and,
 *    with it, color-scheme:light so the frame never gets an opaque backdrop).
 */
export function frame(src: string, title: string, width: EmbedWidth | undefined, height: number, radiusPx: number = FRAME_RADIUS_PX.md, transparent = false, id?: string): string {
  // Transparent: the frame and its page both say light, so browsers never paint an opaque backdrop
  // behind the widget whatever scheme the host page declares (look.ts useTransparent).
  const style = `border:0;border-radius:${Math.max(0, Math.round(radiusPx))}px;max-width:100%${transparent ? ';background:transparent;color-scheme:light' : ''}`;
  return `<iframe${id ? ` id="${escapeAttr(id)}"` : ''} src="${escapeAttr(src)}" title="${escapeAttr(title)}" width="${widthAttr(width)}" height="${clampHeight(height)}" style="${style}" loading="lazy" sandbox="allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox" referrerpolicy="strict-origin-when-cross-origin"></iframe>`;
}

const titleOr = (title: string | undefined, fallback: string) => (title && title.trim() ? title.trim() : fallback);

/** The query in PARAM_ORDER; empty values (defaults) are left out. */
export function appendParams(values: Partial<Record<EmbedParam, string>>): string {
  const q = new URLSearchParams();
  for (const name of PARAM_ORDER) {
    const v = values[name];
    if (v !== undefined && v !== '') q.set(name, v);
  }
  return q.toString();
}

// ─── The Shielded Coffee button ──────────────────────────────────

/** The Shielded Coffee button: a small card that opens the creator's tip page in a new tab. */
export const COFFEE_WIDGET = { title: 'Shielded Coffee tip button', height: 156 } as const;

/**
 * /embed/coffee with the look in the query and the page in the fragment. On the IPFS copy
 * (hashRoute) the route is in the fragment, so the query sits inside it, before the page:
 * `/#/embed/coffee?<query>#<page>`. coffeePayloadOf takes the text after the last '#', so the
 * query can never reach the page.
 */
export function coffeeEmbedUrl(origin: string, payload: string, style: CoffeeStyleInput = {}, o: { hashRoute?: boolean } = {}): string {
  const s = appendParams(coffeeValues(normalizeCoffeeStyle(style)));
  return `${origin}${o.hashRoute ? '/#' : ''}/embed/coffee${s ? `?${s}` : ''}#${payload}`;
}

/** The coffee frame's size for a look, and its corners. */
export function coffeeFrame(style: CoffeeStyleInput = {}, width?: EmbedWidth): { width: EmbedWidth; height: number; radius: number } {
  const s = normalizeCoffeeStyle(style);
  return { width: width ?? COFFEE_LAYOUTS[s.layout].width, height: coffeeFrameHeight(s.layout, s.size), radius: FRAME_RADIUS_PX[s.radius] };
}

/** The <iframe> for the coffee button, with the same attributes as every other widget (see frame). */
export function coffeeIframeSnippet(origin: string, payload: string, style: CoffeeStyleInput = {}, o: { title?: string; width?: EmbedWidth; height?: number; hashRoute?: boolean } = {}): string {
  const s = normalizeCoffeeStyle(style);
  const f = coffeeFrame(s, o.width);
  return frame(coffeeEmbedUrl(origin, payload, s, o), titleOr(o.title, COFFEE_WIDGET.title), f.width, o.height ?? f.height, f.radius, s.bg === 'transparent');
}

/** A glyph per icon for the HTML link, which renders on the host where the widget's icon set is not available. */
export const COFFEE_GLYPHS: Readonly<Record<CoffeeIcon, string>> = Object.freeze({ coffee: '☕', heart: '♥', sparkles: '✨', gift: '🎁', zap: '⚡', none: '' });
/** Padding and type size of the coffee button per size (the widget and the HTML link use the same). */
export const COFFEE_SIZE_STYLE: Readonly<Record<CoffeeSize, Readonly<{ font: number; padY: number; padX: number; height: number; icon: number }>>> = Object.freeze({
  sm: Object.freeze({ font: 13, padY: 8, padX: 12, height: 36, icon: 14 }),
  md: Object.freeze({ font: 14, padY: 10, padX: 16, height: 40, icon: 15 }),
  lg: Object.freeze({ font: 16, padY: 13, padX: 20, height: 48, icon: 18 }),
});
/** The default fill when no accent is chosen (the HTML link has no theme to borrow from). */
export const COFFEE_DEFAULT_FILL = '#111111';

/**
 * A styled HTML link for hosts that take HTML but no frames (WordPress or Ghost HTML cards, email):
 * every style value from the validated look; label and link escaped. Stripped of its style, it is
 * still a working plain link.
 */
export function coffeeHtmlLink(href: string, style: CoffeeStyleInput, label: string): string {
  const s = normalizeCoffeeStyle(style);
  const z = COFFEE_SIZE_STYLE[s.size];
  const fill = s.accent ?? COFFEE_DEFAULT_FILL;
  const glyph = COFFEE_GLYPHS[s.icon];
  const css = `display:inline-flex;align-items:center;gap:6px;padding:${z.padY}px ${z.padX}px;border-radius:${RADIUS_PX[s.radius]}px;background:${fill};color:${contrastText(fill)};font:600 ${z.font}px/1 system-ui,sans-serif;text-decoration:none`;
  return `<a href="${escapeAttr(href)}" target="_blank" rel="noopener noreferrer" style="${css}">${glyph ? `${glyph} ` : ''}${escapeHtml(label)}</a>`;
}

/** The coffee link in Markdown: `[<label> – <name>](<tip link>)`. */
export const coffeeMarkdown = (href: string, label: string, name: string): string =>
  `[${escapeMarkdown(`${label} – ${name}`)}](${markdownUrl(href)})`;

/** JSON for inside a <script>: no '<' can close the element early. */
const scriptJson = (v: string) => JSON.stringify(v).replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');

/**
 * The host's side of resize=1, copied into and owned by the host page (Gnoma serves no script to
 * hosts): it takes a height only from the widget's own origin and its own frame, of the right type
 * and version, an integer, and clamps it again.
 */
export function resizeHostScript(origin: string, frameId: string): string {
  return `<script>(function(){var O=${scriptJson(origin)},f=document.getElementById(${scriptJson(frameId)});if(!f)return;addEventListener("message",function(e){var d=e.data;if(e.origin!==O||e.source!==f.contentWindow||!d||d.type!=="${RESIZE_MESSAGE}"||d.v!==1||!Number.isInteger(d.height))return;f.style.height=Math.min(${MAX_FRAME_HEIGHT},Math.max(${MIN_FRAME_HEIGHT},d.height))+"px"})})();</script>`;
}
