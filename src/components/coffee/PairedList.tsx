import { decodePairKey, pairKeyFingerprint } from '@shared/agenttip';
import type { PairedKey } from '@/lib/agentPair';
import type { LazyT } from '@/i18n/lazy';
import type { agentTipMessages } from '@/i18n/lazy/agenttip';
import { cx } from '@/lib/cx';

type At = LazyT<(typeof agentTipMessages)['en']>;

/** A pairing key's fingerprint as gnoma-pay-mcp pair prints it: 8 + 8 hex characters. */
export function KeyFingerprint({ keyText, className }: { keyText: string; className?: string }) {
  const bytes = decodePairKey(keyText);
  if (!bytes) return null;
  const fp = pairKeyFingerprint(bytes);
  return <span className={cx('mono whitespace-nowrap', className)}>{fp.head}<span className="text-fg-3"> … </span>{fp.tail}</span>;
}

/**
 * The agents paired with this browser (lib/agentPair.ts), each with the name the person typed, its
 * key fingerprint, the date and a remove button: on the pair page and on every tip request page, so
 * a key paired by mistake is seen and dropped.
 */
export function PairedList({ keys, at, when, onRemove, className }: { keys: PairedKey[]; at: At; when: (unix: number) => string; onRemove: (key: string) => void; className?: string }) {
  return (
    <section aria-labelledby="paired-agents" className={className} data-paired-list>
      <h3 id="paired-agents" className="text-[13px] font-medium leading-5 text-fg-3">{at('cof.pair.list')}</h3>
      {keys.length === 0 ? (
        <p className="mt-2 text-[14px] leading-[21px] text-fg-2">{at('cof.pair.none')}</p>
      ) : (
        <ul className="mt-2 divide-y divide-line">
          {keys.map((k) => (
            <li key={k.key} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2">
              <div className="min-w-0 flex-1">
                <p className="break-words text-[15px] font-medium leading-[22px] text-fg">“{k.label}”</p>
                <p className="flex flex-wrap gap-x-2 text-[13px] leading-5 text-fg-2">
                  <KeyFingerprint keyText={k.key} />
                  <span>{at('cof.pair.pairedOn', { date: when(Math.floor(k.pairedAt / 1000)) })}</span>
                </p>
              </div>
              <button type="button" onClick={() => onRemove(k.key)} aria-label={at('cof.pair.removeWhat', { label: k.label })} className="cbtn cbtn-line min-h-9 px-3 text-[14px]">
                {at('cof.pair.remove')}
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
