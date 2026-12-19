import { Check, ChevronDown, Loader2, TriangleAlert } from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { COFFEE_ENS_NAME, COFFEE_ENS_TOKEN, coffeeEnsNameFits, coffeeEnsPage, LINK_STYLES, type CoffeeEnsAnswer, type LinkStyle } from '@shared/coffee-links';
import { COFFEE_NAME_MAX, tokenLabel } from '@shared/anomapay';
import { RadioGroup } from '@/components/ui';
import { API_ELSEWHERE, lookupCoffeeEns, makeCoffeeShort, type EnsLookup, type ShortMade } from '@/lib/coffee-links';
import { cx } from '@/lib/cx';
import { useT } from '@/i18n/context';
import { Trans } from '@/i18n/Trans';

/**
 * The share step's "Link style": four ways to carry the same page, each with its one-line trade-off.
 * Full is the default and needs no server; compact is the same page in fewer characters; the ENS
 * name link and the short code depend on Gnoma's API (integrations/link-api). Whichever is chosen,
 * the tip page shows the fingerprint of the address it pays.
 */
export function LinkStylePicker({ value, onChange }: { value: LinkStyle; onChange: (s: LinkStyle) => void }) {
  const t = useT();
  return (
    <div className="min-w-0">
      <h3 id="cof-ls" className="mb-2 text-[15px] font-semibold leading-[22px] text-fg">{t('cof.ls.title')}</h3>
      <RadioGroup label={t('cof.ls.title')} values={LINK_STYLES} value={value} onChange={onChange} className="grid gap-2 sm:grid-cols-2">
        {LINK_STYLES.map((s) => {
          const on = s === value;
          return (
            <button
              key={s}
              type="button"
              role="radio"
              aria-checked={on}
              tabIndex={on ? 0 : -1}
              onClick={() => onChange(s)}
              aria-describedby={`cof-ls-${s}-help`}
              className={cx(
                'flex min-h-11 min-w-0 items-start gap-2.5 rounded-lg border p-3 text-left transition',
                on ? 'border-fg bg-surface shadow-card' : 'border-line bg-surface-2 hover:border-field-line',
              )}
            >
              <span aria-hidden className={cx('mt-0.5 inline-grid size-[18px] shrink-0 place-items-center rounded-full border', on ? 'border-fg bg-fg text-bg' : 'border-field-line')}>
                {on && <Check className="size-3" strokeWidth={3} />}
              </span>
              <span className="min-w-0">
                <span className="block text-[15px] font-semibold leading-[22px] text-fg">{t.dyn(`cof.ls.${s}`)}</span>
                <span id={`cof-ls-${s}-help`} className="block text-[13px] leading-5 text-fg-2">{t.dyn(`cof.ls.${s}Help`)}</span>
              </span>
            </button>
          );
        })}
      </RadioGroup>
    </div>
  );
}

const fieldClass = 'cfield h-12 w-full min-w-0 rounded-lg border border-field-line bg-surface px-3.5 text-[16px] text-fg placeholder:text-fg-3 pointer-fine:text-[15px]';
const Code = (c: ReactNode) => <code className="mono text-[12.5px] text-fg">{c}</code>;

function Line({ tone, children, live }: { tone: 'good' | 'bad' | 'quiet'; children: ReactNode; live?: boolean }) {
  return (
    <p role={live ? 'status' : undefined} className={cx('mt-2 flex items-start gap-1.5 text-[13px] leading-5', tone === 'good' ? 'text-good-fg' : tone === 'bad' ? 'text-critical-fg' : 'text-fg-2')}>
      {tone === 'good' ? <Check aria-hidden className="mt-0.5 size-4 shrink-0" /> : tone === 'bad' ? <TriangleAlert aria-hidden className="mt-0.5 size-4 shrink-0" /> : null}
      <span className="min-w-0">{children}</span>
    </p>
  );
}

type EnsState = { name: string; result: EnsLookup | 'checking' } | null;

const ENS_STEPS = ['cof.ls.ensStep1', 'cof.ls.ensStep2', 'cof.ls.ensStep3', 'cof.ls.ensStep4', 'cof.ls.ensStep5'] as const;

/**
 * How to publish the record in the ENS app (app.ens.domains, names on ENS v2 included), as a numbered
 * list. Open when the check found no usable record; behind a small disclosure otherwise.
 */
function EnsSteps({ name, open }: { name: string | null; open: boolean }) {
  const t = useT();
  const App = (c: ReactNode) => (
    <a href={`https://app.ens.domains/${name ?? ''}`} target="_blank" rel="noopener noreferrer" className="font-medium text-fg underline underline-offset-2">{c}</a>
  );
  const list = (
    <ol className="mt-1.5 list-decimal space-y-1 pl-5 text-[13px] leading-5 text-fg-2 marker:text-fg-3">
      {ENS_STEPS.map((k) => <li key={k}><Trans k={k} values={{ name: name ?? t('cof.ls.ensPh') }} tags={{ a: App, c: Code }} /></li>)}
    </ol>
  );
  if (open) {
    return (
      <div className="mt-3">
        <p className="text-[13px] font-semibold leading-5 text-fg">{t('cof.ls.ensStepsTitle')}</p>
        {list}
      </div>
    );
  }
  return (
    <details className="group mt-2">
      <summary className="tap inline-flex min-h-9 cursor-pointer list-none items-center gap-1 text-[13px] font-medium text-fg underline underline-offset-2 [&::-webkit-details-marker]:hidden">
        {t('cof.ls.ensStepsTitle')} <ChevronDown aria-hidden className="size-3.5 transition group-open:rotate-180" />
      </summary>
      {list}
    </details>
  );
}

/**
 * The ENS name link: the creator types their name, and the record it publishes is compared with the
 * Pay Address they pasted. The link is handed up only when the two are the same address.
 */
export function EnsLinkPanel({ address, token, amounts, onAnswer }: {
  address: string;
  token: string;
  amounts: readonly string[];
  /** the matching answer, or null while there is none */
  onAnswer: (a: CoffeeEnsAnswer | null) => void;
}) {
  const t = useT();
  const [name, setName] = useState('');
  const [state, setState] = useState<EnsState>(null);
  const abort = useRef<AbortController | null>(null);
  const clean = name.trim().toLowerCase();
  const valid = COFFEE_ENS_NAME.test(clean);
  const result = state && state.name === clean ? state.result : null;
  const same = result && result !== 'checking' && result.kind === 'ok' && result.answer.address === address ? result.answer : null;
  // Handed up only when it makes a tip page the payer's side accepts (the name as the page's name included).
  const match = same && coffeeEnsPage(same, amounts) ? same : null;
  const tooLong = (valid && !coffeeEnsNameFits(clean)) || (same !== null && match === null);
  useEffect(() => onAnswer(match), [match?.name, match?.address]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => abort.current?.abort(), []);
  const check = async () => {
    if (!valid || !coffeeEnsNameFits(clean)) {
      setState({ name: clean, result: { kind: 'invalid' } });
      return;
    }
    abort.current?.abort();
    const ac = new AbortController();
    abort.current = ac;
    setState({ name: clean, result: 'checking' });
    try {
      setState({ name: clean, result: await lookupCoffeeEns(clean, ac.signal) });
    } catch {
      // Aborted: a newer check or the panel went away.
    }
  };
  // The record needs setting up (or changing): the steps are shown open, for the name that was checked.
  const needsRecord = result !== null && result !== 'checking' && (result.kind === 'no_record' || result.kind === 'not_pay_address' || (result.kind === 'ok' && !same));
  return (
    <div className="min-w-0 rounded-xl bg-surface-2 p-3 min-[400px]:p-4">
      <label htmlFor="cof-ens" className="text-[15px] font-semibold leading-[22px] text-fg">{t('cof.ls.ensLabel')}</label>
      <form
        className="mt-2 flex flex-wrap gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          void check();
        }}
      >
        <input
          id="cof-ens"
          value={name}
          onChange={(e) => setName(e.target.value.replace(/\s+/g, ''))}
          placeholder={t('cof.ls.ensPh')}
          autoComplete="off"
          autoCapitalize="off"
          spellCheck={false}
          inputMode="url"
          aria-describedby="cof-ens-msg"
          className={cx(fieldClass, 'mono flex-[1_1_12rem] text-[15px]')}
        />
        <button type="submit" disabled={clean === '' || result === 'checking'} className="cbtn cbtn-line shrink-0">
          {result === 'checking' && <Loader2 aria-hidden className="size-4 animate-spin" />}
          {t('cof.ls.ensCheck')}
        </button>
      </form>
      <div id="cof-ens-msg" aria-live="polite">
        {result === 'checking' && <Line tone="quiet">{t('cof.ls.ensChecking')}</Line>}
        {match && <Line tone="good">{t('cof.ls.ensMatch', { name: match.name, head: match.head, tail: match.tail })}</Line>}
        {tooLong && <Line tone="bad">{t('cof.ls.ensLong', { max: COFFEE_NAME_MAX })}</Line>}
        {result && result !== 'checking' && result.kind === 'ok' && !same && (
          <Line tone="bad">{t('cof.ls.ensMismatch', { name: result.answer.name, head: result.answer.head, tail: result.answer.tail })}</Line>
        )}
        {result && result !== 'checking' && result.kind === 'no_record' && <Line tone="bad">{t('cof.ls.ensNone', { name: clean })}</Line>}
        {result && result !== 'checking' && result.kind === 'not_pay_address' && <Line tone="bad">{t('cof.ls.ensBad', { name: clean })}</Line>}
        {result && result !== 'checking' && result.kind === 'invalid' && !tooLong && <Line tone="bad">{t('cof.ls.ensInvalid')}</Line>}
        {result && result !== 'checking' && result.kind === 'unavailable' && (<><Line tone="bad">{t('cof.ls.ensDown')}</Line>{API_ELSEWHERE && <Line tone="quiet">{t('cof.ls.apiNote')}</Line>}</>)}
      </div>
      <EnsSteps name={valid && coffeeEnsNameFits(clean) ? clean : null} open={needsRecord} />
      <p className="mt-2 text-[13px] leading-5 text-fg-3">{t('cof.ls.ensPublic')}</p>
      <p className="mt-2 text-[13px] leading-5 text-fg-3">
        {t('cof.ls.ensPage', { amounts: amounts.join(', ') })}
        {token !== COFFEE_ENS_TOKEN && <> {t('cof.ls.ensToken', { token: tokenLabel(token) })}</>}
      </p>
    </div>
  );
}

type ShortState = { payload: string; result: ShortMade | 'making' } | null;

/** The short code: made only when asked (it stores the page on Gnoma's server), then handed up. */
export function ShortLinkPanel({ payload, lang, onCode }: { payload: string; lang: string; onCode: (code: string | null) => void }) {
  const t = useT();
  const [state, setState] = useState<ShortState>(null);
  // A result belongs to the page it was made for: an edited page needs its own code.
  const result = state && state.payload === `${lang}|${payload}` ? state.result : null;
  const code = result && result !== 'making' && result.kind === 'ok' ? result.code : null;
  useEffect(() => onCode(code), [code]); // eslint-disable-line react-hooks/exhaustive-deps
  const make = async () => {
    const key = `${lang}|${payload}`;
    setState({ payload: key, result: 'making' });
    const r = await makeCoffeeShort(payload, lang);
    setState((s) => (s?.payload === key ? { payload: key, result: r } : s));
  };
  if (code) return <Line tone="quiet">{t('cof.ls.shortStored')}</Line>;
  return (
    <div className="min-w-0 rounded-xl bg-surface-2 p-3 min-[400px]:p-4">
      <p className="text-[13px] leading-5 text-fg-2">{t('cof.ls.shortWhat')}</p>
      <button type="button" onClick={() => void make()} disabled={result === 'making'} className="cbtn cbtn-ink mt-3">
        {result === 'making' && <Loader2 aria-hidden className="size-4 animate-spin" />}
        {t(result === 'making' ? 'cof.ls.shortMaking' : 'cof.ls.shortMake')}
      </button>
      <div aria-live="polite">
        {result && result !== 'making' && result.kind !== 'ok' && (
          <Line tone="bad">{t(result.kind === 'rate_limited' ? 'cof.ls.shortLimited' : result.kind === 'full' ? 'cof.ls.shortFull' : result.kind === 'daily' ? 'cof.ls.shortDaily' : 'cof.ls.shortDown')}</Line>
        )}
        {result && result !== 'making' && result.kind === 'unavailable' && API_ELSEWHERE && <Line tone="quiet">{t('cof.ls.apiNote')}</Line>}
      </div>
    </div>
  );
}
