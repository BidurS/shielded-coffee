/**
 * t(key, values): a message in the current language, English when the language lacks it. Message
 * arguments are typed from the English literal: t('cof.shell.theme', { mode }) fails typecheck without mode.
 */
import { parse, render, type ArgNames, type Node, type TagRender } from '../../shared/i18n/icu';
import type { Locale } from '../../shared/i18n/locales';
import { en, type MessageKey, type Messages } from './messages/en';

export type { MessageKey, Messages };

export type Params<K extends MessageKey> = { [N in ArgNames<(typeof en)[K]>]: string | number };
export type RichParams<K extends MessageKey, T> = { [N in ArgNames<(typeof en)[K]>]: string | number | T };
/** Keys whose message takes no values: safe to pass around as data (nav labels, column names). */
export type PlainKey = { [K in MessageKey]: [ArgNames<(typeof en)[K]>] extends [never] ? K : never }[MessageKey];
export type ArgsFor<K extends MessageKey> = [ArgNames<(typeof en)[K]>] extends [never] ? [values?: Record<string, never>] : [values: Params<K>];

export interface T {
  <K extends MessageKey>(key: K, ...args: ArgsFor<K>): string;
  /** For keys computed at run time (an id from data): English, then the key itself, when missing. */
  dyn: (key: string, values?: Record<string, string | number>) => string;
  has: (key: string) => boolean;
  /** Rich rendering for Trans: values and tags may be React nodes. */
  rich: <R>(key: MessageKey, values: Record<string, unknown>, tag: TagRender<R>) => (string | R)[];
  locale: Locale;
}

const parsed = new Map<string, Node[]>();
function nodes(locale: Locale, key: string, src: string): Node[] {
  const k = `${locale}\u0000${key}`;
  let n = parsed.get(k);
  if (!n) {
    try {
      n = parse(src);
    } catch {
      n = [src];
    }
    parsed.set(k, n);
  }
  return n;
}

export function createT(locale: Locale, messages: Partial<Messages> | null): T {
  const lookup = (key: string): [Locale, string] | null => {
    const own = (messages as Record<string, string> | null)?.[key];
    if (own !== undefined) return [locale, own];
    const fallback = (en as Record<string, string>)[key];
    return fallback === undefined ? null : ['en', fallback];
  };
  const str = (key: string, values: Record<string, unknown> = {}) => {
    const hit = lookup(key);
    if (!hit) return key;
    return render(nodes(hit[0], key, hit[1]), values, locale).join('');
  };
  const t = ((key: MessageKey, values?: Record<string, unknown>) => str(key, values)) as T;
  t.dyn = (key, values) => str(key, values);
  t.has = (key) => lookup(key) !== null;
  t.rich = (key, values, tag) => {
    const hit = lookup(key);
    if (!hit) return [key];
    return render(nodes(hit[0], key, hit[1]), values, locale, tag);
  };
  t.locale = locale;
  return t;
}
