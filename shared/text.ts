/**
 * Characters no short piece of user-supplied text may carry: control and format characters (bidi
 * overrides and marks, zero-width and invisible characters, soft hyphen, tag characters), line and
 * paragraph separators, and the Hangul fillers that draw nothing. Any of them could make a name or a
 * label look blank or read as something else. Shared by the Shielded Coffee page (shared/anomapay.ts)
 * and the widget options (src/lib/widgets.ts), which must not pull in AnomaPay's code.
 */
export const UNSAFE_TEXT = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}ᅟᅠㅤﾠ]/u;
