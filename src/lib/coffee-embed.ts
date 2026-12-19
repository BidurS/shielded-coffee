import { FRAME_WIDTHS, type CoffeeStyleInput, type EmbedRadius, type EmbedTheme } from './widgets';

/** The same shape as StyleControls' Look, kept here so node tests can import this file without JSX. */
export interface Look {
  theme: EmbedTheme;
  accent?: string;
  bg?: 'transparent';
  radius: EmbedRadius;
}

/** The builder's step 4 state. New snippets: a button on a light site, background see-through; old snippets carry their own params. */
export const COFFEE_STYLE_DEFAULT: CoffeeStyleInput = { layout: 'button', size: 'md', label: 'tip', icon: 'coffee', align: 'start', note: true, via: true };
export const COFFEE_LOOK_DEFAULT: Look = { theme: 'light', bg: 'transparent', radius: 'md' };
export const COFFEE_WIDTHS = ['auto', ...FRAME_WIDTHS] as const;

export interface EmbedState {
  base: CoffeeStyleInput;
  look: Look;
  customText: string;
  width: (typeof COFFEE_WIDTHS)[number];
  target: 'ipfs' | 'web';
  backdrop: 'light' | 'dark' | 'checker';
  resets: number;
}
export const EMBED_START: EmbedState = { base: COFFEE_STYLE_DEFAULT, look: COFFEE_LOOK_DEFAULT, customText: '', width: 'auto', target: 'ipfs', backdrop: 'light', resets: 0 };
