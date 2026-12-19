/**
 * Messages that ship in a page's own chunk instead of the entry chunk. Every English message in
 * messages/en.ts loads with the first page (keeping the entry chunk small), so a
 * feature that only some pages show keeps its text in a table of all four languages next to it and
 * reads it with lazyT. Same ICU syntax, the same English fallback per key, and the same checks as the
 * main messages (tests/i18n-messages.test.ts adds every table to them).
 *
 * No alias imports (@/, @shared/) on purpose: the repo-root tests import the tables.
 */
import { parse, render, type ArgNames, type Node } from '../../shared/i18n/icu';
import type { Locale, TranslatedLocale } from '../../shared/i18n/locales';

/** English is the source; each translation has exactly its keys (typecheck and tests/i18n-messages.test.ts). */
export type LazyTable<E extends Record<string, string>> = { en: E } & { [L in TranslatedLocale]: { readonly [K in keyof E]: string } };

type LazyArgs<S extends string> = [ArgNames<S>] extends [never] ? [values?: Record<string, never>] : [values: { [N in ArgNames<S>]: string | number }];

export type LazyT<E extends Record<string, string>> = <K extends keyof E & string>(key: K, ...args: LazyArgs<E[K]>) => string;

export function lazyT<E extends Record<string, string>>(table: LazyTable<E>, locale: Locale): LazyT<E> {
  const own = (locale === 'en' ? table.en : table[locale]) as Record<string, string>;
  const cache = new Map<string, Node[]>();
  return ((key: string, values: Record<string, string | number> = {}) => {
    const src = own[key] ?? (table.en as Record<string, string>)[key] ?? key;
    let nodes = cache.get(key);
    if (!nodes) {
      try {
        nodes = parse(src);
      } catch {
        nodes = [src];
      }
      cache.set(key, nodes);
    }
    return render(nodes, values, locale).join('');
  }) as LazyT<E>;
}
