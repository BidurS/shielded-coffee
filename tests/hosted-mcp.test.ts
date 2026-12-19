import { afterEach, describe, expect, it, vi } from 'vitest';
import { anomapayPayUrl, decodeCoffeePage, decodePayRequest, encodePayAddress, FALLBACK_TOKENS, payFingerprint } from '../shared/anomapay';
import { callTool, TOOLS } from '../integrations/hosted-mcp/anomapay-tools';

/**
 * The hosted anomapay_* MCP tools (integrations/hosted-mcp): byte work only, no call out. Ported
 * from the Gnoma Explorer's tests/mcp.test.ts. The address is made here from fixed bytes.
 */
const keys = Uint8Array.from({ length: 131 }, (_, i) => (i * 11 + 3) & 0xff);
keys[0] = 0x02; keys[33] = 0x03; keys[66] = 0x02;
const ADDR = encodePayAddress(keys);
type Answer = { isError?: boolean; content: { text: string }[]; structuredContent?: Record<string, any> };
const tool = (name: string, args: Record<string, unknown> = {}) => callTool(name, args) as Answer;

afterEach(() => vi.restoreAllMocks());

describe('the anomapay_* tools', () => {
  it('check a Pay Address and build a payment link without a database or a call out', () => {
    const seen = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => { throw new Error('no call may leave'); });
    const fp = payFingerprint(ADDR)!;

    const ok = tool('anomapay_verify_pay_address', { address: ` ${ADDR}\n` });
    expect(ok.isError).toBeUndefined();
    expect(ok.structuredContent).toMatchObject({ valid: true, address: ADDR, bytes: 135, fingerprint: { head: fp.head, tail: fp.tail, chars: 10 } });
    expect(ok.structuredContent!.note).toContain('does not say who owns');
    expect(JSON.parse(ok.content[0].text)).toEqual(ok.structuredContent);
    for (const address of [ADDR.slice(0, -1), ADDR.replace(/.$/, (c) => (c === '2' ? '3' : '2')), `0x${'ab'.repeat(20)}`, 5]) {
      const bad = tool('anomapay_verify_pay_address', { address });
      expect(bad.structuredContent!.valid, String(address)).toBe(false);
      expect(bad.structuredContent!.fingerprint).toBeUndefined();
    }

    const p = tool('anomapay_pay_request', { address: ADDR, token: 'bsc:usdt', amount: '5', name: 'Demo' }).structuredContent!;
    expect(p.payUrl).toBe(anomapayPayUrl({ payAddress: ADDR, token: 'bsc:usdt', amount: '5' }));
    expect(decodePayRequest(p.payUrl.split('/pay/')[1])).toEqual({ payAddress: ADDR, token: 'bsc:usdt', amount: '5' });
    expect(decodeCoffeePage(p.tipPage.web.split('#')[1])).toEqual({ to: ADDR, name: 'Demo', token: 'bsc:usdt', amounts: ['5'] });
    expect(p.tipPage.web.startsWith('https://exploreanoma.com/coffee#')).toBe(true);
    expect(p.tipPage.ipfs.startsWith('https://gnoma.eth.limo/#/coffee#')).toBe(true);
    expect(p).toMatchObject({ knownToken: true, recipient: { fingerprint: { head: fp.head, tail: fp.tail } } });
    expect(p.note).toContain('Nothing has been paid');
    // anomapay.app forgets the request at a sign-in: the note says to sign in at the app root first.
    expect(p.note).toContain('sign in at https://anomapay.app/ first');
    expect(tool('anomapay_pay_request', { address: ADDR, amount: '2.5' }).structuredContent!.token).toBe('bsc:usdt');
    expect(tool('anomapay_pay_request', { address: ADDR, amount: '1', token: 'base:usdc' }).structuredContent!.knownToken).toBe(false);
    for (const args of [{ address: ADDR.slice(1), amount: '5' }, { address: ADDR, amount: '0' }, { address: ADDR, amount: 5 }, { address: ADDR, amount: '1e3' }, { address: ADDR }, { address: ADDR, amount: '5', token: 'BSC:USDT' }, { address: ADDR, amount: '5', name: 'bi‮di' }, { address: ADDR, amount: '5', name: 'x'.repeat(41) }, { address: ADDR, amount: '5', name: ' ' }]) {
      const bad = tool('anomapay_pay_request', args);
      expect(bad.isError, JSON.stringify(args).slice(-60)).toBe(true);
      expect(bad.structuredContent).toBeUndefined();
    }

    const sup = tool('anomapay_supported').structuredContent!;
    expect(sup.tokens).toEqual(FALLBACK_TOKENS);
    expect(sup).toMatchObject({ app: 'https://anomapay.app', defaultToken: 'bsc:usdt', payAddress: { bytes: 135, fingerprintChars: 10 } });

    expect(seen).not.toHaveBeenCalled();
    // Nothing in them names AnomaPay's servers.
    for (const t of TOOLS) expect(JSON.stringify(t.local({ address: ADDR, amount: '1' }))).not.toMatch(/heliax\.app/);
    expect(TOOLS.map((t) => t.name)).toEqual(['anomapay_verify_pay_address', 'anomapay_pay_request', 'anomapay_supported']);
    expect(tool('no_such_tool').isError).toBe(true);
  });
});
