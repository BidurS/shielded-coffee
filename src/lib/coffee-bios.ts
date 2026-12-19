/**
 * "Put it in your bios" (the builder's share step): where each platform takes a link and a short
 * line, how long that line may be, and how the platform counts it. Pure data and arithmetic, no
 * React: tests/coffee-bios.test.ts checks every platform's line against its own limit.
 *
 * Checked 2026-12-18. Some numbers come from the platforms' own help pages, some from secondary
 * sources; platforms change them, which is why the builder says so.
 * Only BioLinks.tsx imports this file, and BioLinks is lazy-loaded, so none of it is in the entry chunk.
 */
import type { LinkStyle } from '../../shared/coffee-links';

export type BioPlatformId =
  | 'x' | 'farcaster' | 'telegram' | 'github' | 'youtube' | 'instagram' | 'tiktok'
  | 'bluesky' | 'discord' | 'twitch' | 'linktree' | 'mastodon' | 'linkedin';

/**
 * How a platform counts a bio:
 *   codepoints  one per Unicode code point (an emoji is one, a Chinese character is one)
 *   graphemes   one per user-perceived character (Bluesky)
 *   utf8        bytes of UTF-8 (Farcaster's 256-byte bio: a Chinese character is three)
 *   mastodon    code points, but every URL counts as 23
 */
export type BioCount = 'codepoints' | 'graphemes' | 'utf8' | 'mastodon';

export interface BioPlatform {
  id: BioPlatformId;
  /** The platform's own name: never translated. */
  name: string;
  /** The bio (or description, About Me) the line goes in. */
  bio: { limit: number; count: BioCount };
  /** Whether a URL typed in that bio is a link people can click: 'premium' only for Telegram's personal bio. */
  bioLinks: 'yes' | 'no' | 'premium';
  /** Whether the platform has a separate field for the link (Website, Links…), named in the messages. */
  linkField: boolean;
  /** The longest link that field is known to take, when it is known. */
  fieldMax?: number;
  /** An eligibility rule worth saying before the creator goes looking for the field. */
  gate?: boolean;
  /** A label to put next to the link (Mastodon's profile fields are label and value). */
  label?: boolean;
  /** GitHub: a FUNDING.yml snippet for the Sponsor button. */
  funding?: boolean;
  /** No icon: shown by name only (LinkedIn is not in Simple Icons). */
  textOnly?: boolean;
  /** The platform's own help page on its profile, for "rules change". */
  help: string;
}

/** In the order the builder shows them: the most used by crypto creators first. */
export const BIO_PLATFORMS: readonly BioPlatform[] = [
  { id: 'x', name: 'X', bio: { limit: 160, count: 'codepoints' }, bioLinks: 'yes', linkField: true, fieldMax: 100, help: 'https://help.x.com/en/managing-your-account/how-to-customize-your-profile' },
  { id: 'farcaster', name: 'Farcaster', bio: { limit: 256, count: 'utf8' }, bioLinks: 'yes', linkField: true, fieldMax: 256, help: 'https://github.com/farcasterxyz/protocol/blob/main/docs/SPECIFICATION.md' },
  { id: 'telegram', name: 'Telegram', bio: { limit: 70, count: 'codepoints' }, bioLinks: 'premium', linkField: false, gate: true, help: 'https://telegram.org/faq' },
  { id: 'github', name: 'GitHub', bio: { limit: 160, count: 'codepoints' }, bioLinks: 'yes', linkField: true, funding: true, help: 'https://docs.github.com/en/repositories/managing-your-repositorys-settings-and-features/customizing-your-repository/displaying-a-sponsor-button-in-your-repository' },
  { id: 'youtube', name: 'YouTube', bio: { limit: 1000, count: 'codepoints' }, bioLinks: 'yes', linkField: true, help: 'https://support.google.com/youtube/answer/2657964' },
  { id: 'instagram', name: 'Instagram', bio: { limit: 150, count: 'codepoints' }, bioLinks: 'no', linkField: true, help: 'https://help.instagram.com/' },
  { id: 'tiktok', name: 'TikTok', bio: { limit: 80, count: 'codepoints' }, bioLinks: 'no', linkField: true, gate: true, help: 'https://support.tiktok.com/' },
  { id: 'bluesky', name: 'Bluesky', bio: { limit: 256, count: 'graphemes' }, bioLinks: 'yes', linkField: true, help: 'https://bsky.social/about/support' },
  { id: 'discord', name: 'Discord', bio: { limit: 190, count: 'codepoints' }, bioLinks: 'yes', linkField: false, help: 'https://support.discord.com/' },
  { id: 'twitch', name: 'Twitch', bio: { limit: 300, count: 'codepoints' }, bioLinks: 'yes', linkField: true, help: 'https://link.twitch.tv/ChannelPageSetup' },
  { id: 'linktree', name: 'Linktree', bio: { limit: 80, count: 'codepoints' }, bioLinks: 'no', linkField: true, help: 'https://help.linktr.ee/' },
  { id: 'mastodon', name: 'Mastodon', bio: { limit: 500, count: 'mastodon' }, bioLinks: 'yes', linkField: true, fieldMax: 255, label: true, help: 'https://docs.joinmastodon.org/user/profile/' },
  { id: 'linkedin', name: 'LinkedIn', bio: { limit: 220, count: 'codepoints' }, bioLinks: 'no', linkField: true, textOnly: true, help: 'https://www.linkedin.com/help/linkedin' },
];

const URL_RE = /https?:\/\/\S+/g;
let segmenter: Intl.Segmenter | null | undefined;

/** The length of `text` as `how` counts it. */
export function bioLength(text: string, how: BioCount): number {
  switch (how) {
    case 'utf8':
      return new TextEncoder().encode(text).length;
    case 'graphemes': {
      if (segmenter === undefined) segmenter = typeof Intl !== 'undefined' && 'Segmenter' in Intl ? new Intl.Segmenter(undefined, { granularity: 'grapheme' }) : null;
      return segmenter ? [...segmenter.segment(text)].length : [...text].length;
    }
    case 'mastodon':
      return [...text.replace(URL_RE, 'x'.repeat(23))].length;
    default:
      return [...text].length;
  }
}

/** The fingerprint as a bio shows it: the first and last ten characters of the Pay Address. */
export const bioFingerprint = (head: string, tail: string): string => `${head}…${tail}`;

/**
 * The first of `candidates` that fits `limit` as `how` counts, else null. Candidates go from the
 * friendliest wording to the barest; each must already contain the link (when it has one) and the
 * fingerprint whole, so fitting trims only the words around them, never the link or the fingerprint.
 */
export function fitBio(candidates: readonly string[], limit: number, how: BioCount): string | null {
  for (const c of candidates) if (bioLength(c, how) <= limit) return c;
  return null;
}

/** The barest lines, in no language: the last resort when no translated wording fits. */
export const bareWithLink = (link: string, fp: string) => `${link} · AnomaPay ${fp}`;
export const bareNoLink = (fp: string) => `AnomaPay ${fp}`;

export interface BioPlan {
  /** The line to paste in the bio, or null when no line with the link fits a bio-only platform. */
  line: string | null;
  /** Whether the line carries the link (else the link goes in the platform's link field). */
  linkInBio: boolean;
  /** Whether the creator's current link can be used on this platform at all. */
  linkFits: boolean;
}

/**
 * What to tell the creator for one platform and one link:
 *  - bio links clickable: the line with the link if it fits; else, if there is a link field (and the
 *    link fits it), the line without the link; else nothing fits, and a shorter link style is needed;
 *  - bio links not clickable (Instagram, TikTok…): always the line without the link, the link in its field.
 * `withLink` and `noLink` are the translated wordings, already filled in, friendliest first.
 */
export function bioPlan(p: BioPlatform, link: string, lines: { withLink: readonly string[]; noLink: readonly string[] }): BioPlan {
  const fieldOk = p.linkField && (p.fieldMax === undefined || bioLength(link, p.bio.count === 'utf8' ? 'utf8' : 'codepoints') <= p.fieldMax);
  const noLink = () => fitBio(lines.noLink, p.bio.limit, p.bio.count);
  if (p.bioLinks !== 'no') {
    const inBio = fitBio(lines.withLink, p.bio.limit, p.bio.count);
    if (inBio) return { line: inBio, linkInBio: true, linkFits: true };
    if (fieldOk) return { line: noLink(), linkInBio: false, linkFits: true };
    return { line: null, linkInBio: false, linkFits: false };
  }
  return { line: noLink(), linkInBio: false, linkFits: fieldOk };
}

/** The link styles worth suggesting when the current one does not fit: the two short ones. */
export const SHORT_STYLES: readonly LinkStyle[] = ['short', 'ens'];

/**
 * GitHub's .github/FUNDING.yml: `custom` takes up to four full https:// URLs, quoted because they
 * contain `:`. Double quotes and backslashes are escaped (a tip link has neither, but the snippet
 * must stay valid YAML for any text).
 */
export const fundingYml = (link: string): string => `custom: ["${link.replace(/[\\"]/g, (c) => `\\${c}`)}"]\n`;
