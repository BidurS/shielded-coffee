import { afterEach, describe, expect, it, vi } from 'vitest';
import { anomapayPayUrl, decodeCoffeePage, decodePayRequest, encodeCoffeePageCompact, encodePayAddress, FALLBACK_TOKENS, payFingerprint } from '../shared/anomapay';
import { decodeTipRequest, recipientHash, TIP_REQUEST_TTL_DEFAULT } from '../shared/agenttip';
import { callTool, TOOLS, type Deps } from '../integrations/hosted-mcp/anomapay-tools';

/**
 * The hosted anomapay_* MCP tools (integrations/hosted-mcp): byte work, and for anomapay_tip_request
 * at most the host's ENS route and short-code read (mocked here). Ported from the Gnoma Explorer's
 * tests/mcp.test.ts. The address is made here from fixed bytes.
 */
const keys = Uint8Array.from({ length: 131 }, (_, i) => (i * 11 + 3) & 0xff);
keys[0] = 0x02; keys[33] = 0x03; keys[66] = 0x02;
const ADDR = encodePayAddress(keys);
type Answer = { isError?: boolean; content: { text: string }[]; structuredContent?: Record<string, any> };
const tool = async (name: string, args: Record<string, unknown> = {}) => (await callTool(name, args)) as Answer;

afterEach(() => vi.restoreAllMocks());

describe('the anomapay_* tools', () => {
  it('check a Pay Address and build a payment link without a database or a call out', async () => {
    const seen = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => { throw new Error('no call may leave'); });
    const fp = payFingerprint(ADDR)!;

    const ok = (await tool('anomapay_verify_pay_address', { address: ` ${ADDR}\n` }));
    expect(ok.isError).toBeUndefined();
    expect(ok.structuredContent).toMatchObject({ valid: true, address: ADDR, bytes: 135, fingerprint: { head: fp.head, tail: fp.tail, chars: 10 } });
    expect(ok.structuredContent!.note).toContain('does not say who owns');
    expect(JSON.parse(ok.content[0].text)).toEqual(ok.structuredContent);
    for (const address of [ADDR.slice(0, -1), ADDR.replace(/.$/, (c) => (c === '2' ? '3' : '2')), `0x${'ab'.repeat(20)}`, 5]) {
      const bad = (await tool('anomapay_verify_pay_address', { address }));
      expect(bad.structuredContent!.valid, String(address)).toBe(false);
      expect(bad.structuredContent!.fingerprint).toBeUndefined();
    }

    const p = (await tool('anomapay_pay_request', { address: ADDR, token: 'bsc:usdt', amount: '5', name: 'Demo' })).structuredContent!;
    expect(p.payUrl).toBe(anomapayPayUrl({ payAddress: ADDR, token: 'bsc:usdt', amount: '5' }));
    expect(decodePayRequest(p.payUrl.split('/pay/')[1])).toEqual({ payAddress: ADDR, token: 'bsc:usdt', amount: '5' });
    expect(decodeCoffeePage(p.tipPage.web.split('#')[1])).toEqual({ to: ADDR, name: 'Demo', token: 'bsc:usdt', amounts: ['5'] });
    expect(p.tipPage.web.startsWith('https://exploreanoma.com/coffee#')).toBe(true);
    expect(p.tipPage.ipfs.startsWith('https://gnoma.eth.limo/#/coffee#')).toBe(true);
    expect(p).toMatchObject({ knownToken: true, recipient: { fingerprint: { head: fp.head, tail: fp.tail } } });
    expect(p.note).toContain('Nothing has been paid');
    // anomapay.app forgets the request at a sign-in: the note says to sign in at the app root first.
    expect(p.note).toContain('sign in at https://anomapay.app/ first');
    expect((await tool('anomapay_pay_request', { address: ADDR, amount: '2.5' })).structuredContent!.token).toBe('bsc:usdt');
    expect((await tool('anomapay_pay_request', { address: ADDR, amount: '1', token: 'base:usdc' })).structuredContent!.knownToken).toBe(false);
    for (const args of [{ address: ADDR.slice(1), amount: '5' }, { address: ADDR, amount: '0' }, { address: ADDR, amount: 5 }, { address: ADDR, amount: '1e3' }, { address: ADDR }, { address: ADDR, amount: '5', token: 'BSC:USDT' }, { address: ADDR, amount: '5', name: 'bi‮di' }, { address: ADDR, amount: '5', name: 'x'.repeat(41) }, { address: ADDR, amount: '5', name: ' ' }]) {
      const bad = (await tool('anomapay_pay_request', args));
      expect(bad.isError, JSON.stringify(args).slice(-60)).toBe(true);
      expect(bad.structuredContent).toBeUndefined();
    }

    const sup = (await tool('anomapay_supported')).structuredContent!;
    expect(sup.tokens).toEqual(FALLBACK_TOKENS);
    expect(sup).toMatchObject({ app: 'https://anomapay.app', defaultToken: 'bsc:usdt', payAddress: { bytes: 135, fingerprintChars: 10 } });

    expect(seen).not.toHaveBeenCalled();
    // Nothing in them names AnomaPay's servers.
    for (const t of TOOLS.filter((x) => x.local)) expect(JSON.stringify(t.local!({ address: ADDR, amount: '1' }))).not.toMatch(/heliax\.app/);
    expect(TOOLS.map((t) => t.name)).toEqual(['anomapay_verify_pay_address', 'anomapay_pay_request', 'anomapay_tip_request', 'anomapay_supported']);
    expect((await tool('no_such_tool')).isError).toBe(true);
  });
});

describe('anomapay_tip_request', () => {
  type TipAnswer = { isError?: boolean; content: { text: string }[]; structuredContent: Record<string, any> };
  const OTHER_PAYLOAD = encodeCoffeePageCompact({ to: ADDR, name: 'Gnoma Explorer', token: 'bsc:usdc', amounts: ['1', '3'] });

  /** Deps with the ENS route and the short-code read mocked; every call they get is recorded. */
  function tipDeps(o: { ens?: 'ok' | 'none' | 'down' | 'limited'; ensAddress?: string } = {}) {
    const ensAsked: string[] = [];
    const shortAsked: string[] = [];
    const deps: Deps = {
      ens: async (name: string) => {
        ensAsked.push(name);
        if (o.ens === 'limited') return 'rate_limited' as const;
        if (o.ens === 'none') return new Response(JSON.stringify({ error: 'no_record', name }), { status: 404 });
        if (o.ens === 'down') return new Response(JSON.stringify({ error: 'temporarily_unavailable' }), { status: 503 });
        const address = o.ensAddress ?? ADDR;
        return new Response(JSON.stringify({ name, address, ...payFingerprint(address) }), { status: 200 });
      },
      short: async (code: string) => {
        shortAsked.push(code);
        return code === 'AbC123' ? { payload: OTHER_PAYLOAD, lang: '' } : null;
      },
    };
    return { deps, ensAsked, shortAsked };
  }
  const call = async (deps: Deps, args: Record<string, unknown>) => (await callTool('anomapay_tip_request', args, deps)) as TipAnswer;
  const payloadOf = (link: string) => link.split('#').pop()!;

  it('turns a Pay Address into a locked, expiring request whose link decodes to it', async () => {
    const { deps, ensAsked, shortAsked } = tipDeps();
    const seen = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => { throw new Error('no call may leave'); });
    const before = Math.floor(Date.now() / 1000);
    const r = await call(deps, { creator: ADDR, amount: '5', reason: 'Thanks for the explorer', agent: 'Helper', name: 'Gnoma' });
    expect(r.isError).toBeUndefined();
    const a = r.structuredContent;
    const fp = payFingerprint(ADDR)!;
    expect(a.recipient).toMatchObject({ address: ADDR, name: 'Gnoma', source: 'address', verified: true, h: recipientHash(ADDR), fingerprint: { head: fp.head, tail: fp.tail } });
    expect(a.recipient.warning).toBeUndefined();
    expect(a).toMatchObject({ token: 'bsc:usdt', amount: '5', walletPay: { possible: true } });
    expect(a.request.link.web.startsWith('https://exploreanoma.com/coffee#')).toBe(true);
    expect(a.request.link.ipfs.startsWith('https://gnoma.eth.limo/#/coffee#')).toBe(true);
    const req = decodeTipRequest(payloadOf(a.request.link.web))!;
    expect(req).toMatchObject({ kind: 'address', page: { to: ADDR, name: 'Gnoma', token: 'bsc:usdt', amounts: ['5'] }, intent: { label: 'Helper', reason: 'Thanks for the explorer', h: recipientHash(ADDR) } });
    expect(req.intent.expires - before).toBeGreaterThanOrEqual(TIP_REQUEST_TTL_DEFAULT - 1);
    expect(req.intent.expires - before).toBeLessThanOrEqual(TIP_REQUEST_TTL_DEFAULT + 5);
    expect(a.request.ref).toBe(`${req.intent.ref.slice(0, 4)}-${req.intent.ref.slice(4)}`);
    expect(new Date(a.request.expiresAt).getTime() / 1000).toBe(req.intent.expires);
    expect(a.payUrl).toBe(anomapayPayUrl({ payAddress: ADDR, token: 'bsc:usdt', amount: '5' }));
    expect(a.note.startsWith('Nothing has been paid.')).toBe(true);
    // Over wallet pay's cap, and a token it does not take: AnomaPay only, said so.
    expect((await call(deps, { creator: ADDR, amount: '26' })).structuredContent.walletPay.possible).toBe(false);
    expect((await call(deps, { creator: ADDR, amount: '5', token: 'ethereum:usdc' })).structuredContent.walletPay.possible).toBe(false);
    // Another language, another expiry.
    const zh = (await call(deps, { creator: ADDR, amount: '1', lang: 'zh', expiresIn: 3600 })).structuredContent;
    expect(zh.request.link.web.startsWith('https://exploreanoma.com/zh/coffee#')).toBe(true);
    expect(decodeTipRequest(payloadOf(zh.request.link.web))!.intent.expires - before).toBeLessThanOrEqual(3605);
    expect(ensAsked).toEqual([]);
    expect(shortAsked).toEqual([]);
    expect(seen).not.toHaveBeenCalled();
  });

  it('takes a tip link (its own name and token) and marks it verified', async () => {
    const { deps } = tipDeps();
    for (const creator of [`https://exploreanoma.com/coffee#${OTHER_PAYLOAD}`, `https://gnoma.eth.limo/#/ko/coffee#${OTHER_PAYLOAD}`, OTHER_PAYLOAD]) {
      const a = (await call(deps, { creator, amount: '3' })).structuredContent;
      expect(a.recipient, creator.slice(0, 30)).toMatchObject({ source: 'link', verified: true, name: 'Gnoma Explorer' });
      expect(a.token).toBe('bsc:usdc');
    }
  });

  it('marks a short code and an ENS name unverified, and makes the ENS kind so the page looks the name up again', async () => {
    const { deps, shortAsked, ensAsked } = tipDeps();
    const s = (await call(deps, { creator: 'https://exploreanoma.com/c/AbC123', amount: '3' })).structuredContent;
    expect(s.recipient).toMatchObject({ source: 'short', verified: false, address: ADDR });
    expect(s.recipient.warning).toContain('anyone can create or change');
    expect(shortAsked).toEqual(['AbC123']);
    const missing = await call(deps, { creator: '/c/Zzz999', amount: '3' });
    expect(missing.isError).toBe(true);
    expect(missing.structuredContent.refused).toBe('short_not_found');

    for (const creator of ['gnoma.eth', 'Gnoma.ETH', 'https://exploreanoma.com/zh/coffee/gnoma.eth']) {
      const e = (await call(deps, { creator, amount: '2', reason: 'Coffee' })).structuredContent;
      expect(e.recipient, creator).toMatchObject({ source: 'ens', verified: false, ens: 'gnoma.eth', address: ADDR, name: 'gnoma.eth' });
      const req = decodeTipRequest(payloadOf(e.request.link.web))!;
      expect(req).toMatchObject({ kind: 'ens', ens: 'gnoma.eth', amount: '2', intent: { h: recipientHash(ADDR), reason: 'Coffee' } });
    }
    expect(ensAsked).toEqual(['gnoma.eth', 'gnoma.eth', 'gnoma.eth']);
    // Without the host's ENS route and short-code read, both are refused.
    expect((await call({}, { creator: 'gnoma.eth', amount: '1' })).structuredContent.refused).toBe('ens_unavailable');
    expect((await call({}, { creator: '/c/AbC123', amount: '1' })).structuredContent.refused).toBe('short_not_found');
  });

  it("passes the ENS limiter's refusal through as rate_limited, and names other ENS outcomes", async () => {
    expect((await call(tipDeps({ ens: 'limited' }).deps, { creator: 'gnoma.eth', amount: '1' })).structuredContent.refused).toBe('rate_limited');
    expect((await call(tipDeps({ ens: 'none' }).deps, { creator: 'gnoma.eth', amount: '1' })).structuredContent.refused).toBe('ens_no_record');
    expect((await call(tipDeps({ ens: 'down' }).deps, { creator: 'gnoma.eth', amount: '1' })).structuredContent.refused).toBe('ens_unavailable');
  });

  it('refuses bad input with a code, and never logs or echoes an argument', async () => {
    const { deps } = tipDeps();
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    const warned = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const secret = 'zq8secretmarker';
    const cases: [Record<string, unknown>, string][] = [
      [{ creator: `${secret}.example`, amount: '1' }, 'bad_creator'],
      [{ creator: ADDR.slice(1), amount: '1' }, 'bad_creator'],
      [{ creator: `https://exploreanoma.com/coffee#${secret}`, amount: '1' }, 'bad_creator'],
      [{ creator: ADDR, amount: '0' }, 'bad_amount'],
      [{ creator: ADDR, amount: secret }, 'bad_amount'],
      [{ creator: ADDR, amount: '1', token: 'BSC:USDT' }, 'bad_token'],
      [{ creator: ADDR, amount: '1', reason: `see ${secret}.com` }, 'bad_intent'],
      [{ creator: ADDR, amount: '1', reason: 'call 5551234567' }, 'bad_intent'],
      [{ creator: ADDR, amount: '1', agent: 'x'.repeat(25) }, 'bad_intent'],
      [{ creator: ADDR, amount: '1', expiresIn: 8 * 86400 }, 'bad_intent'],
      [{ creator: ADDR, amount: '1', expiresIn: 60 }, 'bad_intent'],
      [{ creator: ADDR, amount: '1', lang: 'fr' }, 'bad_intent'],
    ];
    for (const [args, code] of cases) {
      const r = await call(deps, args);
      expect(r.isError, JSON.stringify(args).slice(0, 80)).toBe(true);
      expect(r.structuredContent.refused, JSON.stringify(args).slice(0, 80)).toBe(code);
      expect(JSON.stringify(r)).not.toContain(secret);
    }
    // A failure inside the tool is logged without its arguments.
    const broken: Deps = { ...deps, ens: async () => { throw new Error(`boom ${secret}`); } };
    const r = await call(broken, { creator: 'gnoma.eth', amount: '1', reason: 'Coffee' });
    expect(r.structuredContent.refused).toBe('unavailable');
    for (const spy of [logged, warned]) for (const c of spy.mock.calls) expect(JSON.stringify(c)).not.toMatch(/zq8secretmarker|gnoma\.eth|Coffee/);
    expect(logged).toHaveBeenCalled();
  });
});
