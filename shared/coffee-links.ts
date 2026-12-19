/**
 * The four kinds of Shielded Coffee link a creator can share (the builder's "Link style"):
 *
 *   full     /coffee#<v1 payload>   the page in the link; nothing stored; works on the IPFS copy
 *   compact  /coffee#<v2 payload>   the same, in about two thirds of the length (shared/anomapay.ts)
 *   ens      /coffee/<name>.eth     the Pay Address from the name's `anomapay` ENS text record, read
 *                                   through Gnoma's API; USDT on BNB Chain, amounts 1/3/5 or ?a=
 *   short    /c/<code>              a page stored on Gnoma's server (integrations/link-api/coffee.ts)
 *
 * However a page arrives, the tip page shows it through the same tipTarget, so the fingerprint the
 * payer checks always comes from the address the page pays.
 */
import { checkCoffeePage, COFFEE_NAME_MAX, COFFEE_WEB_ORIGIN, isAmount, type CoffeePage } from './anomapay';

export type LinkStyle = 'full' | 'compact' | 'ens' | 'short';
export const LINK_STYLES: readonly LinkStyle[] = ['full', 'compact', 'ens', 'short'];

/** Languages a stored short link remembers ('' is English, no prefix). */
export const COFFEE_SHORT_LANGS: readonly string[] = ['', 'zh', 'ko', 'vi'];
/** A short code: 6 to 8 base62 characters. */
export const COFFEE_SHORT_CODE = /^[0-9A-Za-z]{6,8}$/;

/** What GET /api/v2/coffee/ens/<name> answers: the name, its Pay Address and that address's fingerprint, nothing else. */
export interface CoffeeEnsAnswer {
  name: string;
  address: string;
  head: string;
  tail: string;
}

/** What an ENS name link's page asks for unless the link says otherwise. */
export const COFFEE_ENS_TOKEN = 'bsc:usdt';
export const COFFEE_ENS_AMOUNTS: readonly string[] = ['1', '3', '5'];

/**
 * A name an ENS link may carry: lower case, ending in .eth, no spaces, slashes, `?`, `#` or `%`.
 * Gnoma's Worker normalizes and checks it fully (ENS normalization; integrations/link-api); this only keeps a link
 * well-formed in the builder and on the tip page.
 */
export const COFFEE_ENS_NAME = /^[^\s/?#%A-Z]{1,250}\.eth$/u;

/**
 * Whether an ENS name can be a tip page's name: the page shows the name as its name, and
 * checkCoffeePage allows at most COFFEE_NAME_MAX characters, .eth included. Longer names are valid
 * ENS names but cannot make a tip page, so the builder refuses them rather than hand out a link
 * whose every payer would be told the name has no tip address.
 */
export const coffeeEnsNameFits = (name: string): boolean => name.trim().length <= COFFEE_NAME_MAX;

/** The tip page an ENS name link shows for a lookup's answer, through the same checkCoffeePage as any link; null if it cannot be one. */
export const coffeeEnsPage = (answer: CoffeeEnsAnswer, amounts: readonly string[]): CoffeePage | null =>
  checkCoffeePage({ to: answer.address, name: answer.name, token: COFFEE_ENS_TOKEN, amounts: [...amounts] });

const prefixOf = (lang?: string) => (lang && /^(zh|ko|vi)$/.test(lang) ? `/${lang}` : '');

/** `?a=2,5` from a page's amounts, or nothing when they are the default 1, 3, 5. */
export function coffeeEnsQuery(amounts: readonly string[]): string {
  const clean = amounts.filter(isAmount).slice(0, 4);
  if (clean.length === 0 || clean.join(',') === COFFEE_ENS_AMOUNTS.join(',')) return '';
  return `?a=${clean.join(',')}`;
}

/** https://exploreanoma.com[/zh]/coffee/<name>.eth[?a=…] */
export function coffeeEnsLink(name: string, o: { lang?: string; amounts?: readonly string[]; origin?: string } = {}): string {
  return `${o.origin ?? COFFEE_WEB_ORIGIN}${prefixOf(o.lang)}/coffee/${name}${coffeeEnsQuery(o.amounts ?? COFFEE_ENS_AMOUNTS)}`;
}

/** The amounts an ENS link's `?a=` asks for (one to four valid amounts), else the default 1, 3, 5. */
export function coffeeEnsAmounts(search: string): string[] {
  const raw = new URLSearchParams(search).get('a');
  const list = raw ? raw.split(',').map((a) => a.trim()) : [];
  return list.length >= 1 && list.length <= 4 && list.every(isAmount) ? list : [...COFFEE_ENS_AMOUNTS];
}

/** https://exploreanoma.com/c/<code> */
export const coffeeShortLink = (code: string, origin: string = COFFEE_WEB_ORIGIN): string => `${origin}/c/${code}`;
