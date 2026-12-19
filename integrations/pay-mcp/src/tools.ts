/**
 * The tools an agent gets. Together they let it get a private tip ready and no more:
 *
 *   policy            what the person allows: caps, recipients, tokens, what is left today
 *   check_recipient   is this a Pay Address, what is its fingerprint, is it on the allowlist
 *   prepare_tip       check everything, write the ledger, hand back the tip request link for the person
 *   list_tips         what was prepared, confirmed or cancelled (a link again only while today's limits still allow it)
 *   confirm_tip       record that the person said they paid
 *   cancel_tip        record that a prepared tip will not be paid
 *
 * There is no tool that pays. The link prepare_tip returns is a tip request link (shared/agenttip.ts):
 * the Shielded Coffee page with the one amount locked, an expiry and the recipient pinned by a hash;
 * the person compares the fingerprint there and approves in AnomaPay or their own wallet. No wallet
 * key is read, asked for or accepted anywhere in this package, and it makes no network call at all:
 * an ENS name is accepted only when the person pinned it to a whole address, and a short code not at
 * all. The one key it holds is its own pairing key (agentkey.ts, made by `gnoma-pay-mcp pair`), which
 * signs tip request links and nothing else; without one the links go out unsigned.
 */
import { anomapayPayUrl, coffeeLinks, COFFEE_NAME_MAX, coffeePayloadOf, decodeCoffeePage, encodeCoffeePage, FINGERPRINT_CHARS, payFingerprint, TOKEN_ID } from '../../../shared/anomapay';
import { AGENT_REASON_MAX, checkAgentText, encodeTipRequest, newTipRef, parseReply, recipientHash, refText, TIP_ENS_NAME, tipRequestLinks, type TipRequest, type TipSigner } from '../../../shared/agenttip';
import { UNSAFE_TEXT } from '../../../shared/text';
import { counts, DAY_MS, Ledger, LedgerError, newId, spent, type Entry, type Status } from './ledger';
import { allowed, fromUnits, toUnits, type Policy } from './policy';

type Json = Record<string, unknown>;
type Args = Record<string, unknown>;

export const MEMO_MAX = 140;
/** The same tip asked again within this long gets the entry it already has, not a second one. */
export const REUSE_MS = 10 * 60 * 1000;

/** Why a tip was not prepared. Each is a decision of the person's limits, not a fault to retry around. */
export type Refusal =
  | 'misconfigured' | 'bad_address' | 'not_allowed' | 'bad_token' | 'token_not_allowed' | 'bad_amount' | 'bad_memo'
  | 'over_per_payment' | 'over_daily_cap' | 'ledger_corrupt' | 'ledger_busy' | 'ledger_io' | 'not_found' | 'wrong_status'
  | 'short_code' | 'bad_link' | 'bad_reason' | 'bad_reply';

export class Refused extends Error {
  constructor(public code: Refusal, message: string, public details: Json = {}) {
    super(message);
    this.name = 'Refused';
  }
}

const schema = (properties: Record<string, unknown>, required: string[] = []) => ({ type: 'object', properties, required, additionalProperties: false });
const PAY_ADDRESS = { type: 'string', minLength: 1, maxLength: 1600, description: 'The recipient: their AnomaPay Pay Address (base58, about 184 characters), their Shielded Coffee tip link (/coffee#…), an ENS name the person pinned to a whole address (name.eth), or the label of an allowlist entry that carries the whole address. Short codes (/c/…) are not accepted: ask for the full tip link.' };
const ID = { type: 'string', pattern: '^tip_[0-9a-f]{16}$', description: 'The id prepare_tip returned.' };

const ASK_PERSON = 'Only the person can change this, in the MCP client\'s config for this server; no tool here can.';
const COMPARE = `Before approving, the person compares the first and last ${FINGERPRINT_CHARS} characters of the recipient shown in AnomaPay with the fingerprint here.`;

export interface Tool {
  name: string;
  title: string;
  description: string;
  inputSchema: ReturnType<typeof schema>;
  /** true when the tool writes nothing */
  readOnly: boolean;
  /** true when the same call made again changes nothing more. Not prepare_tip: after REUSE_MS it is a new tip. */
  idempotent: boolean;
  run: (a: Args) => Json;
}

const fingerprint = (address: string) => {
  const fp = payFingerprint(address)!;
  return { head: fp.head, tail: fp.tail, short: `${fp.head}…${fp.tail}` };
};

/** What a tip page calls the recipient: the allowlist label, never a name read from a link. */
const pageName = (label: string) => (label.length <= COFFEE_NAME_MAX && !UNSAFE_TEXT.test(label) && label.trim() === label ? label : 'Tip');

/**
 * The links a person opens for a tip: AnomaPay's payment request, the plain tip page on the site and
 * on IPFS (kept for older clients), and for a tip prepared since 0.2.0 the tip request link, which
 * locks the amount, carries the reference and expiry, and pins the recipient by its hash. With the
 * pairing key (`sign`), the request link carries its signature and `signed` says so.
 */
export function linksFor(e: Pick<Entry, 'to' | 'label' | 'token' | 'amount' | 'ref' | 'expiresAt' | 'reason' | 'ens'>, sign?: TipSigner): { payUrl: string; tipPage: { web: string; ipfs: string }; request?: { ref: string; expiresAt: string; signed: boolean; link: { web: string; ipfs: string } } } {
  const name = pageName(e.label);
  const links = {
    payUrl: anomapayPayUrl({ payAddress: e.to, token: e.token, amount: e.amount }),
    tipPage: coffeeLinks(encodeCoffeePage({ to: e.to, name, token: e.token, amounts: [e.amount] })),
  };
  if (!e.ref || !e.expiresAt) return links;
  const intent = { h: recipientHash(e.to)!, label: '', reason: e.reason ?? '', ref: e.ref, expires: Math.floor(e.expiresAt / 1000) };
  const req: TipRequest = e.ens
    ? { kind: 'ens', ens: e.ens, name: e.ens, token: e.token, amount: e.amount, intent }
    : { kind: 'address', page: { to: e.to, name, token: e.token, amounts: [e.amount] }, intent };
  return { ...links, request: { ref: refText(e.ref), expiresAt: new Date(e.expiresAt).toISOString(), signed: !!sign, link: tipRequestLinks(encodeTipRequest(req, sign)) } };
}

/**
 * What the tip page's Pay with your wallet takes: tokens with pinned contracts and at most MAX_TIP
 * per tip (shared/walletpay.ts PINS and MAX_TIP). Copied, not imported, so this package carries none
 * of the wallet code; tests/pay-mcp.test.ts holds the copy to the original.
 */
export const WALLET_PAY = { tokens: ['bsc:usdt', 'bsc:usdc'] as readonly string[], maxTip: 25 };

/** Whether the tip page's Pay with your wallet can take this tip. */
export function walletPayFor(token: string, amount: string): { possible: boolean; why?: string } {
  const MAX_TIP = WALLET_PAY.maxTip;
  if (!WALLET_PAY.tokens.includes(token)) return { possible: false, why: `Pay with your wallet does not take ${token}; the person pays in AnomaPay.` };
  if ((toUnits(amount) ?? 0n) > (toUnits(String(MAX_TIP)) ?? 0n)) return { possible: false, why: `Pay with your wallet takes at most ${MAX_TIP} tokens; the person pays in AnomaPay.` };
  return { possible: true };
}

/** Why a prepared tip's link is not handed over again. Each is today's limits no longer covering what was prepared. */
export type Withheld = 'misconfigured' | 'dry_run' | 'recipient_not_allowed' | 'token_not_allowed' | 'over_per_payment' | 'expired';

const WITHHELD: Record<Withheld, string> = {
  misconfigured: 'The server\'s settings cannot be read, so no link is handed over.',
  dry_run: 'The server is in a dry run, which hands over no link.',
  recipient_not_allowed: 'This recipient is no longer on the allowlist.',
  token_not_allowed: 'This token is no longer allowed.',
  over_per_payment: 'This amount is over the cap per tip as it is set now.',
  expired: 'This tip was prepared more than 24 hours ago and no longer counts against the cap. Prepare a new one if the person still wants to pay.',
};

const view = (e: Entry, withLinks: boolean, withheld: Withheld | null = null, sign?: TipSigner): Json => ({
  id: e.id,
  status: e.status,
  recipient: { label: e.label, fingerprint: fingerprint(e.to), address: e.to },
  token: e.token,
  amount: e.amount,
  ...(e.memo ? { memo: e.memo } : {}),
  preparedAt: new Date(e.preparedAt).toISOString(),
  ...(e.confirmedAt ? { confirmedAt: new Date(e.confirmedAt).toISOString() } : {}),
  ...(e.cancelledAt ? { cancelledAt: new Date(e.cancelledAt).toISOString() } : {}),
  ...(e.ref ? { ref: refText(e.ref) } : {}),
  ...(e.reason ? { reason: e.reason } : {}),
  ...(e.requestId ? { requestId: e.requestId } : {}),
  ...(withLinks && e.status === 'prepared' ? (withheld ? { linkWithheld: withheld, linkWithheldWhy: `${WITHHELD[withheld]} ${ASK_PERSON}` } : linksFor(e, sign)) : {}),
});

/** A ledger fault as a refusal, so the agent is told plainly and does not see a stack. */
function guarded<T>(work: () => T): T {
  try {
    return work();
  } catch (e) {
    if (e instanceof LedgerError) throw new Refused(e.code === 'corrupt' ? 'ledger_corrupt' : e.code === 'busy' ? 'ledger_busy' : 'ledger_io', e.message);
    throw e;
  }
}

export function makeTools(policy: Policy, ledger: Ledger, sign?: TipSigner): Tool[] {
  const perPayment = toUnits(policy.maxPerPayment)!;
  const perDay = toUnits(policy.maxPerDay)!;

  const allowance = (entries: Entry[], now: number) => {
    const s = spent(entries, now);
    const left = perDay - s.units;
    return {
      window: 'the last 24 hours, counted from each tip\'s own time (not a calendar day)',
      counted: fromUnits(s.units),
      left: fromUnits(left > 0n ? left : 0n),
      ...(s.freesAt !== null ? { nextRelease: new Date(s.freesAt).toISOString() } : {}),
    };
  };

  /**
   * A link is handed over only for a tip that today's limits would still let through. A tip prepared
   * under wider limits (a recipient since removed, a higher cap, live mode since turned off) or one
   * old enough to have left the cap's window keeps its record and loses its link: otherwise taking
   * someone off the allowlist would not stop a link to them from coming back.
   */
  const withheld = (e: Entry, now: number): Withheld | null => {
    if (policy.problems.length) return 'misconfigured';
    if (policy.dryRun) return 'dry_run';
    if (!allowed(policy, e.to)) return 'recipient_not_allowed';
    if (!policy.tokens.includes(e.token)) return 'token_not_allowed';
    if ((toUnits(e.amount) ?? perPayment + 1n) > perPayment) return 'over_per_payment';
    if (now - e.preparedAt >= DAY_MS) return 'expired';
    return null;
  };

  /**
   * The recipient an argument names, always resolved to an allowlist entry and a whole address:
   *   a label           an allowlist entry that carries the whole address
   *   name.eth          an allowlist entry pinning that name to a whole address (no lookup is made)
   *   a tip link        /coffee#… or its payload: its address must be on the allowlist; the label is
   *                     the allowlist's, never the name written in the link
   *   a Pay Address     on the allowlist
   * A short code (/c/…) is refused: reading it would need Gnoma's server, and this one stays offline.
   */
  const recipient = (to: unknown): { address: string; label: string; source: 'label' | 'ens' | 'link' | 'address'; ens?: string } => {
    if (typeof to !== 'string' || !to.trim() || to.length > 1600) throw new Refused('bad_address', 'to must be a Pay Address, a tip link, a pinned ENS name or the label of an allowed recipient.');
    const text = to.trim();
    const byLabel = policy.allow.find((e) => e.label.toLowerCase() === text.toLowerCase());
    if (byLabel) {
      if (!byLabel.address) throw new Refused('bad_address', `"${byLabel.label}" is on the allowlist by fingerprint only (${byLabel.head}…${byLabel.tail}), so the whole Pay Address is needed: ask the person for it. It is accepted only if both ends match.`);
      return { address: byLabel.address, label: byLabel.label, source: 'label' };
    }
    const path = /^https?:\/\//i.test(text) ? (() => { try { return new URL(text).pathname; } catch { return text; } })() : text;
    if (/^\/?c\/[0-9A-Za-z]{6,8}\/?$/.test(path)) throw new Refused('short_code', 'A short code (/c/…) is stored on Gnoma\'s server, and this server makes no network call. Ask the person for the creator\'s full tip link or Pay Address.');
    const ensName = (/^(?:\/(?:zh|ko|vi))?\/coffee\/([^/?#]+)\/?$/.exec(path)?.[1] ?? text).toLowerCase();
    if (TIP_ENS_NAME.test(ensName) && !text.includes('#')) {
      const pinned = policy.allow.find((e) => e.ens === ensName);
      if (!pinned?.address) throw new Refused('not_allowed', `This ENS name is not pinned on the allowlist. Names are accepted only as label=<name>.eth@<whole Pay Address>, so a change to the name cannot change who is paid. ${ASK_PERSON}`, { allowed: policy.allow.map((e) => e.label) });
      return { address: pinned.address, label: pinned.label, source: 'ens', ens: ensName };
    }
    let address = text;
    let source: 'link' | 'address' = 'address';
    if (!payFingerprint(text) && (text.includes('#') || /^(?:ey|Ag)[A-Za-z0-9_-]{98,1498}$/.test(text))) {
      const page = decodeCoffeePage(coffeePayloadOf(text));
      if (!page) throw new Refused('bad_link', 'That tip link is cut short or changed: it does not decode. Ask the person to copy the whole link again.');
      address = page.to;
      source = 'link';
    }
    if (!payFingerprint(address)) throw new Refused('bad_address', 'Not a Pay Address: expected base58 of 135 bytes with a valid CRC-32. A character is wrong or missing; ask the person to copy it again from AnomaPay. (A 0x address is not a Pay Address.)');
    const entry = allowed(policy, address);
    if (!entry) {
      throw new Refused('not_allowed', policy.allow.length
        ? `This recipient (${fingerprint(address).short}) is not on the allowlist. ${ASK_PERSON}`
        : `No recipient is allowed yet: the allowlist (GNOMA_PAY_ALLOW) is empty. ${ASK_PERSON}`, { fingerprint: fingerprint(address), allowed: policy.allow.map((e) => e.label) });
    }
    return { address, label: entry.label, source };
  };

  const find = (entries: Entry[], id: unknown): Entry => {
    const e = typeof id === 'string' ? entries.find((x) => x.id === id) : undefined;
    if (!e) throw new Refused('not_found', 'No tip with that id in the ledger. Use list_tips.');
    return e;
  };

  return [
    {
      name: 'policy',
      title: 'What the person allows',
      description: 'The limits the person set for this server: the cap per tip, the cap per 24 hours and how much of it is left, the tokens and the recipients allowed, and whether this is a dry run. Read this first. No tool can change any of it.',
      inputSchema: schema({}),
      readOnly: true,
      idempotent: true,
      run: () => {
        let today: Json;
        try {
          today = allowance(ledger.read(), ledger.now());
        } catch (e) {
          if (!(e instanceof LedgerError)) throw e;
          today = { unknown: true, reason: e.message };
        }
        return {
          mode: policy.dryRun ? 'dry-run' : 'live',
          modeMeans: policy.dryRun
            ? 'prepare_tip runs every check and says what it would prepare, but records nothing, and no tool hands over a link, not even for a tip prepared earlier. confirm_tip and cancel_tip still update the record of a tip prepared before the dry run. The person turns this off with GNOMA_PAY_LIVE=1.'
            : 'prepare_tip records the tip and returns a link. The person still approves every payment in AnomaPay; this server cannot pay.',
          maxPerPayment: policy.maxPerPayment,
          maxPerDay: policy.maxPerDay,
          unit: 'whole tokens; the caps add every allowed token together, so they suit tokens of one value (dollar stablecoins)',
          today,
          tokens: policy.tokens,
          recipients: policy.allow.map((e) => ({ label: e.label, fingerprint: `${e.head}…${e.tail}`, matchedBy: e.address ? 'the whole address' : `the first and last ${FINGERPRINT_CHARS} characters` })),
          ledger: ledger.path,
          canPay: false,
          ...(policy.problems.length ? { problems: policy.problems, blocked: `Nothing will be prepared until these settings are fixed. ${ASK_PERSON}` } : {}),
        };
      },
    },
    {
      name: 'check_recipient',
      title: 'Check a recipient',
      description: 'Checks a recipient the way prepare_tip will: a Pay Address (characters, length, CRC-32), a Shielded Coffee tip link, or an ENS name the person pinned to a whole address. Returns the fingerprint and whether the person\'s allowlist has it. Works offline. It cannot tell who owns the address or whether AnomaPay will accept it.',
      inputSchema: schema({ address: { type: 'string', maxLength: 1600, description: 'A Pay Address (base58, about 184 characters), a tip link, or a pinned name.eth.' } }, ['address']),
      readOnly: true,
      idempotent: true,
      run: (a) => {
        const text = typeof a.address === 'string' ? a.address.trim() : '';
        try {
          const r = recipient(text);
          return { valid: true, fingerprint: fingerprint(r.address), allowed: true, label: r.label, source: r.source, ...(r.ens ? { ens: r.ens } : {}), checksumOnly: 'The CRC catches typing mistakes. It proves nothing about who owns the address.' };
        } catch (e) {
          if (!(e instanceof Refused)) throw e;
          if (e.code === 'not_allowed' && e.details.fingerprint) return { valid: true, fingerprint: e.details.fingerprint, allowed: false, note: ASK_PERSON, checksumOnly: 'The CRC catches typing mistakes. It proves nothing about who owns the address.' };
          return { valid: false, reason: e.message };
        }
      },
    },
    {
      name: 'prepare_tip',
      title: 'Prepare a private tip',
      description: 'Gets one private tip ready for the person to approve: checks the recipient against the allowlist and the amount against the cap per tip and the cap per 24 hours, records it in the local ledger and returns a tip request link (request.link: the tip page with this one amount locked, the recipient pinned and an expiry 24 hours ahead) plus the plain AnomaPay link. It does not pay. In a dry run it only reports what it would do. A refusal is the person\'s limit at work: tell them, do not try another way.',
      inputSchema: schema(
        {
          to: PAY_ADDRESS,
          amount: { type: 'string', description: 'Whole tokens as a decimal string, e.g. "5" or "2.5".' },
          token: { type: 'string', description: `Token id, <network>:<symbol> in lower case. Default: the first allowed token (${policy.tokens[0] ?? 'none'}).` },
          memo: { type: 'string', maxLength: MEMO_MAX, description: 'A note for the ledger: why this tip. Kept on this machine only; it is not sent with the payment.' },
          reason: { type: 'string', maxLength: AGENT_REASON_MAX, description: `Why this tip, in the person's words, shown folded away on the tip page as the link's words: plain text, at most ${AGENT_REASON_MAX} characters, no links, addresses or long numbers. Anyone with the link can read it.` },
        },
        ['to', 'amount'],
      ),
      readOnly: false,
      idempotent: false,
      run: (a) => {
        if (policy.problems.length) throw new Refused('misconfigured', `Nothing is prepared while the server's settings cannot be read: ${policy.problems.join('; ')}. ${ASK_PERSON}`, { problems: policy.problems });
        const to = recipient(a.to);
        const token = a.token === undefined ? policy.tokens[0] : a.token;
        if (typeof token !== 'string' || !TOKEN_ID.test(token)) throw new Refused('bad_token', 'token must be a token id such as bsc:usdt.');
        if (!policy.tokens.includes(token)) throw new Refused('token_not_allowed', `${token} is not a token the person allowed (${policy.tokens.join(', ')}). ${ASK_PERSON}`, { tokens: policy.tokens });
        const units = toUnits(a.amount);
        if (units === null) throw new Refused('bad_amount', 'amount must be a decimal string in whole tokens above zero, e.g. "5" or "2.5", with at most 18 decimals.');
        const amount = a.amount as string;
        const memo = a.memo === undefined || a.memo === '' ? undefined : a.memo;
        if (memo !== undefined && (typeof memo !== 'string' || memo.trim().length > MEMO_MAX || !memo.trim() || UNSAFE_TEXT.test(memo))) throw new Refused('bad_memo', `memo must be one line of plain text, at most ${MEMO_MAX} characters.`);
        const reason = checkAgentText(a.reason, AGENT_REASON_MAX);
        if (reason === null) throw new Refused('bad_reason', `reason must be plain text of at most ${AGENT_REASON_MAX} characters with no links, handles, addresses or runs of six or more digits. Leave it out if unsure.`);
        if (units > perPayment) throw new Refused('over_per_payment', `${amount} is over the cap of ${policy.maxPerPayment} per tip. ${ASK_PERSON}`, { maxPerPayment: policy.maxPerPayment });

        const check = (entries: Entry[], now: number) => {
          const s = spent(entries, now);
          if (s.units + units > perDay) {
            throw new Refused('over_daily_cap', `This tip would pass the cap of ${policy.maxPerDay} per 24 hours: ${fromUnits(s.units)} is already counted, ${fromUnits(perDay - s.units > 0n ? perDay - s.units : 0n)} is left. ${ASK_PERSON}`, { maxPerDay: policy.maxPerDay, today: allowance(entries, now) });
          }
        };

        if (policy.dryRun) {
          return guarded(() => {
            const entries = ledger.read();
            const now = ledger.now();
            check(entries, now);
            return {
              dryRun: true,
              wouldPrepare: { recipient: { label: to.label, source: to.source, fingerprint: fingerprint(to.address) }, token, amount, ...(memo ? { memo: (memo as string).trim() } : {}), ...(reason ? { reason } : {}) },
              walletPay: walletPayFor(token, amount),
              today: allowance(entries, now),
              note: 'Dry run: every check passed, nothing was recorded and no link was made. To prepare tips for real the person sets GNOMA_PAY_LIVE=1 in this server\'s config and restarts it; no tool can.',
            };
          });
        }

        return guarded(() =>
          ledger.update<Json>((entries, now) => {
            // The same tip asked twice in a row (a retry, a repeated step) is one tip, not two.
            const same = entries.find((e) => withheld(e, now) === null && e.status === 'prepared' && e.to === to.address && e.token === token && toUnits(e.amount) === units && (e.memo ?? '') === ((memo as string | undefined)?.trim() ?? '') && (e.reason ?? '') === reason && (e.ens ?? '') === (to.ens ?? '') && now - e.preparedAt < REUSE_MS && now >= e.preparedAt);
            const extra = (e: Entry) => ({ recipient: { label: e.label, source: to.source, fingerprint: fingerprint(e.to), address: e.to }, walletPay: walletPayFor(e.token, e.amount) });
            if (same) return { entries: null, result: { ...view(same, true, withheld(same, now), sign), ...extra(same), reused: true, today: allowance(entries, now), next: `This tip was already prepared; it is the same entry, counted once. Nothing has been paid. ${COMPARE}` } };
            check(entries, now);
            const entry: Entry = { id: newId(), status: 'prepared', to: to.address, label: to.label, token, amount, ...(memo ? { memo: (memo as string).trim() } : {}), preparedAt: now, ref: newTipRef(), expiresAt: now + DAY_MS, ...(reason ? { reason } : {}), ...(to.ens ? { ens: to.ens } : {}) };
            const next = [...entries, entry];
            return {
              entries: next,
              result: {
                ...view(entry, true, null, sign),
                ...extra(entry),
                today: allowance(next, now),
                next: `Nothing has been paid. Give the person request.link.web to open (request.link.ipfs is the same page on the IPFS copy; payUrl opens AnomaPay directly): the page shows the recipient's fingerprint and this one amount, and they approve in AnomaPay or their own wallet. ${COMPARE} After a wallet payment the page shows a line "Done: <reference> <request id>"; when the person pastes it or says it is done, call confirm_tip (with reply when they pasted one). If they decide not to pay, call cancel_tip.`,
              },
            };
          }),
        );
      },
    },
    {
      name: 'list_tips',
      title: 'The ledger',
      description: 'Tips this server prepared, newest first, with their status (prepared, confirmed, cancelled) and whether each still counts against the cap. A prepared tip comes with its links again only while today\'s limits still allow it (recipient on the allowlist, token allowed, amount within the cap per tip, live mode, prepared within the last 24 hours); otherwise linkWithheld says why, and that is the person\'s decision.',
      inputSchema: schema({ status: { type: 'string', enum: ['prepared', 'confirmed', 'cancelled'] }, limit: { type: 'integer', minimum: 1, maximum: 100, default: 20 } }),
      readOnly: true,
      idempotent: true,
      run: (a) =>
        guarded(() => {
          const entries = ledger.read();
          const now = ledger.now();
          const status = a.status === 'prepared' || a.status === 'confirmed' || a.status === 'cancelled' ? (a.status as Status) : undefined;
          const limit = typeof a.limit === 'number' && Number.isFinite(a.limit) ? Math.min(100, Math.max(1, Math.floor(a.limit))) : 20;
          const match = entries.filter((e) => !status || e.status === status).reverse();
          return { tips: match.slice(0, limit).map((e) => ({ ...view(e, true, withheld(e, now), sign), countsToday: counts(e, now) })), total: match.length, today: allowance(entries, now) };
        }),
    },
    {
      name: 'confirm_tip',
      title: 'Record that the person paid',
      description: 'Marks a prepared tip as confirmed. Call it only after the person tells you they approved the payment, or pastes the tip page\'s line "Done: <reference> <request id>" (pass it as reply: its reference must be this tip\'s). A shielded payment cannot be seen from outside, so this server takes their word and checks only the line\'s format. A confirmed tip keeps counting against the cap for 24 hours from now.',
      inputSchema: schema({ id: ID, reply: { type: 'string', maxLength: 200, description: 'The line the tip page showed after a wallet payment, as the person pasted it: "Done: K7Q2-9MZD <request id>".' } }, ['id']),
      readOnly: false,
      idempotent: true,
      run: (a) =>
        guarded(() =>
          ledger.update<Json>((entries, now) => {
            const e = find(entries, a.id);
            const reply = a.reply === undefined || a.reply === '' ? null : parseReply(a.reply);
            if (a.reply !== undefined && a.reply !== '' && !reply) throw new Refused('bad_reply', 'reply must be the line the tip page showed, "Done: <reference> <request id>", as the person pasted it.');
            if (reply && reply.ref !== e.ref) throw new Refused('bad_reply', e.ref ? `That line is for another request: this tip's reference is ${refText(e.ref)}. Ask the person which tip they paid.` : 'This tip was prepared without a request reference, so no reply line can match it. Confirm without reply if the person says they paid.');
            if (e.status === 'confirmed') return { entries: null, result: { ...view(e, false), already: true } };
            if (e.status !== 'prepared') throw new Refused('wrong_status', `This tip was ${e.status}; it cannot be confirmed. Prepare a new one if the person wants to pay.`);
            const done: Entry = { ...e, status: 'confirmed', confirmedAt: now, ...(reply?.requestId ? { requestId: reply.requestId } : {}) };
            const next = entries.map((x) => (x.id === e.id ? done : x));
            return { entries: next, result: { ...view(done, false), today: allowance(next, now), note: 'Recorded on the person\'s word. This server did not and cannot verify the payment.' } };
          }),
        ),
    },
    {
      name: 'cancel_tip',
      title: 'Cancel a prepared tip',
      description: 'Records that a prepared tip will not be paid. Its link cannot be recalled (it is only a filled-in form, and nothing is paid unless the person approves it), so the amount keeps counting against the cap until 24 hours after it was prepared. A confirmed tip cannot be cancelled.',
      inputSchema: schema({ id: ID }, ['id']),
      readOnly: false,
      idempotent: true,
      run: (a) =>
        guarded(() =>
          ledger.update<Json>((entries, now) => {
            const e = find(entries, a.id);
            if (e.status === 'cancelled') return { entries: null, result: { ...view(e, false), already: true } };
            if (e.status !== 'prepared') throw new Refused('wrong_status', 'This tip is confirmed as paid; a payment cannot be undone from here.');
            const gone: Entry = { ...e, status: 'cancelled', cancelledAt: now };
            const next = entries.map((x) => (x.id === e.id ? gone : x));
            return { entries: next, result: { ...view(gone, false), today: allowance(next, now) } };
          }),
        ),
    },
  ];
}


