import { KeyRound } from 'lucide-react';
import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { useLocation } from 'react-router-dom';
import { AGENT_LABEL_MAX, decodePairKey } from '@shared/agenttip';
import { LOCALE_META } from '@shared/i18n/locales';
import { pairedKeys, pairKey, pairLabel, unpairKey, KEYS_MAX, type PairedKey, type PairResult } from '@/lib/agentPair';
import type { KeyValue } from '@/lib/agentTip';
import { cx } from '@/lib/cx';
import { useI18n } from '@/i18n/context';
import { lazyT } from '@/i18n/lazy';
import { agentTipMessages } from '@/i18n/lazy/agenttip';
import { Notice } from './Disclosure';
import { KeyFingerprint, PairedList } from './PairedList';

/**
 * The pair page (/coffee/pair#<key>): where a person tells this browser that links
 * signed by their own gnoma-pay-mcp's key are from "their" agent. Its own chunk.
 *
 * Built against pairing phishing: an attacker can send anyone this page with their key.
 * - the fragment is the key alone (decodePairKey: exact, no repair), so a link can't name itself;
 * - the warning "Pair only a link your own terminal just printed" and the key's fingerprint, to match
 *   against the one the terminal printed, come before anything else;
 * - nothing is saved on opening: the person types a name and presses Pair. The button stays off
 *   until the name is one a label may be. An already paired key is never renamed from here, and a
 *   fourth key is refused until one is removed;
 * - the paired keys are listed with remove, here and on every tip request page.
 * No network call at all: the key is read from the fragment and kept in localStorage.
 */

const store = (): KeyValue | null => {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
};

export default function PairPage() {
  const { hash } = useLocation();
  const keyText = hash.replace(/^#/, '');
  // A new key in the address bar starts over (a fresh form, nothing typed).
  return <Pair key={keyText} keyText={keyText} />;
}

function Pair({ keyText }: { keyText: string }) {
  const { locale } = useI18n();
  const at = useMemo(() => lazyT(agentTipMessages, locale), [locale]);
  const valid = useMemo(() => decodePairKey(keyText) !== null, [keyText]);
  const [keys, setKeys] = useState<PairedKey[]>(() => pairedKeys(store()));
  const [typed, setTyped] = useState('');
  const [touched, setTouched] = useState(false);
  const [result, setResult] = useState<PairResult | null>(null);
  const when = (unix: number) => new Date(unix * 1000).toLocaleString(LOCALE_META[locale].intl, { dateStyle: 'medium', timeStyle: 'short' });

  useEffect(() => {
    document.title = at('cof.pair.title');
    // Not a page for search results: its address carries someone's key.
    const meta = document.createElement('meta');
    meta.name = 'robots';
    meta.content = 'noindex';
    document.head.appendChild(meta);
    return () => meta.remove();
  }, [at]);

  const existing = keys.find((k) => k.key === keyText) ?? null;
  const label = pairLabel(typed);
  const showBad = touched && typed.trim() !== '' && !label;

  const submit = (e: FormEvent) => {
    e.preventDefault();
    setTouched(true);
    if (!label) return;
    const r = pairKey(store(), keyText, typed, Date.now());
    setResult(r);
    setKeys(pairedKeys(store()));
  };
  const remove = (key: string) => {
    unpairKey(store(), key);
    setKeys(pairedKeys(store()));
    setResult(null);
  };

  const wrap = 'gutter mx-auto max-w-[560px] space-y-5 pt-10 pb-16';
  if (!valid) {
    return (
      <div className={wrap}>
        <Notice tone="error" role="alert" title={at('cof.pair.badTitle')}>{at('cof.pair.bad')}</Notice>
        {keys.length > 0 && <PairedList keys={keys} at={at} when={when} onRemove={remove} className="rounded-xl border border-line bg-surface p-5" />}
      </div>
    );
  }

  const done = result?.kind === 'paired' ? result.entry : null;
  const full = !existing && !done && keys.length >= KEYS_MAX;

  return (
    <div className={wrap} data-pair-page>
      <h1 className="flex items-center gap-2.5 text-[24px] font-semibold leading-[32px] text-fg">
        <KeyRound aria-hidden className="size-6 shrink-0 text-fg-2" /> {at('cof.pair.title')}
      </h1>
      <Notice tone="warning" role="note" title={at('cof.pair.warningTitle')}>{at('cof.pair.warning')}</Notice>
      <section className="space-y-4 rounded-xl border border-line bg-surface p-5 shadow-card">
        <div>
          <p className="text-[13px] font-medium leading-5 text-fg-3">{at('cof.pair.keyFp')}</p>
          <KeyFingerprint keyText={keyText} className="mt-1 block text-[22px] font-semibold leading-[30px] tracking-wide text-fg" />
          <p className="mt-1 text-[14px] leading-[21px] text-fg-2">{at('cof.pair.keyFpHelp')}</p>
        </div>
        <p className="text-[15px] leading-[22px] text-fg-2">{at('cof.pair.intro')}</p>
        {done ? (
          <Notice tone="info" title={at('cof.pair.done', { label: done.label })} />
        ) : existing ? (
          <Notice tone="info" role="note">{at('cof.pair.already', { label: existing.label, date: when(Math.floor(existing.pairedAt / 1000)) })}</Notice>
        ) : full || result?.kind === 'full' ? (
          <Notice tone="info" role="note">{at('cof.pair.full', { max: KEYS_MAX })}</Notice>
        ) : result?.kind === 'no_storage' ? (
          <Notice tone="error" role="alert">{at('cof.pair.noStorage')}</Notice>
        ) : (
          <form onSubmit={submit} className="space-y-3" noValidate>
            <div className="space-y-1.5">
              <label htmlFor="pair-label" className="block text-[15px] font-medium leading-[22px] text-fg">{at('cof.pair.labelPrompt')}</label>
              <input
                id="pair-label" value={typed} onChange={(e) => setTyped(e.target.value)} onBlur={() => setTouched(true)}
                maxLength={AGENT_LABEL_MAX * 2} autoComplete="off" spellCheck={false} aria-describedby="pair-label-help" aria-invalid={showBad || undefined}
                className={cx('cfield h-12 w-full min-w-0 rounded-lg border bg-surface px-3.5 text-[16px] text-fg pointer-fine:text-[15px]', showBad ? 'border-critical' : 'border-field-line')}
              />
              <p id="pair-label-help" className={cx('text-[13px] leading-5', showBad ? 'text-critical-fg' : 'text-fg-2')}>
                {showBad ? at('cof.pair.labelBad') : at('cof.pair.labelHelp', { max: AGENT_LABEL_MAX })}
              </p>
            </div>
            <button type="submit" disabled={!label} className="cbtn cbtn-ink disabled:cursor-not-allowed disabled:opacity-50">{at('cof.pair.confirm')}</button>
          </form>
        )}
      </section>
      <PairedList keys={keys} at={at} when={when} onRemove={remove} className="rounded-xl border border-line bg-surface p-5" />
    </div>
  );
}
