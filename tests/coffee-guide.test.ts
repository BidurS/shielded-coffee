/**
 * The Shielded Coffee integration guide for AI agents (public/coffee/llms.txt, served on
 * exploreanoma.com at /coffee/llms.txt): it links only where a tip may go, its worked example and
 * both encoders agree with the site's own decoder, its numbers are the code's, its MCP tool names
 * are the hosted server's, and the builder points to it.
 */
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { TOOLS } from '../integrations/hosted-mcp/anomapay-tools';
import { COFFEE_NAME_MAX, COFFEE_NOTE_MAX, COFFEE_WEB_ORIGIN, decodeCoffeePage, encodeCoffeePage, encodeCoffeePageCompact, FALLBACK_TOKENS, FINGERPRINT_CHARS, payFingerprint } from '../shared/anomapay';
import { AGENT_LABEL_MAX, AGENT_REASON_MAX, decodeTipRequest, LINK_WORDS, parseReply, recipientHash, TIP_REQUEST_TTL_MAX } from '../shared/agenttip';
import { MAX_TIP, PERMIT_SECONDS, pinsFor } from '../shared/walletpay';
import { TIP_BOT, TIP_LIMITS } from '../shared/tips';
import { COFFEE_LAYOUTS, MAX_FRAME_HEIGHT, MIN_FRAME_HEIGHT, RESIZE_MESSAGE, coffeeIframeSnippet, resizeHostScript } from '../src/lib/widgets';
import { DEFAULTS as PAY_MCP_DEFAULTS } from '../integrations/pay-mcp/src/policy';

const ROOT = join(__dirname, '..');
const read = (p: string) => readFileSync(join(ROOT, p), 'utf8');
const GUIDE = read('public/coffee/llms.txt');
/** Gnoma Explorer's own public Pay Address, the one its tip page and the guide's worked example use. */
const GNOMA_PAY_ADDRESS = '3XznF9dXov6JUiJjzvmvHvipbN7fW4Db4uAJyBc6sqBqFdYbbzY9kpWdE5rZAMNYrGBqMnNxL6bDcHpXPUEP2qKpLqEicmiKWPycLdCceqLHGpsowPPj7pYFLFqWix5FHYhipVcUfBhsaW1RhjP4AMTP95GyExTJQWc88nALo3wt7vA7CKo9aBSP';
/** The fenced blocks of one language tag, in order. */
const blocks = (lang: string) => [...GUIDE.matchAll(new RegExp('```' + lang + '\\n([\\s\\S]*?)\\n```', 'g'))].map((m) => m[1]);
const EXAMPLE = { to: GNOMA_PAY_ADDRESS, name: 'Gnoma Explorer', token: 'bsc:usdt', amounts: ['1', '3', '5'], note: 'Thanks for keeping Anoma data open.' };

describe('the Shielded Coffee integration guide', () => {
  it('is plain markdown with a title and the sections an agent needs', () => {
    expect(GUIDE.startsWith('# Shielded Coffee: integration guide for AI agents and developers\n\n> ')).toBe(true);
    for (const h of ['## 1. What it is', '## 2. The tip link', '#### Tip request links (payload version 3)', '## 5. Embeds', '## 6. Hosted MCP tools', '## 7. Limits', '## 8. Pay with your wallet', '## 9. The sign-in caveat', '## 10. Safety rules', '## 11. Public vs private', '## 12. Integration checklist', '## 13. Local agent server (gnoma-pay-mcp)']) {
      expect(GUIDE, h).toContain(h);
    }
  });

  it('links only to the site, its IPFS copy, AnomaPay, the tip bot and the ENS app (for the anomapay record)', () => {
    const urls = [...GUIDE.matchAll(/https:\/\/[^\s)"'<>`]+/g)].map((m) => m[0].replace(/[.,:;]+$/, ''));
    expect(urls.length).toBeGreaterThan(10);
    const allowed = new Set(['exploreanoma.com', 'gnoma.eth.limo', 'anomapay.app', 't.me', 'app.ens.domains']);
    for (const u of urls) {
      const url = new URL(u);
      expect(allowed.has(url.hostname), u).toBe(true);
      if (url.hostname === 't.me') expect(url.pathname).toBe(`/${TIP_BOT}`);
      // Only as `https://app.ens.domains/<name>.eth`, the page where a creator sets the record.
      if (url.hostname === 'app.ens.domains') expect(url.pathname).toBe('/');
      if (url.hostname === 'exploreanoma.com') {
        const path = url.pathname.replace(/^\/(zh|ko|vi)(?=\/)/, '');
        expect(['/', '/coffee', '/labs/coffee', '/embed/coffee', '/mcp', '/coffee/llms.txt', '/llms.txt', '/api/v2/keys', '/coffee/', '/c/', '/api/v2/coffee/ens/', '/api/v2/coffee/short'], u).toContain(path);
      }
    }
    // The local MCP package is not published: only section 13 names it says so, and points to no
    // way to get it (no npm, npx, repository or install command) until it is (as tests/hosted-mcp.test.ts).
    const at13 = GUIDE.indexOf('## 13. Local agent server (gnoma-pay-mcp)');
    expect(at13).toBeGreaterThan(0);
    expect(GUIDE.slice(0, at13)).not.toContain('pay-mcp');
    const s13 = GUIDE.slice(at13);
    expect(s13).toContain('It is not published yet');
    expect(s13).not.toMatch(/npm |npx |github|git clone|\/dist\//i);
  });

  it("gives a worked example that the site's own decoder reads back exactly", () => {
    const [payload] = blocks('payload');
    expect(payload).toBe(encodeCoffeePage(EXAMPLE));
    expect(decodeCoffeePage(payload)).toEqual(EXAMPLE);
    const [json] = blocks('json');
    expect(JSON.parse(json)).toEqual({ v: 1, t: EXAMPLE.to, n: EXAMPLE.name, k: EXAMPLE.token, a: EXAMPLE.amounts, m: EXAMPLE.note });
    expect(GUIDE).toContain(`${COFFEE_WEB_ORIGIN}/coffee#${payload}`);
    expect(blocks('text')[0]).toBe(GNOMA_PAY_ADDRESS);
    const fp = payFingerprint(GNOMA_PAY_ADDRESS)!;
    expect(GUIDE).toContain(`\`${fp.head}\` ... \`${fp.tail}\``);
    expect(GUIDE).toContain(`${fp.head}…${fp.tail}`);
  });

  it('ships a JavaScript encoder that gives the same payload, round-tripping through the decoder', () => {
    const [code] = blocks('js');
    const coffeePayload = new Function(`${code}\nreturn coffeePayload;`)() as (p: typeof EXAMPLE) => string;
    expect(coffeePayload(EXAMPLE)).toBe(blocks('payload')[0]);
    const unicode = { to: GNOMA_PAY_ADDRESS, name: '小咖啡 · Cà phê', token: 'bsc:usdc', amounts: ['2.5'] };
    expect(decodeCoffeePage(coffeePayload({ ...unicode, note: '' }))).toEqual(unicode);
  });

  it('documents the compact (version 2) payload with an example and an encoder the decoder agrees with', () => {
    const [compact] = blocks('payload-compact');
    expect(compact).toBe(encodeCoffeePageCompact(EXAMPLE));
    expect(decodeCoffeePage(compact)).toEqual(EXAMPLE);
    expect(GUIDE).toContain(`(${compact.length} characters against ${blocks('payload')[0].length})`);
    const [code] = blocks('js-compact');
    const coffeePayloadCompact = new Function(`${code}\nreturn coffeePayloadCompact;`)() as (p: typeof EXAMPLE) => string;
    expect(coffeePayloadCompact(EXAMPLE)).toBe(compact);
    const unicode = { to: GNOMA_PAY_ADDRESS, name: '小咖啡 · Cà phê', token: 'bsc:usdc', amounts: ['2.5'], note: 'ü'.repeat(70) };
    expect(decodeCoffeePage(coffeePayloadCompact(unicode))).toEqual(unicode);
  });

  it('labels the ENS name and short code links honestly: what is stored, what the IPFS copy can open', () => {
    expect(GUIDE).toContain('| short code | `/c/<code>` | yes | no |');
    expect(GUIDE).toContain('| ENS name | `/coffee/<name>.eth` | no (the address comes from the name\'s ENS record) | only while Gnoma\'s API is reachable |');
    expect(GUIDE).toContain('the page always computes from the address it pays');
    expect(GUIDE).toContain('`anomapay`');
    expect(GUIDE).toContain('Three a minute per address');
  });

  const python = spawnSync('python3', ['--version']).status === 0;
  it.skipIf(!python)('ships a Python encoder that gives the same payload', () => {
    const [code] = blocks('python');
    const script = `${code}\nimport sys, json\na = json.loads(sys.stdin.read())\nprint(coffee_payload(a["to"], a["name"], a["token"], a["amounts"], a.get("note")), end="")`;
    const run = (page: object) => spawnSync('python3', ['-I', '-c', script], { input: JSON.stringify(page), encoding: 'utf8' });
    const out = run(EXAMPLE);
    expect(out.stderr).toBe('');
    expect(out.stdout).toBe(blocks('payload')[0]);
    const unicode = { to: GNOMA_PAY_ADDRESS, name: '후원 · Cà phê', token: 'bsc:usdt', amounts: ['1', '10'] };
    expect(decodeCoffeePage(run(unicode).stdout)).toEqual(unicode);
  });

  const REQUEST = { to: GNOMA_PAY_ADDRESS, name: 'Gnoma Explorer', token: 'bsc:usdt', amount: '3', label: 'Helper', reason: 'Thanks for keeping Anoma data open', ref: 'K7Q29MZD', expires: 1798761600 };
  it('documents tip request links (version 3) with an example the decoder reads back exactly', () => {
    const [payload] = blocks('payload-request');
    const req = decodeTipRequest(payload)!;
    expect(req).toEqual({ kind: 'address', page: { to: GNOMA_PAY_ADDRESS, name: REQUEST.name, token: REQUEST.token, amounts: [REQUEST.amount] }, intent: { h: recipientHash(GNOMA_PAY_ADDRESS), label: REQUEST.label, reason: REQUEST.reason, ref: REQUEST.ref, expires: REQUEST.expires } });
    expect(GUIDE).toContain(`Its \`h\` is \`${recipientHash(GNOMA_PAY_ADDRESS)}\``);
    expect(GUIDE).toContain(`at most ${AGENT_LABEL_MAX} characters, may be empty`);
    expect(GUIDE).toContain(`at most ${AGENT_REASON_MAX} characters, may be empty`);
    expect(GUIDE).toContain(`from 300 to ${TIP_REQUEST_TTL_MAX}`);
    expect(GUIDE).toContain('This link says an AI agent made it. Anyone can make such a link.');
    for (const w of ['dot com', 'slash', 'www']) expect(LINK_WORDS).toContain(w);
    // The safety rules an agent must follow with them.
    expect(GUIDE).toContain('8. A tip request link is a request, not an authority.');
    expect(GUIDE).toContain('9. On HTTP 451 stop');
    expect(GUIDE).not.toContain('There is no API to start a wallet payment from outside');
    expect(GUIDE).toContain('verified: false');
  });

  it('ships a JavaScript encoder for tip requests that gives the same payload', async () => {
    const [code] = blocks('js-request');
    const encode = new Function(`${code}\nreturn tipRequestPayload;`)() as (r: typeof REQUEST & { note?: string }) => Promise<string>;
    expect(await encode(REQUEST)).toBe(blocks('payload-request')[0]);
    const unicode = { ...REQUEST, name: '小咖啡 · Cà phê', reason: '谢谢', label: '', ref: 'ZZZZ-0000', note: 'ü'.repeat(70) };
    expect(decodeTipRequest(await encode(unicode))).toMatchObject({ page: { name: unicode.name, note: unicode.note }, intent: { reason: '谢谢', label: '', ref: 'ZZZZ0000' } });
  });

  it.skipIf(spawnSync('python3', ['--version']).status !== 0)('ships a Python encoder for tip requests that gives the same payload', () => {
    const [code] = blocks('python-request');
    const script = `${code}\nimport sys, json\na = json.loads(sys.stdin.read())\nprint(tip_request_payload(a["to"], a["name"], a["token"], a["amount"], a["ref"], a["expires"], label=a["label"], reason=a["reason"]), end="")`;
    const out = spawnSync('python3', ['-I', '-c', script], { input: JSON.stringify(REQUEST), encoding: 'utf8' });
    expect(out.stderr).toBe('');
    expect(out.stdout).toBe(blocks('payload-request')[0]);
  });

  it("names the MCP server's own payment tools, and no tool it does not have", () => {
    const names = TOOLS.map((t) => t.name);
    const pay = names.filter((n) => n.startsWith('anomapay_'));
    expect(pay).toEqual(['anomapay_verify_pay_address', 'anomapay_pay_request', 'anomapay_tip_request', 'anomapay_supported']);
    for (const n of pay) expect(GUIDE).toContain(n);
    for (const n of new Set(GUIDE.match(/\banomapay_[a-z_]+/g))) expect(names, n).toContain(n);
    // The example call's arguments are accepted by the tool and give the fingerprint the guide shows.
    const call = JSON.parse(/-d '(\{.*\})'/.exec(blocks('bash')[0])![1]) as { params: { name: string; arguments: Record<string, unknown> } };
    const tool = TOOLS.find((t) => t.name === call.params.name)!;
    const answer = tool.local!(call.params.arguments) as { recipient: { fingerprint: { short: string } }; note: string };
    expect(GUIDE).toContain(answer.recipient.fingerprint.short);
    expect(answer.note.startsWith('Nothing has been paid.')).toBe(true);
  });

  it('section 13 describes the local agent server as it is: prepare only, its caps, ledger, prune, reply line and privacy', () => {
    const s13 = GUIDE.slice(GUIDE.indexOf('## 13. Local agent server (gnoma-pay-mcp)'));
    expect(s13).toMatch(/Prepare only/);
    expect(s13).toMatch(/cannot sign or send a payment/);
    expect(s13).toContain(`at most ${PAY_MCP_DEFAULTS.maxPerPayment} whole tokens per tip and ${PAY_MCP_DEFAULTS.maxPerDay} in any 24 hours`);
    expect(s13).toContain('`prune --before <date>`');
    expect(parseReply('Done: K7Q2-9MZD abcd1234')).toEqual({ ref: 'K7Q29MZD', requestId: 'abcd1234' });
    expect(s13).toContain('`Done: <reference> <request id>`');
    expect(s13).toMatch(/transcript sends the recipient and amount to the model's provider/);
    // Nothing of a mode that pays by itself.
    expect(GUIDE).not.toMatch(/mode 2|auto-?pay|\bpays? (by )?itself|without (a person|approval)|execute mode/i);
  });

  it("states the code's own numbers", () => {
    expect(GUIDE).toContain(`1 to ${COFFEE_NAME_MAX} characters`);
    expect(GUIDE).toContain(`at most ${COFFEE_NOTE_MAX} characters`);
    expect(GUIDE).toContain(`first and last ${FINGERPRINT_CHARS} characters`);
    for (const t of FALLBACK_TOKENS) expect(GUIDE).toContain(`\`${t.id}\``);
    expect(GUIDE).toContain(`at most ${MAX_TIP} tokens per tip`);
    expect(GUIDE).toContain(`valid ${PERMIT_SECONDS / 60} minutes`);
    expect(pinsFor('bsc:usdt').ok && pinsFor('bsc:usdc').ok).toBe(true);
    expect(pinsFor('ethereum:usdc').ok).toBe(false);
    expect(GUIDE).toContain(`Telegram /tip at most ${TIP_LIMITS.max}`);
    expect(GUIDE).toContain(`clamped to ${MIN_FRAME_HEIGHT} to ${MAX_FRAME_HEIGHT}`);
    expect(GUIDE).toContain(`"type": "${RESIZE_MESSAGE}"`);
    const { card, row, button, link } = COFFEE_LAYOUTS;
    expect(GUIDE).toContain(`card ${card.width} x ${card.height.sm} / ${card.height.md} / ${card.height.lg}; row full width x ${row.height.sm} / ${row.height.md} / ${row.height.lg}; button ${button.width} x ${button.height.sm} / ${button.height.md} / ${button.height.lg}; link ${link.width} x ${link.height.sm} / ${link.height.md} / ${link.height.lg}`);
    // The snippets are the builders' own output.
    expect(GUIDE).toContain(coffeeIframeSnippet(COFFEE_WEB_ORIGIN, 'PAYLOAD').replace('#PAYLOAD', '#<payload>'));
    expect(GUIDE).toContain(resizeHostScript(COFFEE_WEB_ORIGIN, 'gnoma-coffee'));
  });

  it('is pointed to from the builder, in every language', () => {
    expect(read('src/pages/Coffee.tsx')).toContain("const COFFEE_GUIDE_PATH = '/coffee/llms.txt'");
    for (const lang of ['en', 'zh', 'ko', 'vi']) expect(read(`src/i18n/messages/${lang}/coffee.ts`), lang).toMatch(/"cof\.b\.agents": "[^"]*<guide>[^<"]+<\/guide>[^"]*"/);
  });
});
