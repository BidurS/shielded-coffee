import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { fmtFor } from '../../shared/i18n/format';
import { localeOf, withLocale, type Locale } from '../../shared/i18n/locales';
import { HASH_ROUTER, loadMessages, routePath, storeLocale, urlIn } from './boot';
import { I18nContext, type I18n } from './context';
import { createT, type Messages } from './core';
import { setActiveLocale } from './state';

/** Marks a history entry made by a language change (kept alongside the router's own state). */
const LANG_SWITCH = 'gnomaLangSwitch';

interface State {
  locale: Locale;
  messages: Partial<Messages> | null;
}

/**
 * The language of the page. The router below is keyed by it, so a change remounts every page with
 * the new formatters and texts (the data cache sits above it and survives). Back and Forward
 * re-read the language from the address, so a router never sits under the wrong prefix.
 */
export function I18nProvider({ locale, messages, children }: State & { children: ReactNode }) {
  const [state, setState] = useState<State>({ locale, messages });
  const current = useRef(state.locale);
  useEffect(() => {
    current.current = state.locale;
  }, [state.locale]);

  /** The id of the control that changed the language, to give focus back to after the remount. */
  const refocus = useRef<string | null>(null);

  const apply = useCallback(async (next: Locale, push: boolean) => {
    let m: Partial<Messages> | null = null;
    try {
      m = await loadMessages(next);
    } catch {
      m = null;
    }
    if (push) {
      // Trying languages one after another is one step back, not one per language.
      const prev = history.state as Record<string, unknown> | null;
      if (prev?.[LANG_SWITCH]) history.replaceState(prev, '', urlIn(next));
      else history.pushState({ [LANG_SWITCH]: true }, '', urlIn(next));
    }
    refocus.current = document.activeElement instanceof HTMLElement && document.activeElement !== document.body ? document.activeElement.id || '' : null;
    setActiveLocale(next, m);
    setState({ locale: next, messages: m });
  }, []);

  // The remount drops focus to <body>: put it back on the control that made the change if it is
  // still there (the footer's select), else at the start of the page's content.
  useEffect(() => {
    const id = refocus.current;
    refocus.current = null;
    if (id === null) return;
    const frame = requestAnimationFrame(() => {
      const el = (id && document.getElementById(id)) || document.getElementById('main');
      el?.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(frame);
  }, [state.locale]);

  useEffect(() => {
    const onPop = () => {
      const next = localeOf(routePath());
      if (next !== current.current) void apply(next, false);
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, [apply]);

  const value = useMemo<I18n>(
    () => ({
      locale: state.locale,
      t: createT(state.locale, state.messages),
      fmt: fmtFor(state.locale),
      href: (path: string) => (HASH_ROUTER ? `#${withLocale(path, state.locale)}` : withLocale(path, state.locale)),
      switchTo: (next: Locale) => {
        storeLocale(next);
        if (next !== current.current) void apply(next, true);
      },
    }),
    [state, apply],
  );

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}
