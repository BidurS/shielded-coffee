import { TriangleAlert } from 'lucide-react';
import { useId, useRef } from 'react';
import { RadioGroup } from '@/components/ui';
import { groupAmount, type AmountProblem } from '@/lib/coffee';
import { cx } from '@/lib/cx';
import { useT } from '@/i18n/context';
import { Reveal } from './Disclosure';

const COLS = ['grid-cols-1', 'grid-cols-2', 'grid-cols-3', 'grid-cols-4', 'grid-cols-5'];
export type Choice = number | 'other';

/**
 * The amount: equal chips for the suggested amounts (the numeral only) and Other, one tab stop with
 * arrow keys (RadioGroup). Other opens a field; focus moves into it only on a click, never while
 * arrowing. Its value is checked on blur and on Pay, never per key.
 */
export function AmountPicker({ amounts, symbol, network, choice, onChoice, other, onOther, problem, onOtherBlur }: {
  amounts: string[];
  symbol: string;
  network: string;
  choice: Choice;
  onChoice: (c: Choice) => void;
  other: string;
  onOther: (v: string) => void;
  /** The Other field's problem, once it is shown (after blur or Pay). */
  problem: AmountProblem | null;
  onOtherBlur: () => void;
}) {
  const t = useT();
  const id = useId();
  const focusOther = useRef(false);
  const choices: Choice[] = [...amounts.map((_, i) => i), 'other'];
  // Amounts stay on one line, grouped for the eye. Longer ones get the smaller numeral, and when the
  // row would still be too tight the chips wrap into rows (3 + 2, 2 + 2 …) instead of breaking a number.
  const shown = amounts.map(groupAmount);
  const longest = Math.max(...shown.map((a) => a.length));
  const long = longest > 4;
  const cols = longest > 7 ? Math.min(choices.length, 2) : longest > 5 && choices.length > 3 ? 3 : choices.length;
  const err = problem ? t(`cof.p.err.${problem}`) : null;
  return (
    <div>
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <h2 id={`${id}-label`} className="text-[15px] font-semibold leading-[22px] text-fg">{t('cof.p.amount')}</h2>
        <span className="text-[13px] leading-5 text-fg-3">{t('cof.p.tokenOn', { symbol, network })}</span>
      </div>
      <RadioGroup label={t('cof.p.amount')} values={choices} value={choice} onChange={onChoice} className={cx('mt-2 grid gap-2', COLS[cols - 1])}>
        {amounts.map((a, i) => (
          <button key={`${a}-${i}`} type="button" role="radio" aria-checked={choice === i} tabIndex={choice === i ? 0 : -1} onClick={() => onChoice(i)} aria-label={`${shown[i]} ${symbol}`} className={cx('chip num whitespace-nowrap px-3.5', long && 'chip-long')}>
            {shown[i]}
          </button>
        ))}
        <button
          type="button"
          role="radio"
          aria-checked={choice === 'other'}
          tabIndex={choice === 'other' ? 0 : -1}
          onClick={() => {
            focusOther.current = true;
            onChoice('other');
          }}
          className="chip chip-word px-1"
        >
          {t('cof.p.other')}
        </button>
      </RadioGroup>
      <Reveal id={`${id}-other`} open={choice === 'other'} className="pb-1 pt-4">
        <label htmlFor={`${id}-input`} className="block text-[15px] font-semibold leading-[22px] text-fg">{t('cof.p.otherLabel')}</label>
        <div className="relative mt-2">
          <input
            id={`${id}-input`}
            ref={(el) => {
              if (el && focusOther.current && choice === 'other') {
                focusOther.current = false;
                requestAnimationFrame(() => el.focus());
              }
            }}
            value={other}
            onChange={(e) => onOther(e.target.value)}
            onBlur={onOtherBlur}
            // Clear of the sticky pay bar and the on-screen keyboard once it has opened.
            onFocus={(e) => {
              const el = e.currentTarget;
              setTimeout(() => el.scrollIntoView({ block: 'center', behavior: 'auto' }), 300);
            }}
            inputMode="decimal"
            autoComplete="off"
            aria-invalid={!!err}
            aria-describedby={`${id}-unit ${id}-help${err ? ` ${id}-err` : ''}`}
            data-coffee-other=""
            className="cfield num pr-16 text-[20px] leading-[26px]"
          />
          <span id={`${id}-unit`} className="pointer-events-none absolute inset-y-0 right-3.5 flex items-center text-[15px] text-fg-2">{symbol}</span>
        </div>
        <p id={`${id}-help`} className="mt-2 text-[13px] leading-5 text-fg-3">{t('cof.p.otherHelp')}</p>
        {err && (
          <p id={`${id}-err`} role="alert" className="mt-1 flex items-start gap-1.5 text-[13px] leading-5 text-critical-fg">
            <TriangleAlert aria-hidden className="mt-0.5 size-4 shrink-0" /> {err}
          </p>
        )}
      </Reveal>
    </div>
  );
}
