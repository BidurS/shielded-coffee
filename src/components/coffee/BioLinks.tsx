import { ExternalLink, Info, TriangleAlert } from 'lucide-react';
import { useCallback, useId, useMemo, useRef, useState } from 'react';
import type { LinkStyle } from '@shared/coffee-links';
import { CopyControl } from '@/components/ui';
import { selectText } from '@/lib/announce';
import { BIO_PLATFORMS, bareNoLink, bareWithLink, bioFingerprint, bioLength, bioPlan, fundingYml, SHORT_STYLES, type BioPlatform, type BioPlatformId } from '@/lib/coffee-bios';
import { PLATFORM_ICONS } from '@/lib/platform-icons';
import { cx } from '@/lib/cx';
import { useI18n } from '@/i18n/context';
import { LinkField } from './ShareBlock';
import { bioT, type BioKey } from './bioLinks.messages';

/** One platform mark, in the text colour, at its own 24 x 24 proportions. */
function Mark({ id, className }: { id: BioPlatformId; className?: string }) {
  const d = PLATFORM_ICONS[id];
  if (!d) return null;
  return (
    <svg aria-hidden viewBox="0 0 24 24" className={className} fill="currentColor" focusable="false">
      <path d={d} />
    </svg>
  );
}

/**
 * "Put it in your bios": a row of platforms; picking one says where the link and the line go, how
 * long that bio may be and whether its links can be clicked, then gives a line that fits (the
 * creator's link and fingerprint whole, the wording around them shortened as needed) and, where the
 * current link style cannot fit, a button to a shorter one. Lazy-loaded from ShareBlock.
 */
export default function BioLinks({ link, style, head, tail, onStyle }: {
  /** The link of the chosen style, or null while it has none yet. */
  link: string | null;
  style: LinkStyle;
  head: string;
  tail: string;
  /** Selects another link style in the share step's picker. */
  onStyle: (s: LinkStyle) => void;
}) {
  const { locale, t } = useI18n();
  const bt = useCallback((key: BioKey, values?: Record<string, string | number>) => bioT(locale, key, values), [locale]);
  const [picked, setPicked] = useState<BioPlatformId | null>(null);
  const uid = useId();
  const platform = BIO_PLATFORMS.find((p) => p.id === picked) ?? null;
  return (
    <section aria-labelledby={`${uid}-h`} className="rounded-xl border border-line p-4 sm:p-5">
      <h3 id={`${uid}-h`} className="text-[15px] font-semibold leading-[22px] text-fg">{bt('title')}</h3>
      {!link ? (
        <p className="mt-1 text-[15px] leading-[22px] text-fg-3">{bt('needLink')}</p>
      ) : (
        <>
          <p className="mt-1 text-[15px] leading-[22px] text-fg-2">{bt('help')}</p>
          <div role="group" aria-label={bt('group')} className="mt-3 flex flex-wrap gap-2">
            {BIO_PLATFORMS.map((p) => {
              const on = p.id === picked;
              return (
                <button
                  key={p.id}
                  type="button"
                  aria-pressed={on}
                  aria-controls={on ? `${uid}-panel` : undefined}
                  onClick={() => setPicked(on ? null : p.id)}
                  className={cx(
                    'inline-flex min-h-11 min-w-11 items-center justify-center gap-2 rounded-lg border px-3 text-[14px] font-medium leading-5 text-fg transition',
                    on ? 'border-fg bg-surface-2 shadow-card' : 'border-field-line bg-surface hover:bg-surface-2',
                  )}
                >
                  {!p.textOnly && <Mark id={p.id} className="size-[18px] shrink-0" />}
                  <span>{p.name}</span>
                </button>
              );
            })}
          </div>
          {platform && (
            <div id={`${uid}-panel`} className="mt-4">
              <PlatformPanel key={platform.id} p={platform} link={link} style={style} fp={bioFingerprint(head, tail)} onStyle={onStyle} bt={bt} styleName={(s) => t.dyn(`cof.ls.${s}`)} />
            </div>
          )}
        </>
      )}
      <p className="mt-4 text-[13px] leading-5 text-fg-3">{bt('footer')}</p>
    </section>
  );
}

function PlatformPanel({ p, link, style, fp, onStyle, bt, styleName }: {
  p: BioPlatform;
  link: string;
  style: LinkStyle;
  fp: string;
  onStyle: (s: LinkStyle) => void;
  bt: (key: BioKey, values?: Record<string, string | number>) => string;
  styleName: (s: LinkStyle) => string;
}) {
  const { t } = useI18n();
  const plan = useMemo(() => {
    const withLink = (['withLink.1', 'withLink.2', 'withLink.3'] as const).map((k) => bt(k, { link, fp }));
    const noLink = (['noLink.1', 'noLink.2', 'noLink.3'] as const).map((k) => bt(k, { fp }));
    return bioPlan(p, link, { withLink: [...withLink, bareWithLink(link, fp)], noLink: [...noLink, bareNoLink(fp)] });
  }, [p, link, fp, bt]);
  const quote = useRef<HTMLParagraphElement>(null);
  const yml = useRef<HTMLPreElement>(null);
  const count = p.bio.count === 'utf8' ? bt('count.utf8') : p.bio.count === 'mastodon' ? bt('count.mastodon') : null;
  const others = SHORT_STYLES.filter((s) => s !== style);
  const dt = 'text-[13px] font-semibold leading-5 text-fg-2';
  const dd = 'text-[15px] leading-[22px] text-fg';
  return (
    <div className="space-y-4 rounded-lg bg-surface-2 p-4">
      <dl className="grid gap-x-4 gap-y-2 sm:grid-cols-[max-content_minmax(0,1fr)]">
        <dt className={dt}>{bt('whereLabel')}</dt>
        <dd className={dd}>{bt(`${p.id}.where` as BioKey)}</dd>
        <dt className={dt}>{bt('limitLabel')}</dt>
        <dd className={dd}>
          {bt('limit', { n: p.bio.limit })}
          {count && <span className="text-fg-2"> ({count})</span>}
          <span className="block text-[13px] leading-5 text-fg-2">{bt(`click.${p.bioLinks}` as BioKey)}</span>
        </dd>
        <dt className={dt}>{bt('howLabel')}</dt>
        <dd className={dd}>{bt(`${p.id}.how` as BioKey)}</dd>
      </dl>
      {p.gate && (
        <p className="flex items-start gap-2 text-[13px] leading-5 text-fg">
          <Info aria-hidden className="mt-0.5 size-4 shrink-0 text-fg-2" /> {bt(`${p.id}.gate` as BioKey)}
        </p>
      )}

      {plan.linkFits ? (
        <p className="text-[13px] leading-5 text-good-fg">{bt('fits', { style: styleName(style) })}</p>
      ) : (
        <div role="status">
          <p className="flex items-start gap-1.5 text-[13px] leading-5 text-critical-fg">
            <TriangleAlert aria-hidden className="mt-0.5 size-4 shrink-0" /> {bt('tooLong', { style: styleName(style), name: p.name })}
          </p>
          <div className="mt-2 flex flex-wrap gap-2">
            {others.map((s) => (
              <button key={s} type="button" onClick={() => onStyle(s)} className="cbtn cbtn-line">{bt('use', { style: styleName(s) })}</button>
            ))}
          </div>
        </div>
      )}

      <div>
        <div className="flex flex-wrap items-baseline justify-between gap-x-3">
          <h4 className="text-[15px] font-semibold leading-[22px] text-fg">{bt('line')}</h4>
          {plan.line && <span className="mono text-[13px] leading-5 text-fg-3">{t('cof.b.count', { n: bioLength(plan.line, p.bio.count), max: p.bio.limit })}</span>}
        </div>
        <p className="text-[13px] leading-5 text-fg-2">{bt(plan.line ? (plan.linkInBio ? 'lineWithLink' : 'lineNoLink') : 'lineNone')}</p>
        {plan.line && (
          <>
            <p ref={quote} className="mt-2 rounded-md border border-line bg-surface p-3 text-[15px] leading-[24px] text-fg [overflow-wrap:anywhere]">{plan.line}</p>
            <CopyControl text={plan.line} what={bt('whatLine')} label={bt('copyLine')} className="mt-2" onFail={() => selectText(quote.current)} />
          </>
        )}
      </div>

      {plan.linkFits && !plan.linkInBio && (
        <div className="min-w-0">
          <h4 className="mb-1.5 text-[15px] font-semibold leading-[22px] text-fg">{bt('linkFor')}</h4>
          {p.label && (
            <p className="mb-1.5 text-[13px] leading-5 text-fg-2">
              {bt('label')}: <span className="mono text-fg">{bt('labelValue')}</span>
            </p>
          )}
          <LinkField text={link} what={t('cof.copyWhat.link')} copyLabel={t('cof.b.copyLink')} size="md" />
        </div>
      )}

      {p.funding && (
        <div className="min-w-0">
          <h4 className="text-[15px] font-semibold leading-[22px] text-fg">{bt('fundingTitle')}</h4>
          <p className="text-[13px] leading-5 text-fg-2">{bt('fundingHelp')}</p>
          <pre ref={yml} className="mono mt-2 whitespace-pre-wrap rounded-md border border-line bg-surface p-3 text-[13px] leading-5 text-fg [overflow-wrap:anywhere]">{fundingYml(link)}</pre>
          <CopyControl text={fundingYml(link)} what={bt('whatFunding')} label={bt('copyFunding')} className="mt-2" onFail={() => selectText(yml.current)} />
        </div>
      )}

      <a href={p.help} target="_blank" rel="noopener noreferrer" className="clink inline-flex min-h-11 items-center gap-1.5 text-[15px]">
        {bt('helpLink', { name: p.name })} <ExternalLink aria-hidden className="size-4" />
      </a>
    </div>
  );
}
