import { useId, useState } from 'react';
import { Segmented } from '@/components/ui';
import { useT } from '@/i18n/context';
import { cx } from '@/lib/cx';
import {
  contrastRatio, contrastText, EMBED_THEMES, FILL_CONTRAST, normalizeAccent, RADII, TEXT_CONTRAST, THEME_SURFACES,
  type EmbedRadius, type EmbedTheme,
} from '@/lib/widgets';

/**
 * The look controls both widget builders share (Developers page, Shielded Coffee page): theme,
 * accent colour, background and corners. Loaded only with those two pages. The accent is checked
 * here as the widget will check it: 3 or 6 hex digits, with the text colour on it picked for
 * contrast and a note when the colour is too faint against the theme's surface.
 */
export interface Look {
  theme: EmbedTheme;
  accent?: string;
  bg?: 'transparent';
  radius: EmbedRadius;
}

const THEME_LABEL = { auto: 'dev.th.auto', light: 'dev.th.light', dark: 'dev.th.dark', dim: 'dev.th.dim', contrast: 'dev.th.contrast', aurora: 'dev.th.aurora' } as const satisfies Record<EmbedTheme, string>;
const RADIUS_LABEL = { none: 'dev.w.custom.r.none', sm: 'dev.w.custom.r.sm', md: 'dev.w.custom.r.md', lg: 'dev.w.custom.r.lg', full: 'dev.w.custom.r.full' } as const satisfies Record<EmbedRadius, string>;
/** The site's own palette, as quick picks. */
const SWATCHES = ['#1f4fd8', '#7c3aed', '#0f766e', '#c2410c', '#be123c', '#111111'] as const;
const field = 'h-9 min-w-0 rounded-lg border border-line bg-surface px-2.5 text-[13px] text-fg placeholder:text-fg-3 pointer-coarse:h-11';
const fmtRatio = (r: number) => (Math.floor(r * 10) / 10).toFixed(1);

/**
 * `kind` decides what a faint accent means: on the coffee button (a fill) under 3:1 it gets an
 * outline; on a data widget (link text) under 4.5:1 the theme's colour is kept instead.
 */
export function StyleControls({ value, onChange, kind, showRadius = true, size = 'sm' }: { value: Look; onChange: (next: Look) => void; kind: 'data' | 'coffee'; showRadius?: boolean; size?: 'sm' | 'lg' }) {
  const t = useT();
  const id = useId();
  // What is typed in the hex field, while it is not (yet) a colour; null shows the chosen colour.
  const [draft, setDraft] = useState<string | null>(null);
  const set = (patch: Partial<Look>) => onChange({ ...value, ...patch });
  const accent = value.accent;
  const text = draft ?? (accent ? accent.slice(1) : '');
  const bad = draft !== null && draft.trim() !== '' && !normalizeAccent(draft.trim());
  const surfaces = value.theme === 'auto' ? [THEME_SURFACES.light, THEME_SURFACES.dark] : [THEME_SURFACES[value.theme]];
  const ratios = accent ? surfaces.map((s) => contrastRatio(accent, s)) : [];
  const weakest = ratios.length ? Math.min(...ratios) : Infinity;
  const fg = accent ? contrastText(accent) : null;
  const onFg = accent && fg ? contrastRatio(accent, fg) : 0;
  const auto = value.theme === 'auto';
  // lg: the Shielded Coffee builder (15/600 headings, 13 px help, 15 px controls, a visible Theme heading).
  const big = size === 'lg';
  const seg = big ? 'lg' : 'sm';
  const heading = big ? 'mb-1.5 block text-[15px] font-semibold leading-[22px] text-fg' : 'mb-1 font-medium text-fg';
  const group = big ? 'min-w-0 text-[13px] leading-5 text-fg-2' : 'min-w-0 text-[12.5px] text-fg-2';
  const fieldCls = big ? field.replace('h-9', 'h-11').replace('text-[13px]', 'text-[15px]') : field;
  const btnH = big ? 'h-11 text-[15px]' : 'h-9 text-[12.5px] pointer-coarse:h-11';

  return (
    <div className={big ? 'space-y-4' : 'space-y-3'}>
      <div className={big ? 'min-w-0' : 'overflow-x-auto'}>
        {big && <div className={heading}>{t('dev.w.theme')}</div>}
        <Segmented<EmbedTheme>
          label={t('dev.w.theme')}
          size={seg}
          value={value.theme}
          // A transparent background is only kept under a fixed theme.
          onChange={(theme) => set({ theme, bg: theme === 'auto' ? undefined : value.bg })}
          options={EMBED_THEMES.map((th) => ({ value: th, label: t(THEME_LABEL[th]), title: th === 'auto' ? t('dev.w.autoTitle') : undefined }))}
        />
      </div>

      <fieldset className={group}>
        <legend className={heading}>{t('dev.w.custom.accent')}</legend>
        <div className="flex flex-wrap items-center gap-2">
          <input
            type="color"
            aria-label={t('dev.w.custom.accentPick')}
            value={accent ?? (value.theme === 'auto' || value.theme === 'light' || value.theme === 'contrast' ? '#1f4fd8' : '#7da2ff')}
            onChange={(e) => {
              setDraft(null);
              set({ accent: normalizeAccent(e.target.value) });
            }}
            className={cx('w-11 shrink-0 cursor-pointer rounded-lg border border-line bg-surface p-1', big ? 'h-11' : 'h-9 pointer-coarse:h-11')}
          />
          <input
            id={`${id}-hex`}
            aria-label={t('dev.w.custom.accentHex')}
            aria-invalid={bad}
            aria-describedby={bad ? `${id}-bad` : undefined}
            value={text}
            placeholder="7c3aed"
            maxLength={7}
            spellCheck={false}
            autoComplete="off"
            onChange={(e) => {
              const v = e.target.value;
              setDraft(v);
              const n = normalizeAccent(v.trim());
              if (n) set({ accent: n });
              else if (v.trim() === '') set({ accent: undefined });
            }}
            onBlur={() => !bad && setDraft(null)}
            className={cx('mono', big ? 'w-28' : 'w-24', fieldCls, bad && 'border-critical')}
          />
          <button
            type="button"
            onClick={() => {
              setDraft(null);
              set({ accent: undefined });
            }}
            className={cx('tap rounded-lg border border-line bg-surface px-2.5 text-fg hover:bg-surface-2', btnH)}
          >
            {t('dev.w.custom.accentReset')}
          </button>
          <span className="flex flex-wrap gap-1.5">
            {SWATCHES.map((hex) => (
              <button
                key={hex}
                type="button"
                aria-label={t('dev.w.custom.swatch', { hex })}
                aria-pressed={accent === hex}
                title={hex}
                onClick={() => {
                  setDraft(null);
                  set({ accent: hex });
                }}
                className={cx('size-6 rounded-full border pointer-coarse:size-9', accent === hex ? 'border-fg ring-2 ring-fg/30' : 'border-line')}
                style={{ background: hex }}
              />
            ))}
          </span>
        </div>
        {bad && <span id={`${id}-bad`} role="alert" className="mt-1 block text-critical">{t('dev.w.custom.accentBad')}</span>}
        {accent && fg && (
          <p className="mt-1.5 text-fg-3" aria-live="polite">
            {t('dev.w.custom.textOn', { color: t(fg === '#ffffff' ? 'dev.w.custom.white' : 'dev.w.custom.black'), ratio: fmtRatio(onFg), grade: onFg >= 7 ? 'AAA' : 'AA' })}
            {' · '}
            {auto ? t('dev.w.custom.vsAuto', { light: fmtRatio(ratios[0]), dark: fmtRatio(ratios[1]) }) : t('dev.w.custom.vs', { ratio: fmtRatio(ratios[0]) })}
          </p>
        )}
        {accent && kind === 'coffee' && weakest < FILL_CONTRAST && <p className="mt-1 text-warning-fg">{t('dev.w.custom.border')}</p>}
        {accent && kind === 'data' && weakest < TEXT_CONTRAST && <p role="status" className="mt-1 text-warning-fg">{t('dev.w.custom.weak')}</p>}
      </fieldset>

      <fieldset className={group}>
        <legend className={heading}>{t('dev.w.custom.bg')}</legend>
        <div className="flex flex-wrap gap-x-4 gap-y-1">
          <label className={cx('inline-flex items-center gap-1.5 pointer-coarse:min-h-11', big && 'min-h-11 text-[15px] text-fg')}>
            <input type="radio" name={`${id}-bg`} checked={value.bg !== 'transparent'} onChange={() => set({ bg: undefined })} />
            {t('dev.w.custom.bgSurface')}
          </label>
          <label className={cx('inline-flex items-center gap-1.5 pointer-coarse:min-h-11', big && 'min-h-11 text-[15px] text-fg', auto && 'opacity-60')}>
            <input type="radio" name={`${id}-bg`} disabled={auto} aria-describedby={`${id}-bg-hint`} checked={value.bg === 'transparent'} onChange={() => set({ bg: 'transparent' })} />
            {t('dev.w.custom.bgHost')}
          </label>
        </div>
        <p id={`${id}-bg-hint`} className="mt-1 text-fg-3">
          {auto ? t('dev.w.custom.bgAuto') : value.bg === 'transparent' ? t('dev.w.custom.bgWarn', { theme: t(THEME_LABEL[value.theme]) }) : null}
        </p>
      </fieldset>

      {showRadius && (
        <div className={big ? 'min-w-0' : 'overflow-x-auto'}>
          <div className={big ? heading : 'mb-1 text-[12.5px] font-medium text-fg'}>{t('dev.w.custom.corners')}</div>
          <Segmented<EmbedRadius> label={t('dev.w.custom.corners')} size={seg} value={value.radius} onChange={(radius) => set({ radius })} options={RADII.map((r) => ({ value: r, label: t(RADIUS_LABEL[r]) }))} />
        </div>
      )}
    </div>
  );
}
