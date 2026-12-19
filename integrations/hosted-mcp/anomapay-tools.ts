/**
 * The three `anomapay_*` tools of the Gnoma Explorer's hosted MCP server (POST https://exploreanoma.com/mcp),
 * where they sit beside the explorer's own tools (those are routes of its API and are not part of
 * this repository).
 *
 * They are the Shielded Coffee helpers (shared/anomapay.ts) as tools: plain byte work. They read no
 * database, keep nothing, hold no secret and never call AnomaPay, so they can check an address and
 * build a link but cannot pay, and cannot say whether AnomaPay will accept a payer or a recipient.
 * integrations/pay-mcp does the same on the person's own machine, with spending limits.
 *
 * The host's JSON-RPC layer (stateless Streamable HTTP, one JSON body per request) is a thin
 * wrapper: `callTool` below returns the same `tools/call` result it sends.
 */
import { AMOUNT, ANOMAPAY_APP, ANOMAPAY_SIGN_IN, anomapayPayUrl, anomapaySendUrl, COFFEE_NAME_MAX, coffeeLinks, encodeCoffeePage, FALLBACK_TOKENS, FINGERPRINT_CHARS, isAmount, PAY_ADDRESS_BYTES, payFingerprint, TOKEN_ID } from '../../shared/anomapay';
import { UNSAFE_TEXT } from '../../shared/text';

type Json = unknown;
type Args = Record<string, unknown>;
const schema = (properties: Record<string, unknown>, required: string[] = []) => ({ type: 'object', properties, required, additionalProperties: false });

export interface Tool {
  name: string;
  title: string;
  description: string;
  inputSchema: ReturnType<typeof schema>;
  /** The answer, or an error to hand back. */
  local: (a: Args) => Json | { error: string };
}

/** The instruction line the host adds to its server instructions for these tools. */
export const INSTRUCTIONS = 'Private payments: the anomapay_* tools check an AnomaPay Pay Address and build a payment link for a person to open and approve in AnomaPay. They never pay, never see a key and never call AnomaPay. Always show the person the address\'s fingerprint (its first and last characters) and ask them to compare it in AnomaPay before they approve. A Pay Address is not a 0x address and cannot be looked up in the explorer.';

/** A Pay Address is 184 or 185 base58 characters; the schema refuses anything far off before the CRC is checked. */
const PAY_ADDRESS = { type: 'string', minLength: 150, maxLength: 200, pattern: '^[1-9A-HJ-NP-Za-km-z]+$', description: 'An AnomaPay Pay Address: base58, about 184 characters. Not a 0x address.' };
const NOT_PAY_ADDRESS = `not a Pay Address: expected base58 of ${PAY_ADDRESS_BYTES} bytes (four public keys and a CRC-32). A character is wrong or missing; ask the person to copy it again from their AnomaPay app.`;
const CHECK_NOTE = `The checksum catches typing mistakes only. It does not say who owns the address, and it does not say whether AnomaPay will accept the payer or the recipient: AnomaPay screens addresses and refuses some regions on its own servers. Show the person the first and last ${FINGERPRINT_CHARS} characters and ask them to compare both in AnomaPay before approving.`;
/** anomapay.app forgets a pending payment request when it asks for a sign-in first. */
const SIGN_IN_NOTE = `If AnomaPay asks the person to sign in, it forgets the payment: they should sign in at ${ANOMAPAY_SIGN_IN} first, or open the payment link (payUrl) again after signing in, and the recipient and amount fill in again.`;

/** The address's fingerprint and the links made from it, from the one checked address. */
function payTarget(address: unknown): { address: string; head: string; tail: string } | null {
  if (typeof address !== 'string') return null;
  const fp = payFingerprint(address);
  return fp ? { address: address.trim(), ...fp } : null;
}

export const TOOLS: Tool[] = [
  {
    name: 'anomapay_verify_pay_address',
    title: 'Check an AnomaPay Pay Address',
    description: 'Checks that a string is a well-formed AnomaPay Pay Address (characters, length and CRC-32) and returns its fingerprint: the first and last characters a payer compares in AnomaPay. Answered offline: nothing is stored and AnomaPay is not called. It cannot tell who owns the address.',
    inputSchema: schema({ address: PAY_ADDRESS }, ['address']),
    local: (a) => {
      const t = payTarget(a.address);
      if (!t) return { valid: false, reason: NOT_PAY_ADDRESS };
      return { valid: true, address: t.address, fingerprint: { head: t.head, tail: t.tail, chars: FINGERPRINT_CHARS, short: `${t.head}…${t.tail}` }, bytes: PAY_ADDRESS_BYTES, sendUrl: anomapaySendUrl(t.address), note: CHECK_NOTE };
    },
  },
  {
    name: 'anomapay_pay_request',
    title: 'Build a private payment link',
    description: 'Builds the links for one private payment to a Pay Address: the AnomaPay payment request (recipient, token and amount filled in, for the person to review and approve in AnomaPay) and the Shielded Coffee tip page on this site and on its IPFS copy. Nothing is paid, stored or sent to AnomaPay: a person opens the link and approves with their own wallet. AnomaPay drops a payment request when it has to ask for a sign-in first, so a person who is not signed in should sign in at https://anomapay.app/ first, or open the link again afterwards; the tip page explains this.',
    inputSchema: schema(
      {
        address: PAY_ADDRESS,
        token: { type: 'string', pattern: TOKEN_ID.source, default: 'bsc:usdt', description: 'Token id as AnomaPay names it: `<network>:<symbol>`, lower case. See anomapay_supported.' },
        amount: { type: 'string', pattern: AMOUNT.source, description: 'Whole tokens as a decimal string, e.g. "5" or "2.5". Above zero, at most 1,000,000.' },
        name: { type: 'string', maxLength: COFFEE_NAME_MAX, description: 'What the tip page calls the recipient. Plain text; default "Tip".' },
      },
      ['address', 'amount'],
    ),
    local: (a) => {
      const t = payTarget(a.address);
      if (!t) return { error: NOT_PAY_ADDRESS };
      const token = a.token === undefined ? 'bsc:usdt' : a.token;
      if (typeof token !== 'string' || !TOKEN_ID.test(token)) return { error: 'token must be a token id such as bsc:usdt (lower case, <network>:<symbol>)' };
      if (typeof a.amount !== 'string' || !isAmount(a.amount)) return { error: 'amount must be a decimal string in whole tokens, above zero and at most 1000000, e.g. "5" or "2.5"' };
      const name = a.name === undefined ? 'Tip' : a.name;
      if (typeof name !== 'string' || !name.trim() || name.trim().length > COFFEE_NAME_MAX || UNSAFE_TEXT.test(name)) return { error: `name must be plain text of at most ${COFFEE_NAME_MAX} characters` };
      const tipPage = coffeeLinks(encodeCoffeePage({ to: t.address, name: name.trim(), token, amounts: [a.amount] }));
      return {
        recipient: { address: t.address, fingerprint: { head: t.head, tail: t.tail, chars: FINGERPRINT_CHARS, short: `${t.head}…${t.tail}` } },
        token,
        amount: a.amount,
        knownToken: FALLBACK_TOKENS.some((x) => x.id === token),
        payUrl: anomapayPayUrl({ payAddress: t.address, token, amount: a.amount }),
        sendUrl: anomapaySendUrl(t.address, token),
        tipPage,
        note: `Nothing has been paid. ${CHECK_NOTE} ${SIGN_IN_NOTE}`,
      };
    },
  },
  {
    name: 'anomapay_supported',
    title: 'What a private payment link can ask for',
    description: 'The tokens and networks a payment link can name, the formats (Pay Address, payment request, tip page) and what these tools cannot do. The token list is the built-in one this site ships; AnomaPay\'s own app shows the live list.',
    inputSchema: schema({}),
    local: () => ({
      app: ANOMAPAY_APP,
      tokens: FALLBACK_TOKENS,
      defaultToken: 'bsc:usdt',
      amount: { unit: 'whole tokens, as a decimal string', pattern: AMOUNT.source, max: '1000000' },
      payAddress: { encoding: 'base58', bytes: PAY_ADDRESS_BYTES, layout: 'four public keys (33 + 33 + 33 + 32 bytes), then a big-endian CRC-32 of them', fingerprintChars: FINGERPRINT_CHARS },
      payRequest: `${ANOMAPAY_APP}/personal/pay/<base58( pay address bytes ‖ utf8("<network>:<symbol>|<amount>") )>`,
      limits: ['These tools build links; a person approves every payment in AnomaPay with their own wallet.', 'The token list is built in and may lag AnomaPay\'s live list.', 'AnomaPay refuses some regions and screens addresses on its own servers; nothing here can tell in advance, and nothing here works around it.', 'A shielded payment cannot be seen from outside, so no tool here can confirm that one was made.', SIGN_IN_NOTE],
    }),
  },
];

/** What the host answers a `tools/call` with: the answer as text and as structure, or a tool error. */
export function callTool(name: string, args: Args = {}): { isError?: true; content: { type: 'text'; text: string }[]; structuredContent?: Json } {
  const tool = TOOLS.find((t) => t.name === name);
  if (!tool) return { isError: true, content: [{ type: 'text', text: `unknown tool: ${name}` }] };
  const answer = tool.local(args);
  if (answer && typeof answer === 'object' && typeof (answer as { error?: unknown }).error === 'string' && Object.keys(answer).length === 1) {
    return { isError: true, content: [{ type: 'text', text: (answer as { error: string }).error }] };
  }
  return { content: [{ type: 'text', text: JSON.stringify(answer) }], structuredContent: answer };
}
