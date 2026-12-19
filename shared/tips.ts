/**
 * Private tips in Telegram, the parts that need no server: reading what follows /tip and /setpay,
 * and building the tip page a /tip answers with. The page is an ordinary Shielded Coffee page
 * (shared/anomapay.ts): the recipient's Pay Address, a name and the amounts, all in the link's
 * fragment, so it opens on exploreanoma.com and on the IPFS copy alike and hands the payment to
 * the official AnomaPay app. The bot itself (integrations/telegram-bot/tips.ts) never moves money.
 */
import { coffeeLinks, encodeCoffeePage, isAmount, isPayAddress } from './anomapay';

export const TIP_LIMITS = {
  /** The most one /tip can ask for, in whole tokens: tips are small, and a typo should not ask for a fortune. */
  max: 10_000,
  /** Decimals an amount may carry (a cent is two; six is the smallest unit of USDC). */
  decimals: 6,
  /** Pay Addresses the deployment keeps (one row each, about 250 bytes). */
  rows: 20_000,
} as const;

/** What /tip asks in when nothing is said, and the other token it knows by name. Both on BNB Chain. */
export const TIP_TOKENS: Readonly<Record<string, string>> = { usdt: 'bsc:usdt', usdc: 'bsc:usdc' };
export const TIP_DEFAULT_TOKEN = TIP_TOKENS.usdt;
/** The amounts a tip page offers when /tip named none (the builder's own defaults). */
export const TIP_DEFAULT_AMOUNTS: readonly string[] = ['1', '3', '5'];

/**
 * A Telegram username, lower-cased, without the @: a letter, then letters, digits and underscores,
 * 4 to 32 characters in all (Telegram's own rule; four is the shortest it has sold). Null for
 * anything else, so nothing that is not a username is ever stored, looked up or written back.
 */
export function tgUsername(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const name = (value.startsWith('@') ? value.slice(1) : value).toLowerCase();
  return /^[a-z][a-z0-9_]{3,31}$/.test(name) ? name : null;
}

const TIP_AMOUNT = new RegExp(`^(?:0|[1-9]\\d{0,4})(?:\\.\\d{1,${TIP_LIMITS.decimals}})?$`);

/**
 * A tip amount as typed ("5", "2.50", "$5"), or null: plain digits with at most one dot, above
 * zero, at most TIP_LIMITS.max, at most TIP_LIMITS.decimals decimals. No sign, no exponent, no
 * thousands separator and no decimal comma ("1,000" and "1,5" would each be a guess). Returned
 * without trailing zeros ("2.50" → "2.5"), as the tip page and AnomaPay's form read it.
 */
export function tipAmount(text: string): string | null {
  const digits = text.startsWith('$') ? text.slice(1) : text;
  if (!TIP_AMOUNT.test(digits)) return null;
  const value = Number(digits);
  if (!(value > 0) || value > TIP_LIMITS.max) return null;
  const clean = digits.includes('.') ? digits.replace(/0+$/, '').replace(/\.$/, '') : digits;
  return isAmount(clean) ? clean : null;
}

/** What followed /tip. `username` and `amount` are null when not given. */
export type TipArgs =
  | { username: string | null; amount: string | null; token: string }
  /** 'amount': something meant as an amount is not a valid one. 'usage': anything else that does not fit. */
  | { error: 'usage' | 'amount' };

/**
 * Reads the words after /tip, in any order: at most one @username, one amount and one token name
 * (usdt, usdc). Anything else, or two of a kind, is refused rather than guessed at.
 */
export function parseTip(args: string[]): TipArgs {
  let username: string | null = null;
  let amount: string | null = null;
  let token: string | null = null;
  for (const arg of args) {
    if (arg.startsWith('@')) {
      const name = tgUsername(arg);
      if (!name || username) return { error: 'usage' };
      username = name;
    } else if (Object.hasOwn(TIP_TOKENS, arg.toLowerCase())) {
      if (token) return { error: 'usage' };
      token = TIP_TOKENS[arg.toLowerCase()];
    } else if (/^[-+$]?[\d.,]/.test(arg)) {
      // It starts like a number, so it was meant as the amount ("1e9", "5usd", "-5").
      const value = tipAmount(arg);
      if (!value) return { error: 'amount' };
      if (amount) return { error: 'usage' };
      amount = value;
    } else {
      return { error: 'usage' };
    }
  }
  return { username, amount, token: token ?? TIP_DEFAULT_TOKEN };
}

/**
 * Whether what followed /setpay looks like a secret instead of a Pay Address: a recovery phrase
 * (twelve or more plain words) or a private key (64 hex characters). The bot then says so and
 * keeps nothing; it never asks for either.
 */
export function looksSecret(args: string[]): boolean {
  if (args.length >= 12 && args.every((w) => /^[a-z]{3,8}$/i.test(w))) return true;
  return args.some((w) => /^(?:0x)?[0-9a-f]{64}$/i.test(w));
}

/**
 * The tip page for one recipient: the link on the site and on the IPFS copy, in the language of
 * the chat. `name` is what the page calls them (an @username, or a neutral phrase); with an
 * `amount` the page opens with it chosen, otherwise it offers the usual three. Null when the
 * address is not a Pay Address (a stored one always is: it was checked before it was stored).
 */
export function tipLinks(payAddress: string, o: { name: string; amount?: string | null; token?: string; lang?: string }): { web: string; ipfs: string } | null {
  if (!isPayAddress(payAddress)) return null;
  try {
    const payload = encodeCoffeePage({ to: payAddress.trim(), name: o.name, token: o.token ?? TIP_DEFAULT_TOKEN, amounts: o.amount ? [o.amount] : [...TIP_DEFAULT_AMOUNTS] });
    return coffeeLinks(payload, { lang: o.lang });
  } catch {
    return null;
  }
}

/**
 * The deployment's bot, as the site names it where it cannot ask the API (the coffee builder reads
 * nothing from Gnoma's server, so it works on the IPFS copy too). The bot's own server code never
 * uses this: it asks Telegram who it is. The README names the same bot, and
 * tests/tips.test.ts keeps the two equal.
 */
export const TIP_BOT = 'Exploreanomabot';
export const TIP_BOT_URL = `https://t.me/${TIP_BOT}`;
