/**
 * Where the Shielded Coffee button (pages/CoffeeButton.tsx) sends a reader: the creator's tip page
 * on this same site, built from the URL fragment alone. It takes no look option at all, so no
 * parameter a host (or anyone copying the snippet) sets can change where a tip goes, the token or
 * the amounts: those come only from the page in the fragment, which the tip page checks again
 * (shared/anomapay.ts readCoffeeHash). Free of React and path aliases, so the tests import it.
 */
import { coffeePayloadOf } from '../../shared/anomapay';
import { withLocale, type Locale } from '../../shared/i18n/locales';

export function coffeeHref(o: { site: string; pathname: string; hashRouter: boolean; locale: Locale; hash: string }): string {
  const route = `${withLocale('/coffee', o.locale)}#${coffeePayloadOf(o.hash)}`;
  return o.hashRouter ? `${o.site}${o.pathname}#${route}` : `${o.site}${route}`;
}
