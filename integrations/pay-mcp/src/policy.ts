/**
 * The limits a person sets for the agent, read once from the server's environment when it starts.
 * No tool can change them: an agent that wants a higher cap or a new recipient has to ask the
 * person, who edits the MCP client's config and restarts the server.
 *
 * Anything unreadable fails closed: a cap that is not a number, or an allowlist entry that is not
 * an address or a fingerprint, is listed in `problems`, and while there is a problem nothing is
 * prepared. A typo must never turn into "no limit".
 */
import { homedir } from 'node:os';
import { join } from 'node:path';
import { AMOUNT, FINGERPRINT_CHARS, isAmount, payFingerprint, TOKEN_ID } from '../../../shared/anomapay';
import { UNSAFE_TEXT } from '../../../shared/text';
import { TIP_ENS_NAME } from '../../../shared/agenttip';

/** Amounts are compared exactly, as integers of 10^-18 of a token (no token here has more decimals). */
export const DECIMALS = 18;
const ONE = 10n ** BigInt(DECIMALS);

/** "2.5" to 2500000000000000000n; null for anything that is not a plain decimal above zero and at most 1,000,000. */
export function toUnits(amount: unknown): bigint | null {
  if (typeof amount !== 'string' || !AMOUNT.test(amount) || !isAmount(amount)) return null;
  const [whole, frac = ''] = amount.split('.');
  return BigInt(whole) * ONE + BigInt(frac.padEnd(DECIMALS, '0'));
}

/** The reverse, without trailing zeros: 2500000000000000000n to "2.5". */
export function fromUnits(units: bigint): string {
  const sign = units < 0n ? '-' : '';
  const abs = units < 0n ? -units : units;
  const frac = (abs % ONE).toString().padStart(DECIMALS, '0').replace(/0+$/, '');
  return `${sign}${abs / ONE}${frac ? `.${frac}` : ''}`;
}

export interface AllowEntry {
  /** what the person calls this recipient */
  label: string;
  /** the first and last FINGERPRINT_CHARS characters of the Pay Address */
  head: string;
  tail: string;
  /** the whole address, when the person listed it: then only this exact address matches */
  address?: string;
  /**
   * An ENS name pinned to that whole address (`label=name.eth@<Pay Address>`): an agent may then
   * name the recipient by the name, and the link it gets makes the tip page look the name up again
   * and refuse to pay if it no longer points to this address. This server never looks a name up.
   */
  ens?: string;
}

export interface Policy {
  /** the most one tip may be, in whole tokens */
  maxPerPayment: string;
  /** the most that may be prepared or confirmed in any 24 hours, in whole tokens, all tokens together */
  maxPerDay: string;
  /** token ids a tip may be in */
  tokens: string[];
  allow: AllowEntry[];
  /** true (the default): prepare_tip only runs its checks, and no tool hands over a link */
  dryRun: boolean;
  /** the directory the ledger lives in */
  home: string;
  /** settings that could not be read; while there are any, nothing is prepared */
  problems: string[];
}

export const DEFAULTS = { maxPerPayment: '5', maxPerDay: '20', tokens: ['bsc:usdt', 'bsc:usdc'] } as const;

const BASE58_RUN = `[1-9A-HJ-NP-Za-km-z]{${FINGERPRINT_CHARS}}`;
const FINGERPRINT = new RegExp(`^(${BASE58_RUN})(?:…|\\.{3})(${BASE58_RUN})$`);
export const LABEL_MAX = 40;

/**
 * The allowlist: entries separated by commas or new lines, each `label=<Pay Address>`,
 * `label=<first 10>...<last 10>` (the fingerprint AnomaPay's own screens let a person compare) or
 * `label=<name>.eth@<Pay Address>` (an ENS name pinned to the whole address; a fingerprint is not
 * enough for a name, since whoever controls the name can point it at a look-alike).
 */
export function parseAllow(text: string): { allow: AllowEntry[]; problems: string[] } {
  const allow: AllowEntry[] = [];
  const problems: string[] = [];
  for (const raw of text.split(/[,\n]/)) {
    const item = raw.trim();
    if (!item) continue;
    const eq = item.indexOf('=');
    const label = eq > 0 ? item.slice(0, eq).trim() : '';
    const value = eq > 0 ? item.slice(eq + 1).trim() : '';
    const n = allow.length + problems.length + 1;
    if (!label || label.length > LABEL_MAX || UNSAFE_TEXT.test(label)) {
      problems.push(`GNOMA_PAY_ALLOW entry ${n}: expected label=<Pay Address> or label=<first ${FINGERPRINT_CHARS}>...<last ${FINGERPRINT_CHARS}>, with a label of at most ${LABEL_MAX} characters`);
      continue;
    }
    if (allow.some((a) => a.label.toLowerCase() === label.toLowerCase())) {
      problems.push(`GNOMA_PAY_ALLOW entry ${n}: the label "${label}" is used twice`);
      continue;
    }
    const at = value.indexOf('@');
    if (at > 0 || /\.eth$/i.test(value)) {
      const name = (at > 0 ? value.slice(0, at) : value).trim().toLowerCase();
      const pinned = at > 0 ? value.slice(at + 1).trim() : '';
      const fp = payFingerprint(pinned);
      if (!TIP_ENS_NAME.test(name) || !fp) {
        problems.push(`GNOMA_PAY_ALLOW entry ${n} ("${label}"): an ENS name must be pinned to the whole Pay Address, as label=<name>.eth@<Pay Address>; a fingerprint or a name alone is not accepted`);
        continue;
      }
      if (allow.some((a) => a.ens === name)) {
        problems.push(`GNOMA_PAY_ALLOW entry ${n} ("${label}"): the name is listed twice`);
        continue;
      }
      allow.push({ label, ...fp, address: pinned, ens: name });
      continue;
    }
    const whole = payFingerprint(value);
    const short = FINGERPRINT.exec(value);
    if (whole) allow.push({ label, ...whole, address: value });
    else if (short) allow.push({ label, head: short[1], tail: short[2] });
    else problems.push(`GNOMA_PAY_ALLOW entry ${n} ("${label}"): not a Pay Address (a character is wrong or missing) and not a fingerprint of ${FINGERPRINT_CHARS} + ${FINGERPRINT_CHARS} characters`);
  }
  return { allow, problems };
}

/** The entry a checked address matches: the exact address where one is listed, else both ends of it. */
export function allowed(policy: Pick<Policy, 'allow'>, address: string): AllowEntry | null {
  const fp = payFingerprint(address);
  if (!fp) return null;
  const a = address.trim();
  return policy.allow.find((e) => (e.address ? e.address === a : e.head === fp.head && e.tail === fp.tail)) ?? null;
}

/** Where the ledger lives: GNOMA_PAY_HOME, else the user's config directory. */
export function homeDir(env: NodeJS.ProcessEnv, platform: string = process.platform): string {
  if (env.GNOMA_PAY_HOME?.trim()) return env.GNOMA_PAY_HOME.trim();
  if (platform === 'win32' && env.APPDATA) return join(env.APPDATA, 'gnoma-pay-mcp');
  return join(env.XDG_CONFIG_HOME?.trim() || join(homedir(), '.config'), 'gnoma-pay-mcp');
}

export function readPolicy(env: NodeJS.ProcessEnv = process.env): Policy {
  const problems: string[] = [];
  const cap = (name: string, fallback: string): string => {
    const v = env[name]?.trim();
    if (!v) return fallback;
    if (toUnits(v) === null) {
      problems.push(`${name}: expected a plain number of whole tokens above zero, such as 5 or 2.5`);
      return fallback;
    }
    return v;
  };
  const maxPerPayment = cap('GNOMA_PAY_MAX_PER_PAYMENT', DEFAULTS.maxPerPayment);
  const maxPerDay = cap('GNOMA_PAY_MAX_PER_DAY', DEFAULTS.maxPerDay);

  let tokens: string[] = [...DEFAULTS.tokens];
  const listed = env.GNOMA_PAY_TOKENS?.trim();
  if (listed) {
    tokens = [...new Set(listed.split(',').map((t) => t.trim()).filter(Boolean))];
    const bad = tokens.filter((t) => !TOKEN_ID.test(t));
    if (bad.length || !tokens.length) problems.push('GNOMA_PAY_TOKENS: expected token ids such as bsc:usdt, separated by commas');
  }

  const { allow, problems: allowProblems } = parseAllow(env.GNOMA_PAY_ALLOW ?? '');
  problems.push(...allowProblems);

  // Live only on an exact "1": anything else, a typo included, stays a dry run.
  const live = env.GNOMA_PAY_LIVE?.trim();
  if (live && live !== '1' && live !== '0') problems.push('GNOMA_PAY_LIVE: expected 1 (prepare for real) or 0 (dry run)');

  return { maxPerPayment, maxPerDay, tokens, allow, dryRun: live !== '1', home: homeDir(env), problems };
}
