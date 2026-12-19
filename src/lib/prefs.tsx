import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { embedPrefsAt, PREF_DEFAULTS, PREF_OPTIONS, PrefsContext, type PrefValues } from './prefs-context';

const KEY = (k: keyof PrefValues) => `gnoma:${k}`;

/** A widget's own look (prefs-context.ts embedPrefsAt), or null outside a widget. */
const embedPrefs = () => (typeof location === 'undefined' ? null : embedPrefsAt(location));

function readAll(): PrefValues {
  const out = { ...PREF_DEFAULTS };
  const embedded = embedPrefs();
  if (embedded) return { ...out, ...embedded };
  for (const k of Object.keys(PREF_DEFAULTS) as (keyof PrefValues)[]) {
    try {
      const v = localStorage.getItem(KEY(k));
      if (v && (PREF_OPTIONS[k] as readonly string[]).includes(v)) (out as Record<string, string>)[k] = v;
    } catch {
      /* storage unavailable (private mode) — defaults for this visit */
    }
  }
  return out;
}

export function PrefsProvider({ children }: { children: ReactNode }) {
  const [values, setValues] = useState<PrefValues>(readAll);

  // Mirror display prefs onto <html> so CSS can react (index.html does the same before first paint).
  useEffect(() => {
    const root = document.documentElement;
    if (values.theme === 'system') delete root.dataset.theme;
    else root.dataset.theme = values.theme;
    if (values.density === 'compact') root.dataset.density = 'compact';
    else delete root.dataset.density;
  }, [values.theme, values.density]);

  const set = useCallback(<K extends keyof PrefValues>(key: K, value: PrefValues[K]) => {
    setValues((v) => ({ ...v, [key]: value }));
    try {
      localStorage.setItem(KEY(key), String(value));
    } catch {
      /* preference lasts for this visit */
    }
  }, []);

  const ctx = useMemo(
    () => ({ ...values, set, setTheme: (t: PrefValues['theme']) => set('theme', t), setMode: (m: PrefValues['mode']) => set('mode', m) }),
    [values, set],
  );
  return <PrefsContext.Provider value={ctx}>{children}</PrefsContext.Provider>;
}
