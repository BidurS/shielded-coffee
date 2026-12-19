import { Info } from 'lucide-react';
import { markLetter } from '@/lib/coffee';
import { cx } from '@/lib/cx';
import { useDisclosure } from '@/lib/disclosure';
import { useT } from '@/i18n/context';
import { Reveal } from './Disclosure';

/** The creator's mark: an ink square with the name's first letter and one accent square, like Gnoma's own logo. Never an image. */
export function CreatorMark({ name, size = 'md', className }: { name: string; size?: 'sm' | 'md' | 'lg'; className?: string }) {
  const letter = markLetter(name);
  return (
    <span
      aria-hidden
      className={cx(
        'relative inline-grid shrink-0 place-items-center bg-fg font-semibold text-bg',
        size === 'sm' && 'size-10 rounded-[11px] text-[20px]',
        size === 'md' && 'size-11 rounded-[12px] text-[22px] @5xl:size-[52px] @5xl:rounded-[14px] @5xl:text-[24px]',
        size === 'lg' && 'size-[52px] rounded-[14px] text-[24px]',
        className,
      )}
    >
      {letter || <span className="opacity-40">·</span>}
      <span className="absolute bottom-1 right-1 size-[7px] bg-accent" />
    </span>
  );
}

/**
 * Who the tip is for, as the link's maker typed it: the mark, "Tip {name} privately", a visible
 * "Name not verified" tag that opens its reason in place, and the note. All of it is text from the
 * link, escaped by React; none of it is ever read as HTML.
 */
export function CreatorHeader({ name, note, placeholder, heading = true }: { name: string; note?: string; placeholder?: boolean; /** false in the builder's preview, where the page's own heading is the builder's */ heading?: boolean }) {
  const H = heading ? 'h1' : 'p';
  const t = useT();
  const d = useDisclosure();
  return (
    <div className="min-w-0">
      <div className="grid grid-cols-[auto_minmax(0,1fr)] items-start gap-4">
        <CreatorMark name={name} />
        <div className="min-w-0">
          <H className={cx('cof-h text-balance text-[24px] font-semibold leading-[30px] tracking-[-0.02em] [overflow-wrap:anywhere] @max-[359px]:text-[22px] @max-[359px]:leading-7 @5xl:text-[30px] @5xl:leading-9 @5xl:tracking-[-0.025em]', placeholder ? 'text-fg-3' : 'text-fg')}>
            {t('cof.p.title', { name })}
          </H>
          <button {...d.button} className="tap mt-1.5 inline-flex min-h-7 max-w-full items-center gap-1.5 rounded-full border border-line-strong px-2.5 py-0.5 text-left text-[13px] leading-5 text-fg-2 transition hover:border-field-line hover:text-fg">
            <Info aria-hidden className="size-3.5 shrink-0" /> {t('cof.p.unverifiedTag')}
          </button>
        </div>
      </div>
      <Reveal {...d.panel} className="pt-3">
        <p className="max-w-[60ch] rounded-lg bg-surface-2 px-3.5 py-3 text-[13px] leading-5 text-fg-2">{t('cof.p.unverified')}</p>
      </Reveal>
      {note && <p className="mt-3 max-w-[60ch] whitespace-pre-wrap break-words text-[15px] leading-[22px] text-fg-2 @5xl:mt-5 @5xl:text-[17px] @5xl:leading-[26px]">{note}</p>}
    </div>
  );
}
