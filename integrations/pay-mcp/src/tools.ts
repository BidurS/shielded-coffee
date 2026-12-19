/**
 * The tools an agent gets. Together they let it get a private tip ready and no more:
 *
 *   policy            what the person allows: caps, recipients, tokens, what is left today
 *   check_recipient   is this a Pay Address, what is its fingerprint, is it on the allowlist
 *   prepare_tip       check everything, write the ledger, hand back the link for the person
 *   list_tips         what was prepared, confirmed or cancelled (a link again only while today's limits still allow it)
 *   confirm_tip       record that the person said they paid
 *   cancel_tip        record that a prepared tip will not be paid
 *
 * There is no tool that pays. The link prepare_tip returns opens AnomaPay (or the Shielded Coffee
 * page) with the recipient, token and amount filled in; the person reads it there, compares the
 * fingerprint and approves with their own wallet. No key is read, asked for or accepted anywhere
 * in this package, and it makes no network call at all.
 */
import { anomapayPayUrl, coffeeLinks, COFFEE_NAME_MAX, encodeCoffeePage, FINGERPRINT_CHARS, payFingerprint, TOKEN_ID } from '../../../shared/anomapay';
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
  | 'over_per_payment' | 'over_daily_cap' | 'ledger_corrupt' | 'ledger_busy' | 'ledger_io' | 'not_found' | 'wrong_status';

export class Refused extends Error {
  constructor(public code: Refusal, message: string, public details: Json = {}) {
    super(message);
    this.name = 'Refused';
  }
}

const schema = (properties: Record<string, unknown>, required: string[] = []) => ({ type: 'object', properties, required, additionalProperties: false });
const PAY_ADDRESS = { type: 'string', minLength: 1, maxLength: 200, description: 'The recipient\'s AnomaPay Pay Address (base58, about 184 characters), or the label of an allowlist entry that carries the whole address.' };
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

/** The links a person opens for a tip: AnomaPay's payment request, and the tip page on the site and on IPFS. */
export function linksFor(e: Pick<Entry, 'to' | 'label' | 'token' | 'amount'>): { payUrl: string; tipPage: { web: string; ipfs: string } } {
  const name = e.label.length <= COFFEE_NAME_MAX && !UNSAFE_TEXT.test(e.label) ? e.label : 'Tip';
  return {
    payUrl: anomapayPayUrl({ payAddress: e.to, token: e.token, amount: e.amount }),
    tipPage: coffeeLinks(encodeCoffeePage({ to: e.to, name, token: e.token, amounts: [e.amount] })),
  };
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

const view = (e: Entry, withLinks: boolean, withheld: Withheld | null = null): Json => ({
  id: e.id,
  status: e.status,
  recipient: { label: e.label, fingerprint: fingerprint(e.to), address: e.to },
  token: e.token,
  amount: e.amount,
  ...(e.memo ? { memo: e.memo } : {}),
  preparedAt: new Date(e.preparedAt).toISOString(),
  ...(e.confirmedAt ? { confirmedAt: new Date(e.confirmedAt).toISOString() } : {}),
  ...(e.cancelledAt ? { cancelledAt: new Date(e.cancelledAt).toISOString() } : {}),
  ...(withLinks && e.status === 'prepared' ? (withheld ? { linkWithheld: withheld, linkWithheldWhy: `${WITHHELD[withheld]} ${ASK_PERSON}` } : linksFor(e)) : {}),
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

export function makeTools(policy: Policy, ledger: Ledger): Tool[] {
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

  /** The recipient an argument names: a Pay Address, or the label of an allowlist entry holding one. */
  const recipient = (to: unknown): { address: string; label: string } => {
    if (typeof to !== 'string' || !to.trim()) throw new Refused('bad_address', 'to must be a Pay Address or the label of an allowed recipient.');
    const byLabel = policy.allow.find((e) => e.label.toLowerCase() === to.trim().toLowerCase());
    if (byLabel) {
      if (!byLabel.address) throw new Refused('bad_address', `"${byLabel.label}" is on the allowlist by fingerprint only (${byLabel.head}…${byLabel.tail}), so the whole Pay Address is needed: ask the person for it. It is accepted only if both ends match.`);
      return { address: byLabel.address, label: byLabel.label };
    }
    const address = to.trim();
    if (!payFingerprint(address)) throw new Refused('bad_address', 'Not a Pay Address: expected base58 of 135 bytes with a valid CRC-32. A character is wrong or missing; ask the person to copy it again from AnomaPay. (A 0x address is not a Pay Address.)');
    const entry = allowed(policy, address);
    if (!entry) {
      throw new Refused('not_allowed', policy.allow.length
        ? `This recipient (${fingerprint(address).short}) is not on the allowlist. ${ASK_PERSON}`
        : `No recipient is allowed yet: the allowlist (GNOMA_PAY_ALLOW) is empty. ${ASK_PERSON}`, { fingerprint: fingerprint(address), allowed: policy.allow.map((e) => e.label) });
    }
    return { address, label: entry.label };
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
      description: 'Checks that a string is a well-formed AnomaPay Pay Address (characters, length, CRC-32), returns its fingerprint and says whether the person\'s allowlist has it. Works offline. It cannot tell who owns the address or whether AnomaPay will accept it.',
      inputSchema: schema({ address: { type: 'string', maxLength: 200, description: 'A Pay Address (base58, about 184 characters).' } }, ['address']),
      readOnly: true,
      idempotent: true,
      run: (a) => {
        const address = typeof a.address === 'string' ? a.address.trim() : '';
        if (!payFingerprint(address)) return { valid: false, reason: 'Not a Pay Address: expected base58 of 135 bytes with a valid CRC-32. A character is wrong or missing, or this is another kind of address.' };
        const entry = allowed(policy, address);
        return { valid: true, fingerprint: fingerprint(address), allowed: !!entry, ...(entry ? { label: entry.label } : { note: ASK_PERSON }), checksumOnly: 'The CRC catches typing mistakes. It proves nothing about who owns the address.' };
      },
    },
    {
      name: 'prepare_tip',
      title: 'Prepare a private tip',
      description: 'Gets one private tip ready for the person to approve: checks the recipient against the allowlist and the amount against the cap per tip and the cap per 24 hours, records it in the local ledger and returns the AnomaPay link (and the Shielded Coffee page) with everything filled in. It does not pay. In a dry run it only reports what it would do. A refusal is the person\'s limit at work: tell them, do not try another way.',
      inputSchema: schema(
        {
          to: PAY_ADDRESS,
          amount: { type: 'string', description: 'Whole tokens as a decimal string, e.g. "5" or "2.5".' },
          token: { type: 'string', description: `Token id, <network>:<symbol> in lower case. Default: the first allowed token (${policy.tokens[0] ?? 'none'}).` },
          memo: { type: 'string', maxLength: MEMO_MAX, description: 'A note for the ledger: why this tip. Kept on this machine only; it is not sent with the payment.' },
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
              wouldPrepare: { recipient: { label: to.label, fingerprint: fingerprint(to.address) }, token, amount, ...(memo ? { memo: (memo as string).trim() } : {}) },
              today: allowance(entries, now),
              note: 'Dry run: every check passed, nothing was recorded and no link was made. To prepare tips for real the person sets GNOMA_PAY_LIVE=1 in this server\'s config and restarts it; no tool can.',
            };
          });
        }

        return guarded(() =>
          ledger.update<Json>((entries, now) => {
            // The same tip asked twice in a row (a retry, a repeated step) is one tip, not two.
            const same = entries.find((e) => withheld(e, now) === null && e.status === 'prepared' && e.to === to.address && e.token === token && toUnits(e.amount) === units && (e.memo ?? '') === ((memo as string | undefined)?.trim() ?? '') && now - e.preparedAt < REUSE_MS && now >= e.preparedAt);
            if (same) return { entries: null, result: { ...view(same, true, withheld(same, now)), reused: true, today: allowance(entries, now), next: `This tip was already prepared; it is the same entry, counted once. Nothing has been paid. ${COMPARE}` } };
            check(entries, now);
            const entry: Entry = { id: newId(), status: 'prepared', to: to.address, label: to.label, token, amount, ...(memo ? { memo: (memo as string).trim() } : {}), preparedAt: now };
            const next = [...entries, entry];
            return {
              entries: next,
              result: {
                ...view(entry, true),
                today: allowance(next, now),
                next: `Nothing has been paid. Give the person payUrl (or tipPage) to open: AnomaPay shows the recipient, token and amount, and they approve with their own wallet. ${COMPARE} When they say it is done, call confirm_tip; if they decide not to pay, call cancel_tip.`,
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
          return { tips: match.slice(0, limit).map((e) => ({ ...view(e, true, withheld(e, now)), countsToday: counts(e, now) })), total: match.length, today: allowance(entries, now) };
        }),
    },
    {
      name: 'confirm_tip',
      title: 'Record that the person paid',
      description: 'Marks a prepared tip as confirmed. Call it only after the person tells you they approved the payment in AnomaPay: a shielded payment cannot be seen from outside, so this server takes their word and cannot check it. A confirmed tip keeps counting against the cap for 24 hours from now.',
      inputSchema: schema({ id: ID }, ['id']),
      readOnly: false,
      idempotent: true,
      run: (a) =>
        guarded(() =>
          ledger.update<Json>((entries, now) => {
            const e = find(entries, a.id);
            if (e.status === 'confirmed') return { entries: null, result: { ...view(e, false), already: true } };
            if (e.status !== 'prepared') throw new Refused('wrong_status', `This tip was ${e.status}; it cannot be confirmed. Prepare a new one if the person wants to pay.`);
            const done: Entry = { ...e, status: 'confirmed', confirmedAt: now };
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


