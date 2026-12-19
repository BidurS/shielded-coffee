import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { execFileSync, spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { decodeCoffeePage, decodePayRequest, encodePayAddress, FINGERPRINT_CHARS, payFingerprint } from '../shared/anomapay';
import { AGENT_KEY_FILE, loadAgentKey, makeAgentKey, allowed, counts, DAY_MS, dispatch, fromUnits, homeDir, Ledger, LedgerError, makeTools, parseAllow, parseLedger, prunable, pruneBefore, readPolicy, Refused, REUSE_MS, spent, toUnits, WALLET_PAY, walletPayFor, type Entry, type Policy, type Tool } from '../integrations/pay-mcp/src/index';
import { decodeTipRequest, encodePairKey, matchesHash, recipientHash, signedBy, tipRequestProblem } from '../shared/agenttip';
import { encodeCoffeePageCompact } from '../shared/anomapay';
import { MAX_TIP, pinsFor } from '../shared/walletpay';

/**
 * gnoma-pay-mcp (integrations/pay-mcp/): the limits a person sets, the ledger they are counted from, and the
 * server an agent talks to. Nothing here touches a network: the package has no call to make.
 */

const address = (seed: number) => encodePayAddress(Uint8Array.from({ length: 131 }, (_, i) => (i % 33 === 0 && i < 99 ? 2 : (i * 7 + seed * 13) & 0xff)));
const CREATOR = address(1);
const FRIEND = address(2);
const STRANGER = address(3);
const fp = (a: string) => payFingerprint(a)!;
const short = (a: string) => `${fp(a).head}...${fp(a).tail}`;

const dirs: string[] = [];
const tmp = () => {
  const d = mkdtempSync(join(tmpdir(), 'gnoma-pay-'));
  dirs.push(d);
  return d;
};
afterAll(() => dirs.forEach((d) => rmSync(d, { recursive: true, force: true })));

/** A server's worth of tools on a fresh ledger, with a clock the test moves. */
function setup(env: Record<string, string> = {}, home = tmp()) {
  const clock = { now: Date.UTC(2027, 0, 10, 12) };
  const policy = readPolicy({ GNOMA_PAY_HOME: home, GNOMA_PAY_LIVE: '1', GNOMA_PAY_ALLOW: `creator=${CREATOR}, friend=${short(FRIEND)}`, ...env });
  const ledger = new Ledger(policy.home, () => clock.now);
  const tools = makeTools(policy, ledger);
  const run = (name: string, args: Record<string, unknown> = {}) => tools.find((t) => t.name === name)!.run(args) as Record<string, any>;
  const refusal = (name: string, args: Record<string, unknown>): Refused => {
    try {
      run(name, args);
    } catch (e) {
      if (e instanceof Refused) return e;
      throw e;
    }
    throw new Error(`${name} was not refused`);
  };
  return { clock, policy, ledger, tools, run, refusal, home };
}

describe('gnoma-pay-mcp: amounts', () => {
  it('counts in exact units, never in floating point', () => {
    expect(toUnits('0.1')! + toUnits('0.2')!).toBe(toUnits('0.3'));
    expect(toUnits('2.5')).toBe(2_500_000_000_000_000_000n);
    expect(fromUnits(toUnits('2.50')!)).toBe('2.5');
    expect(fromUnits(toUnits('1000000')!)).toBe('1000000');
    expect(fromUnits(1n)).toBe('0.000000000000000001');
    for (const bad of ['0', '0.0', '-1', '1e3', '1,5', ' 1', '01', '1.', '.5', '1000000.1', '1.0000000000000000001', '', 5, null, undefined, '0x10', 'NaN', 'Infinity']) expect(toUnits(bad), String(bad)).toBeNull();
  });
});

describe('gnoma-pay-mcp: the policy a person sets', () => {
  it('defaults to a dry run with small caps, two BNB Chain stablecoins and nobody allowed', () => {
    const p = readPolicy({ GNOMA_PAY_HOME: '/x' });
    expect(p).toMatchObject({ dryRun: true, maxPerPayment: '5', maxPerDay: '20', tokens: ['bsc:usdt', 'bsc:usdc'], allow: [], problems: [], home: '/x' });
  });

  it('goes live only on an exact GNOMA_PAY_LIVE=1', () => {
    expect(readPolicy({ GNOMA_PAY_LIVE: '1' }).dryRun).toBe(false);
    for (const v of ['0', 'true', 'yes', 'on', '1 1', 'live', '']) expect(readPolicy({ GNOMA_PAY_LIVE: v }).dryRun, v).toBe(true);
    expect(readPolicy({ GNOMA_PAY_LIVE: 'true' }).problems).toHaveLength(1);
  });

  it('reports a setting it cannot read instead of guessing, and keeps the default', () => {
    const p = readPolicy({ GNOMA_PAY_MAX_PER_PAYMENT: 'ten', GNOMA_PAY_MAX_PER_DAY: '-5', GNOMA_PAY_TOKENS: 'USDT', GNOMA_PAY_ALLOW: 'nobody' });
    expect(p.problems).toHaveLength(4);
    expect(p.maxPerPayment).toBe('5');
    expect(p.maxPerDay).toBe('20');
    // Nothing a problem names is echoed back whole: an address pasted in the wrong variable stays out of the answer.
    expect(JSON.stringify(readPolicy({ GNOMA_PAY_MAX_PER_DAY: CREATOR }).problems)).not.toContain(CREATOR);
  });

  it('reads the allowlist as whole addresses or fingerprints, and refuses anything else', () => {
    const { allow, problems } = parseAllow(`creator=${CREATOR},\n friend = ${short(FRIEND)} , café=${fp(STRANGER).head}…${fp(STRANGER).tail}`);
    expect(problems).toEqual([]);
    expect(allow).toEqual([
      { label: 'creator', ...fp(CREATOR), address: CREATOR },
      { label: 'friend', ...fp(FRIEND) },
      { label: 'café', ...fp(STRANGER) },
    ]);
    const bad = parseAllow([`=${CREATOR}`, CREATOR, `typo=${CREATOR.slice(0, -1)}x`, 'short=abc...def', `0x=0x${'ab'.repeat(20)}`, `creator=${CREATOR}`, `Creator=${FRIEND}`, `${'l'.repeat(41)}=${CREATOR}`, `bi\u202edi=${CREATOR}`].join(','));
    expect(bad.allow.map((a) => a.label)).toEqual(['creator']);
    expect(bad.problems).toHaveLength(8);
  });

  it('matches a whole-address entry exactly and a fingerprint entry by both ends', () => {
    const p = { allow: parseAllow(`creator=${CREATOR},friend=${short(FRIEND)}`).allow };
    expect(allowed(p, CREATOR)?.label).toBe('creator');
    expect(allowed(p, ` ${FRIEND}\n`)?.label).toBe('friend');
    expect(allowed(p, STRANGER)).toBeNull();
    expect(allowed(p, 'not an address')).toBeNull();
    // One end is not enough.
    expect(allowed({ allow: [{ label: 'x', head: fp(FRIEND).head, tail: fp(STRANGER).tail }] }, FRIEND)).toBeNull();
    expect(allowed({ allow: [{ label: 'x', head: fp(STRANGER).head, tail: fp(FRIEND).tail }] }, FRIEND)).toBeNull();
    // A whole-address entry is not weakened to its fingerprint: same ends, another address, no match.
    expect(allowed({ allow: [{ label: 'x', ...fp(FRIEND), address: CREATOR }] }, FRIEND)).toBeNull();
    expect(fp(CREATOR).head).toHaveLength(FINGERPRINT_CHARS);
  });

  it('keeps the ledger under the user\'s config directory', () => {
    expect(homeDir({ GNOMA_PAY_HOME: '/custom' })).toBe('/custom');
    expect(homeDir({ XDG_CONFIG_HOME: '/xdg' }, 'linux')).toBe(join('/xdg', 'gnoma-pay-mcp'));
    expect(homeDir({ APPDATA: 'C:\\Users\\a\\AppData\\Roaming' }, 'win32')).toBe(join('C:\\Users\\a\\AppData\\Roaming', 'gnoma-pay-mcp'));
    expect(homeDir({}, 'darwin')).toMatch(/\.config[/\\]gnoma-pay-mcp$/);
  });
});

describe('gnoma-pay-mcp: preparing a tip', () => {
  it('returns AnomaPay\'s payment request and the tip page for exactly what was asked, and records it', () => {
    const s = setup();
    const r = s.run('prepare_tip', { to: CREATOR, amount: '2.5', memo: 'thanks for the guide' });
    expect(r).toMatchObject({ status: 'prepared', token: 'bsc:usdt', amount: '2.5', memo: 'thanks for the guide', recipient: { label: 'creator', address: CREATOR, fingerprint: { ...fp(CREATOR) } } });
    expect(r.id).toMatch(/^tip_[0-9a-f]{16}$/);
    expect(r.payUrl.startsWith('https://anomapay.app/personal/pay/')).toBe(true);
    expect(decodePayRequest(r.payUrl.split('/pay/')[1])).toEqual({ payAddress: CREATOR, token: 'bsc:usdt', amount: '2.5' });
    expect(decodeCoffeePage(r.tipPage.web.split('#')[1])).toEqual({ to: CREATOR, name: 'creator', token: 'bsc:usdt', amounts: ['2.5'] });
    expect(r.tipPage.web.startsWith('https://exploreanoma.com/coffee#')).toBe(true);
    expect(r.tipPage.ipfs.startsWith('https://gnoma.eth.limo/#/coffee#')).toBe(true);
    expect(r.next).toContain('Nothing has been paid');
    expect(r.today).toMatchObject({ counted: '2.5', left: '17.5' });
    expect(s.ledger.read()).toEqual([{ id: r.id, status: 'prepared', to: CREATOR, label: 'creator', token: 'bsc:usdt', amount: '2.5', memo: 'thanks for the guide', preparedAt: s.clock.now, ref: expect.stringMatching(/^[0-9A-HJKMNP-TV-Z]{8}$/), expiresAt: s.clock.now + DAY_MS }]);
    if (process.platform !== 'win32') {
      expect(statSync(s.ledger.path).mode & 0o777).toBe(0o600);
      expect(statSync(s.home).mode & 0o077).toBe(0);
    }
    // Nothing but the ledger is left behind: no lock, no temporary file.
    expect(readdirSync(s.home)).toEqual(['ledger.json']);
  });

  it('takes a label for a whole-address entry, and the whole address for a fingerprint entry', () => {
    const s = setup();
    expect(s.run('prepare_tip', { to: 'Creator', amount: '1' }).recipient.address).toBe(CREATOR);
    expect(s.refusal('prepare_tip', { to: 'friend', amount: '1' }).code).toBe('bad_address');
    expect(s.run('prepare_tip', { to: FRIEND, amount: '1', token: 'bsc:usdc' })).toMatchObject({ token: 'bsc:usdc', recipient: { label: 'friend' } });
  });

  it('refuses a recipient who is not on the allowlist, a malformed address and a 0x address', () => {
    const s = setup();
    const r = s.refusal('prepare_tip', { to: STRANGER, amount: '1' });
    expect(r.code).toBe('not_allowed');
    expect(r.message).not.toContain(STRANGER);
    for (const to of [CREATOR.slice(0, -1), `${CREATOR.slice(0, -1)}${CREATOR.endsWith('2') ? '3' : '2'}`, `0x${'ab'.repeat(20)}`, '', 7, null, undefined, CREATOR.replace(/.$/, 'O')]) expect(s.refusal('prepare_tip', { to, amount: '1' }).code, String(to)).toBe('bad_address');
    expect(setup({ GNOMA_PAY_ALLOW: '' }).refusal('prepare_tip', { to: CREATOR, amount: '1' }).code).toBe('not_allowed');
    expect(s.ledger.read()).toEqual([]);
    expect(existsSync(s.ledger.path)).toBe(false);
  });

  it('refuses a token the person did not allow, a bad amount and a bad memo', () => {
    const s = setup();
    expect(s.refusal('prepare_tip', { to: CREATOR, amount: '1', token: 'ethereum:usdc' }).code).toBe('token_not_allowed');
    expect(s.refusal('prepare_tip', { to: CREATOR, amount: '1', token: 'BSC:USDT' }).code).toBe('bad_token');
    for (const amount of ['0', '-1', '1e1', 1, '', ' 1', '1.0000000000000000001']) expect(s.refusal('prepare_tip', { to: CREATOR, amount }).code, String(amount)).toBe('bad_amount');
    for (const memo of ['x'.repeat(141), 'two\nlines', 'bi\u202edi', 7, '   ']) expect(s.refusal('prepare_tip', { to: CREATOR, amount: '1', memo }).code, String(memo)).toBe('bad_memo');
    expect(s.ledger.read()).toEqual([]);
  });

  it('holds the cap per tip at its exact edge', () => {
    const s = setup({ GNOMA_PAY_MAX_PER_PAYMENT: '5' });
    expect(s.refusal('prepare_tip', { to: CREATOR, amount: '5.000000000000000001' }).code).toBe('over_per_payment');
    expect(s.refusal('prepare_tip', { to: CREATOR, amount: '1000000' }).code).toBe('over_per_payment');
    expect(s.run('prepare_tip', { to: CREATOR, amount: '5' }).status).toBe('prepared');
    expect(s.run('prepare_tip', { to: CREATOR, amount: '5.0', memo: 'second' }).status).toBe('prepared');
  });

  it('prepares nothing while a setting cannot be read', () => {
    const s = setup({ GNOMA_PAY_MAX_PER_DAY: 'lots' });
    const r = s.refusal('prepare_tip', { to: CREATOR, amount: '1' });
    expect(r.code).toBe('misconfigured');
    expect(s.run('policy').problems).toHaveLength(1);
    expect(existsSync(s.ledger.path)).toBe(false);
  });

  it('in a dry run checks everything, writes nothing and hands over no link', () => {
    const s = setup({ GNOMA_PAY_LIVE: '0' });
    const r = s.run('prepare_tip', { to: CREATOR, amount: '2' });
    expect(r.dryRun).toBe(true);
    expect(r.wouldPrepare).toMatchObject({ amount: '2', token: 'bsc:usdt', recipient: { label: 'creator' } });
    expect(JSON.stringify(r)).not.toMatch(/anomapay\.app|exploreanoma\.com|payUrl/);
    expect(JSON.stringify(r)).not.toContain(CREATOR);
    expect(existsSync(s.home) ? readdirSync(s.home) : []).toEqual([]);
    // The refusals are the same as live.
    expect(s.refusal('prepare_tip', { to: STRANGER, amount: '2' }).code).toBe('not_allowed');
    expect(s.refusal('prepare_tip', { to: CREATOR, amount: '6' }).code).toBe('over_per_payment');
    expect(s.run('policy').mode).toBe('dry-run');
  });

  it('gives a tip asked twice in a row the entry it already has', () => {
    const s = setup();
    const a = s.run('prepare_tip', { to: CREATOR, amount: '3' });
    s.clock.now += REUSE_MS - 1;
    const b = s.run('prepare_tip', { to: 'creator', amount: '3.0' });
    expect(b).toMatchObject({ id: a.id, reused: true, payUrl: a.payUrl });
    expect(s.ledger.read()).toHaveLength(1);
    expect(b.today.counted).toBe('3');
    // Another memo, token or amount is another tip; so is the same one after the window.
    expect(s.run('prepare_tip', { to: CREATOR, amount: '3', memo: 'again' }).reused).toBeUndefined();
    expect(s.run('prepare_tip', { to: CREATOR, amount: '3', token: 'bsc:usdc' }).reused).toBeUndefined();
    s.clock.now += 1;
    expect(s.run('prepare_tip', { to: CREATOR, amount: '3' }).reused).toBeUndefined();
    expect(s.ledger.read()).toHaveLength(4);
  });
});

describe('gnoma-pay-mcp: the cap per 24 hours', () => {
  const entry = (o: Partial<Entry>): Entry => ({ id: 'tip_0000000000000000', status: 'prepared', to: CREATOR, label: 'creator', token: 'bsc:usdt', amount: '1', preparedAt: 1_000_000, ...o });

  it('counts a tip for exactly 24 hours from when it was prepared, and from when it was confirmed', () => {
    const t = 1_800_000_000_000;
    expect(counts(entry({ preparedAt: t }), t)).toBe(true);
    expect(counts(entry({ preparedAt: t }), t + DAY_MS - 1)).toBe(true);
    expect(counts(entry({ preparedAt: t }), t + DAY_MS)).toBe(false);
    // Paid late: it counts again from the moment the person said so.
    const late = entry({ preparedAt: t, status: 'confirmed', confirmedAt: t + 30 * 3_600_000 });
    expect(counts(late, t + 25 * 3_600_000)).toBe(true);
    expect(counts(late, t + 30 * 3_600_000 + DAY_MS - 1)).toBe(true);
    expect(counts(late, t + 30 * 3_600_000 + DAY_MS)).toBe(false);
    // The clock set back: a tip "from the future" still counts.
    expect(counts(entry({ preparedAt: t }), t - 5 * DAY_MS)).toBe(true);
    // A cancelled tip's link is still out there, so it counts like any other.
    expect(counts(entry({ preparedAt: t, status: 'cancelled', cancelledAt: t + 1 }), t + 2)).toBe(true);
    expect(spent([entry({ preparedAt: t, amount: '0.1' }), entry({ preparedAt: t + 5, amount: '0.2' }), entry({ preparedAt: t - DAY_MS, amount: '9' })], t + 10)).toEqual({ units: toUnits('0.3'), freesAt: t + DAY_MS });
  });

  it('refuses the tip that would pass it, to the last unit, and frees room as the window rolls', () => {
    const s = setup({ GNOMA_PAY_MAX_PER_PAYMENT: '5', GNOMA_PAY_MAX_PER_DAY: '10' });
    const first = s.clock.now;
    s.run('prepare_tip', { to: CREATOR, amount: '5', memo: 'a' });
    s.clock.now += 3_600_000;
    s.run('prepare_tip', { to: CREATOR, amount: '4.999999999999999999', memo: 'b' });
    const over = s.refusal('prepare_tip', { to: CREATOR, amount: '0.000000000000000002', memo: 'c' });
    expect(over.code).toBe('over_daily_cap');
    expect(over.details.today).toMatchObject({ counted: '9.999999999999999999', left: '0.000000000000000001', nextRelease: new Date(first + DAY_MS).toISOString() });
    expect(s.run('prepare_tip', { to: CREATOR, amount: '0.000000000000000001', memo: 'c' }).today.left).toBe('0');
    expect(s.refusal('prepare_tip', { to: FRIEND, amount: '0.000000000000000001' }).code).toBe('over_daily_cap');
    // One millisecond before the first tip turns 24 hours old: still full. At 24 hours: its 5 is back.
    s.clock.now = first + DAY_MS - 1;
    expect(s.refusal('prepare_tip', { to: CREATOR, amount: '1', memo: 'd' }).code).toBe('over_daily_cap');
    s.clock.now = first + DAY_MS;
    expect(s.run('prepare_tip', { to: CREATOR, amount: '5', memo: 'd' }).today).toMatchObject({ counted: '10', left: '0' });
    expect(s.refusal('prepare_tip', { to: CREATOR, amount: '1', memo: 'e' }).code).toBe('over_daily_cap');
  });

  it('adds every token together, and does not give a cancelled tip\'s amount back', () => {
    const s = setup({ GNOMA_PAY_MAX_PER_DAY: '6' });
    const a = s.run('prepare_tip', { to: CREATOR, amount: '3', token: 'bsc:usdt' });
    s.run('prepare_tip', { to: CREATOR, amount: '3', token: 'bsc:usdc' });
    expect(s.refusal('prepare_tip', { to: CREATOR, amount: '1', memo: 'x' }).code).toBe('over_daily_cap');
    expect(s.run('cancel_tip', { id: a.id }).status).toBe('cancelled');
    expect(s.refusal('prepare_tip', { to: CREATOR, amount: '1', memo: 'x' }).code).toBe('over_daily_cap');
    s.clock.now += DAY_MS;
    expect(s.run('prepare_tip', { to: CREATOR, amount: '1', memo: 'x' }).status).toBe('prepared');
  });

  it('keeps counting a tip confirmed late, for 24 hours from the confirmation', () => {
    const s = setup({ GNOMA_PAY_MAX_PER_DAY: '5' });
    const a = s.run('prepare_tip', { to: CREATOR, amount: '5' });
    s.clock.now += 2 * DAY_MS;
    expect(s.run('policy').today).toMatchObject({ counted: '0', left: '5' });
    expect(s.run('confirm_tip', { id: a.id })).toMatchObject({ status: 'confirmed', today: { counted: '5', left: '0' } });
    expect(s.refusal('prepare_tip', { to: CREATOR, amount: '1', memo: 'x' }).code).toBe('over_daily_cap');
  });

  it('lets only as many through as the cap holds when many are asked at once in one process', async () => {
    const s = setup({ GNOMA_PAY_MAX_PER_DAY: '3' });
    const asks = await Promise.allSettled(Array.from({ length: 12 }, (_, i) => Promise.resolve().then(() => s.run('prepare_tip', { to: CREATOR, amount: '1', memo: `ask ${i}` }))));
    expect(asks.filter((a) => a.status === 'fulfilled')).toHaveLength(3);
    expect(asks.filter((a) => a.status === 'rejected').every((a) => (a as PromiseRejectedResult).reason.code === 'over_daily_cap')).toBe(true);
    expect(s.ledger.read()).toHaveLength(3);
  });

  it('lets only as many through as the cap holds when several copies of the server race for it', async () => {
    const home = tmp();
    const env = { ...process.env, GNOMA_PAY_HOME: home, GNOMA_PAY_LIVE: '1', GNOMA_PAY_MAX_PER_DAY: '4', GNOMA_PAY_ALLOW: `creator=${CREATOR}` };
    const contender = () =>
      new Promise<{ got: number; refused: string[] }>((resolve, reject) => {
        const child = spawn(process.execPath, ['--import', 'tsx', join(__dirname, 'helpers', 'pay-mcp-race.ts'), '3'], { env, cwd: join(__dirname, '..'), stdio: ['ignore', 'pipe', 'pipe'] });
        let out = '';
        let err = '';
        child.stdout.on('data', (d) => (out += d));
        child.stderr.on('data', (d) => (err += d));
        child.on('close', (code) => (code === 0 ? resolve(JSON.parse(out)) : reject(new Error(`contender exited ${code}: ${err.slice(0, 500)}`))));
      });
    const results = await Promise.all(Array.from({ length: 5 }, contender));
    expect(results.reduce((n, r) => n + r.got, 0)).toBe(4);
    expect(results.flatMap((r) => r.refused).every((c) => c === 'over_daily_cap')).toBe(true);
    const entries = new Ledger(home).read();
    expect(entries).toHaveLength(4);
    expect(new Set(entries.map((e) => e.id)).size).toBe(4);
    expect(readdirSync(home)).toEqual(['ledger.json']);
  }, 60_000);
});

describe('gnoma-pay-mcp: the ledger', () => {
  it('records what the person says about a tip, and never moves one backwards', () => {
    const s = setup();
    const a = s.run('prepare_tip', { to: CREATOR, amount: '1', memo: 'a' });
    const b = s.run('prepare_tip', { to: CREATOR, amount: '2', memo: 'b' });
    s.clock.now += 60_000;
    const done = s.run('confirm_tip', { id: a.id });
    expect(done).toMatchObject({ status: 'confirmed', confirmedAt: new Date(s.clock.now).toISOString() });
    expect(done.note).toContain('cannot verify');
    expect(done.payUrl).toBeUndefined();
    expect(s.run('confirm_tip', { id: a.id }).already).toBe(true);
    expect(s.refusal('cancel_tip', { id: a.id }).code).toBe('wrong_status');
    expect(s.run('cancel_tip', { id: b.id }).status).toBe('cancelled');
    expect(s.run('cancel_tip', { id: b.id }).already).toBe(true);
    expect(s.refusal('confirm_tip', { id: b.id }).code).toBe('wrong_status');
    for (const id of ['tip_ffffffffffffffff', '', 5, undefined, '__proto__']) expect(s.refusal('confirm_tip', { id }).code).toBe('not_found');
    const list = s.run('list_tips');
    expect(list.tips.map((t: { id: string; status: string }) => [t.id, t.status])).toEqual([[b.id, 'cancelled'], [a.id, 'confirmed']]);
    expect(list.total).toBe(2);
    expect(s.run('list_tips', { status: 'confirmed', limit: 1 }).tips).toHaveLength(1);
    expect(s.run('list_tips', { status: 'prepared' }).tips).toEqual([]);
    // Only a tip still waiting comes with links.
    expect(list.tips.every((t: { payUrl?: string }) => t.payUrl === undefined)).toBe(true);
  });

  it('stops preparing when the ledger cannot be trusted, says where it is, and leaves it untouched', () => {
    const good = setup();
    good.run('prepare_tip', { to: CREATOR, amount: '1' });
    const valid = JSON.parse(readFileSync(good.ledger.path, 'utf8')) as { version: number; entries: Record<string, unknown>[] };
    const one = valid.entries[0];
    const broken: [string, string][] = [
      ['cut short', readFileSync(good.ledger.path, 'utf8').slice(0, 40)],
      ['empty', ''],
      ['not a ledger', '[]'],
      ['null', 'null'],
      ['another version', JSON.stringify({ version: 2, entries: [] })],
      ['entries not a list', JSON.stringify({ version: 1, entries: {} })],
      ['amount edited to nothing', JSON.stringify({ version: 1, entries: [{ ...one, amount: '0' }] })],
      ['amount as a number', JSON.stringify({ version: 1, entries: [{ ...one, amount: 1 }] })],
      ['a time removed', JSON.stringify({ version: 1, entries: [{ ...one, preparedAt: undefined }] })],
      ['a time as text', JSON.stringify({ version: 1, entries: [{ ...one, preparedAt: '2027-01-10' }] })],
      ['an address changed', JSON.stringify({ version: 1, entries: [{ ...one, to: STRANGER.slice(0, -1) }] })],
      ['a status invented', JSON.stringify({ version: 1, entries: [{ ...one, status: 'refunded' }] })],
      ['confirmed without a time', JSON.stringify({ version: 1, entries: [{ ...one, status: 'confirmed' }] })],
      ['prepared with a confirmation time', JSON.stringify({ version: 1, entries: [{ ...one, confirmedAt: 5 }] })],
      ['an unknown field', JSON.stringify({ version: 1, entries: [{ ...one, paid: true }] })],
      ['the same id twice', JSON.stringify({ version: 1, entries: [one, one] })],
      ['an entry that is not one', JSON.stringify({ version: 1, entries: [null] })],
    ];
    for (const [what, body] of broken) {
      const s = setup();
      s.ledger.update(() => ({ entries: [], result: null }));
      writeFileSync(s.ledger.path, body);
      expect(() => parseLedger(body), what).toThrow(LedgerError);
      const r = s.refusal('prepare_tip', { to: CREATOR, amount: '1' });
      expect(r.code, what).toBe('ledger_corrupt');
      expect(r.message, what).toContain(s.ledger.path);
      expect(s.refusal('list_tips', {}).code, what).toBe('ledger_corrupt');
      expect(s.refusal('confirm_tip', { id: one.id }).code, what).toBe('ledger_corrupt');
      // Untouched, and the lock is not left held.
      expect(readFileSync(s.ledger.path, 'utf8'), what).toBe(body);
      expect(readdirSync(s.home), what).toEqual(['ledger.json']);
      // policy still answers, and says the allowance is unknown instead of "all of it".
      expect(s.run('policy').today, what).toMatchObject({ unknown: true });
    }
    // The same in a dry run: "would prepare" is not said over a ledger nobody can read.
    const dry = setup({ GNOMA_PAY_LIVE: '0' });
    dry.ledger.update(() => ({ entries: [], result: null }));
    writeFileSync(dry.ledger.path, '{');
    expect(dry.refusal('prepare_tip', { to: CREATOR, amount: '1' }).code).toBe('ledger_corrupt');
  });

  it('starts empty when there is no ledger yet, and reads its own writing back exactly', () => {
    const s = setup();
    expect(s.ledger.read()).toEqual([]);
    expect(s.run('list_tips')).toMatchObject({ tips: [], total: 0, today: { counted: '0', left: '20' } });
    s.run('prepare_tip', { to: CREATOR, amount: '1' });
    expect(parseLedger(readFileSync(s.ledger.path, 'utf8'))).toEqual(s.ledger.read());
  });

  it('gives up, without writing, when another process holds the lock, and clears a lock left by a dead one', () => {
    const s = setup();
    s.ledger.update(() => ({ entries: [], result: null }));
    const lock = join(s.home, 'ledger.lock');
    writeFileSync(lock, '');
    const r = s.refusal('prepare_tip', { to: CREATOR, amount: '1' });
    expect(r.code).toBe('ledger_busy');
    expect(s.ledger.read()).toEqual([]);
    expect(existsSync(lock)).toBe(true);
    // A lock a minute old was left by a process that died mid-write.
    utimesSync(lock, new Date(Date.now() - 60_000), new Date(Date.now() - 60_000));
    expect(s.run('prepare_tip', { to: CREATOR, amount: '1' }).status).toBe('prepared');
    expect(readdirSync(s.home)).toEqual(['ledger.json']);
  }, 20_000);
});

describe('gnoma-pay-mcp: a link is handed over again only under today\'s limits', () => {
  const allow = `creator=${CREATOR}, friend=${short(FRIEND)}`;
  /** A tip to FRIEND for 5 bsc:usdt prepared under the wide policy, then the server started again with `env`. */
  const restarted = (env: Record<string, string>) => {
    const first = setup({ GNOMA_PAY_ALLOW: allow });
    const tip = first.run('prepare_tip', { to: FRIEND, amount: '5' });
    expect(tip.payUrl).toBeTruthy();
    const again = setup({ GNOMA_PAY_ALLOW: allow, ...env }, first.home);
    return { tip, again, listed: again.run('list_tips').tips[0] as Record<string, any> };
  };

  it('comes back from list_tips while nothing changed', () => {
    const { tip, listed } = restarted({});
    expect(listed).toMatchObject({ id: tip.id, status: 'prepared', payUrl: tip.payUrl, tipPage: tip.tipPage });
    expect(listed.linkWithheld).toBeUndefined();
  });

  it('is withheld once the recipient is off the allowlist, the cap is lower, the token is gone, or the server is in a dry run or misconfigured', () => {
    const cases: [Record<string, string>, string][] = [
      [{ GNOMA_PAY_ALLOW: `creator=${CREATOR}` }, 'recipient_not_allowed'],
      [{ GNOMA_PAY_ALLOW: '' }, 'recipient_not_allowed'],
      [{ GNOMA_PAY_MAX_PER_PAYMENT: '4.999999999999999999' }, 'over_per_payment'],
      [{ GNOMA_PAY_TOKENS: 'bsc:usdc' }, 'token_not_allowed'],
      [{ GNOMA_PAY_LIVE: '0' }, 'dry_run'],
      [{ GNOMA_PAY_LIVE: 'yes' }, 'misconfigured'],
      [{ GNOMA_PAY_MAX_PER_DAY: 'lots' }, 'misconfigured'],
      // The reviewer's case: recipient removed, cap lowered and dry run, all at once.
      [{ GNOMA_PAY_ALLOW: `creator=${CREATOR}`, GNOMA_PAY_MAX_PER_PAYMENT: '1', GNOMA_PAY_LIVE: '0' }, 'dry_run'],
    ];
    for (const [env, why] of cases) {
      const { tip, again, listed } = restarted(env);
      const name = JSON.stringify(env).replace(CREATOR, 'CREATOR');
      expect(listed, name).toMatchObject({ id: tip.id, status: 'prepared', linkWithheld: why });
      expect(listed.linkWithheldWhy, name).toContain('Only the person can change this');
      expect(listed.payUrl, name).toBeUndefined();
      expect(listed.tipPage, name).toBeUndefined();
      // No tool gives the link another way: not the whole answer of any listing, not a second prepare.
      const all = JSON.stringify([again.run('list_tips'), again.run('list_tips', { status: 'prepared', limit: 100 }), again.run('policy')]);
      expect(all, name).not.toContain(tip.payUrl);
      expect(all, name).not.toContain(tip.tipPage.web);
      let asked: unknown;
      try {
        asked = again.run('prepare_tip', { to: FRIEND, amount: '5', token: 'bsc:usdt' });
      } catch (e) {
        asked = e;
      }
      if (!(asked instanceof Refused)) expect(asked, name).toMatchObject({ dryRun: true });
      expect(JSON.stringify(asked), name).not.toContain('payUrl');
      // The record itself is kept, and the person can still close it.
      expect(again.run('cancel_tip', { id: tip.id }).status, name).toBe('cancelled');
    }
  });

  it('is withheld from a tip older than 24 hours, to the millisecond, so old links do not pile up past the cap', () => {
    const s = setup();
    const tip = s.run('prepare_tip', { to: CREATOR, amount: '5' });
    s.clock.now += DAY_MS - 1;
    expect(s.run('list_tips').tips[0].payUrl).toBe(tip.payUrl);
    s.clock.now += 1;
    const old = s.run('list_tips').tips[0];
    expect(old).toMatchObject({ status: 'prepared', linkWithheld: 'expired', countsToday: false });
    expect(old.payUrl).toBeUndefined();
    // Five days at the cap: one listing never hands over more than the last 24 hours' worth.
    const many = setup({ GNOMA_PAY_MAX_PER_DAY: '10' });
    for (let day = 0; day < 5; day++) {
      many.run('prepare_tip', { to: CREATOR, amount: '5', memo: `a${day}` });
      many.run('prepare_tip', { to: CREATOR, amount: '5', memo: `b${day}` });
      many.clock.now += DAY_MS;
    }
    many.clock.now -= DAY_MS - 1;
    const tips = many.run('list_tips', { limit: 100 }).tips as { payUrl?: string; amount: string }[];
    expect(tips).toHaveLength(10);
    expect(tips.filter((t) => t.payUrl).reduce((sum, t) => sum + Number(t.amount), 0)).toBe(10);
  });

  it('does not reuse an entry whose link is withheld: the same ask is checked afresh', () => {
    const first = setup({ GNOMA_PAY_ALLOW: allow });
    first.run('prepare_tip', { to: FRIEND, amount: '5' });
    const again = setup({ GNOMA_PAY_ALLOW: `creator=${CREATOR}` }, first.home);
    expect(again.refusal('prepare_tip', { to: FRIEND, amount: '5' }).code).toBe('not_allowed');
  });

  it('says in a dry run that confirm_tip and cancel_tip still update earlier tips, and they do', () => {
    const first = setup();
    const a = first.run('prepare_tip', { to: CREATOR, amount: '1', memo: 'a' });
    const b = first.run('prepare_tip', { to: CREATOR, amount: '1', memo: 'b' });
    const dry = setup({ GNOMA_PAY_LIVE: '0' }, first.home);
    const means = dry.run('policy').modeMeans as string;
    expect(means).toContain('prepare_tip');
    expect(means).toContain('records nothing');
    expect(means).toContain('confirm_tip and cancel_tip still update');
    expect(means).toContain('no tool hands over a link');
    const done = dry.run('confirm_tip', { id: a.id });
    const gone = dry.run('cancel_tip', { id: b.id });
    expect([done.status, gone.status]).toEqual(['confirmed', 'cancelled']);
    expect(JSON.stringify([done, gone])).not.toContain('payUrl');
    // Closing a tip never frees allowance, so this cannot be used to get around the dry run or the cap.
    expect(dry.run('policy').today.counted).toBe('2');
  });
});

describe('gnoma-pay-mcp: the lock belongs to its taker', () => {
  it('writes nothing and leaves the lock alone when another copy took it over mid-write', () => {
    const s = setup();
    s.run('prepare_tip', { to: CREATOR, amount: '1' });
    const before = readFileSync(s.ledger.path, 'utf8');
    const lock = join(s.home, 'ledger.lock');
    let mine = '';
    let err: unknown;
    try {
      s.ledger.update((entries) => {
        mine = readFileSync(lock, 'utf8');
        // This writer stalled; another copy judged the lock stale, removed it and took its own.
        writeFileSync(lock, 'another-copy');
        return { entries: [...entries, { ...entries[0], id: 'tip_0000000000000001' }], result: null };
      });
    } catch (e) {
      err = e;
    }
    expect(mine).toMatch(/^[0-9a-f]{32}$/);
    expect(err).toBeInstanceOf(LedgerError);
    expect((err as LedgerError).code).toBe('busy');
    expect(readFileSync(s.ledger.path, 'utf8')).toBe(before);
    // The other copy's lock is still there, and no temporary file is left behind.
    expect(readFileSync(lock, 'utf8')).toBe('another-copy');
    expect(readdirSync(s.home).sort()).toEqual(['ledger.json', 'ledger.lock']);
  });

  it('removes its own lock after a write, after a read-only pass and after a refusal', () => {
    const s = setup();
    const lock = join(s.home, 'ledger.lock');
    s.run('prepare_tip', { to: CREATOR, amount: '1' });
    expect(existsSync(lock)).toBe(false);
    s.run('prepare_tip', { to: CREATOR, amount: '1' });
    expect(existsSync(lock)).toBe(false);
    expect(s.refusal('confirm_tip', { id: 'tip_ffffffffffffffff' }).code).toBe('not_found');
    expect(existsSync(lock)).toBe(false);
    // Two tokens are never the same.
    const seen: string[] = [];
    for (let i = 0; i < 3; i++) s.ledger.update(() => (seen.push(readFileSync(lock, 'utf8')), { entries: null, result: null }));
    expect(new Set(seen).size).toBe(3);
  });
});

describe('gnoma-pay-mcp: what the agent is told', () => {
  it('marks only prepare_tip as not idempotent: asked again after the reuse window it is a second tip', () => {
    const s = setup();
    const listed = (dispatch(s.tools, { jsonrpc: '2.0', id: 1, method: 'tools/list' }) as any).result.tools as { name: string; annotations: { idempotentHint: boolean; readOnlyHint: boolean } }[];
    expect(Object.fromEntries(listed.map((t) => [t.name, t.annotations.idempotentHint]))).toEqual({ policy: true, check_recipient: true, prepare_tip: false, list_tips: true, confirm_tip: true, cancel_tip: true });
    expect(listed.filter((t) => t.annotations.readOnlyHint).map((t) => t.name)).toEqual(['policy', 'check_recipient', 'list_tips']);
    const a = s.run('prepare_tip', { to: CREATOR, amount: '5' });
    s.clock.now += REUSE_MS;
    const b = s.run('prepare_tip', { to: CREATOR, amount: '5' });
    expect(b.id).not.toBe(a.id);
    expect(b.today.counted).toBe('10');
  });


  it('shows the limits, what is left and that it cannot pay', () => {
    const s = setup({ GNOMA_PAY_MAX_PER_DAY: '12' });
    s.run('prepare_tip', { to: CREATOR, amount: '2' });
    const p = s.run('policy');
    expect(p).toMatchObject({ mode: 'live', maxPerPayment: '5', maxPerDay: '12', canPay: false, tokens: ['bsc:usdt', 'bsc:usdc'], today: { counted: '2', left: '10' }, ledger: s.ledger.path });
    expect(p.recipients).toEqual([
      { label: 'creator', fingerprint: `${fp(CREATOR).head}…${fp(CREATOR).tail}`, matchedBy: 'the whole address' },
      { label: 'friend', fingerprint: `${fp(FRIEND).head}…${fp(FRIEND).tail}`, matchedBy: `the first and last ${FINGERPRINT_CHARS} characters` },
    ]);
    expect(p.problems).toBeUndefined();
  });

  it('checks an address without saying more than a checksum can', () => {
    const s = setup();
    expect(s.run('check_recipient', { address: CREATOR })).toMatchObject({ valid: true, allowed: true, label: 'creator', fingerprint: fp(CREATOR) });
    expect(s.run('check_recipient', { address: STRANGER })).toMatchObject({ valid: true, allowed: false });
    expect(s.run('check_recipient', { address: `0x${'ab'.repeat(20)}` }).valid).toBe(false);
    expect(s.run('check_recipient', {}).valid).toBe(false);
  });

  it('has no tool that pays, signs a payment, or changes the limits, and reads no wallet key', () => {
    const s = setup();
    expect(s.tools.map((t) => t.name)).toEqual(['policy', 'check_recipient', 'prepare_tip', 'list_tips', 'confirm_tip', 'cancel_tip']);
    const props = s.tools.flatMap((t) => Object.keys(t.inputSchema.properties));
    expect(props.sort()).toEqual(['address', 'amount', 'id', 'id', 'limit', 'memo', 'reason', 'reply', 'status', 'to', 'token']);
    // The source: no network call, no child process, no key or seed read from anywhere.
    // Its own files and every shared file it imports (what its dist/ carries).
    const files = readdirSync(join(__dirname, '..', 'integrations', 'pay-mcp', 'src'));
    const own = files.map((f) => readFileSync(join(__dirname, '..', 'integrations', 'pay-mcp', 'src', f), 'utf8')).join('\n');
    // The one key it holds is its own P-256 pairing key (agentkey.ts): made there, read only from
    // agent-key.json, used only to sign tip request links. No other file touches a key.
    const keyFile = readFileSync(join(__dirname, '..', 'integrations', 'pay-mcp', 'src', 'agentkey.ts'), 'utf8');
    expect(keyFile).not.toMatch(/secp256k1|signTypedData|signMessage|Permit2|MNEMONIC|SEED|PRIVATE_KEY|process\.env/);
    expect([...keyFile.matchAll(/\bsign\(/g)]).toHaveLength(1);
    const notKey = files.filter((f) => f !== 'agentkey.ts').map((f) => readFileSync(join(__dirname, '..', 'integrations', 'pay-mcp', 'src', f), 'utf8')).join('\n');
    expect(notKey).not.toMatch(/privateKey|createPrivateKey|generateKeyPair|node:crypto'.*\bsign\b/);
    const shared = [...new Set([...own.matchAll(/from '\.\.\/\.\.\/\.\.\/shared\/([a-z0-9-]+)'/g)].map((m) => m[1]))];
    expect(shared.sort()).toEqual(['agenttip', 'anomapay', 'text']);
    const src = [own, ...['agenttip', 'anomapay', 'text', 'sha256', 'fingerprint'].map((f) => readFileSync(join(__dirname, '..', 'shared', `${f}.ts`), 'utf8'))].join('\n');
    expect(src).not.toMatch(/\bfetch\s*\(|node:https?|node:net|node:tls|node:dgram|node:child_process|XMLHttpRequest|WebSocket/);
    expect(src.replace(keyFile, '')).not.toMatch(/PRIVATE_KEY|MNEMONIC|SEED|privateKey|signTypedData|signMessage/);
    expect([...new Set([...src.matchAll(/env\.([A-Z_]+)|env\[['"]([A-Z_]+)['"]\]|cap\('([A-Z_]+)'/g)].map((m) => m[1] ?? m[2] ?? m[3]))].filter((n) => !n.startsWith('GNOMA_PAY_')).sort()).toEqual(['APPDATA', 'XDG_CONFIG_HOME']);
    const pkg = JSON.parse(readFileSync(join(__dirname, '..', 'integrations', 'pay-mcp', 'package.json'), 'utf8'));
    expect(pkg.dependencies).toBeUndefined();
  });
});

describe('gnoma-pay-mcp: the protocol', () => {
  let s: ReturnType<typeof setup>;
  let tools: Tool[];
  beforeEach(() => {
    s = setup();
    tools = s.tools;
  });
  const rpc = (method: string, params?: unknown, id: number | string = 1) => ({ jsonrpc: '2.0', id, method, params });

  it('answers initialize, ping and the lists, and nothing to a notification', () => {
    const init = dispatch(tools, rpc('initialize', { protocolVersion: '2025-03-26' })) as any;
    expect(init.result).toMatchObject({ protocolVersion: '2025-03-26', serverInfo: { name: 'gnoma-pay-mcp' }, capabilities: { tools: {} } });
    expect(init.result.instructions).toContain('never pays');
    expect((dispatch(tools, rpc('initialize', { protocolVersion: '2099-01-01' })) as any).result.protocolVersion).toBe('2025-06-18');
    expect(dispatch(tools, { jsonrpc: '2.0', method: 'notifications/initialized' })).toBeNull();
    expect(dispatch(tools, { jsonrpc: '2.0', id: 4, result: {} })).toBeNull();
    expect((dispatch(tools, rpc('ping')) as any).result).toEqual({});
    const list = (dispatch(tools, rpc('tools/list')) as any).result.tools as { name: string; inputSchema: { additionalProperties: boolean }; annotations: { readOnlyHint: boolean; destructiveHint: boolean } }[];
    expect(list.map((t) => [t.name, t.annotations.readOnlyHint])).toEqual([['policy', true], ['check_recipient', true], ['prepare_tip', false], ['list_tips', true], ['confirm_tip', false], ['cancel_tip', false]]);
    expect(list.every((t) => t.inputSchema.additionalProperties === false && t.annotations.destructiveHint === false)).toBe(true);
    expect((dispatch(tools, rpc('resources/list')) as any).result).toEqual({ resources: [] });
    expect((dispatch(tools, rpc('nope')) as any).error.code).toBe(-32601);
    expect((dispatch(tools, [rpc('ping')]) as any).error.code).toBe(-32600);
    expect((dispatch(tools, { id: 1, method: 'ping' }) as any).error.code).toBe(-32600);
  });

  it('hands a refusal back as a tool error with its reason, and an unknown tool or argument as an error', () => {
    const ok = (dispatch(tools, rpc('tools/call', { name: 'prepare_tip', arguments: { to: CREATOR, amount: '1' } })) as any).result;
    expect(ok.isError).toBeUndefined();
    expect(JSON.parse(ok.content[0].text)).toEqual(ok.structuredContent);
    const no = (dispatch(tools, rpc('tools/call', { name: 'prepare_tip', arguments: { to: STRANGER, amount: '1' } })) as any).result;
    expect(no.isError).toBe(true);
    expect(no.structuredContent.refused).toBe('not_allowed');
    const extra = (dispatch(tools, rpc('tools/call', { name: 'prepare_tip', arguments: { to: CREATOR, amount: '1', maxPerDay: '999', execute: true } })) as any).result;
    expect(extra.isError).toBe(true);
    expect(extra.content[0].text).toContain('maxPerDay');
    expect((dispatch(tools, rpc('tools/call', { name: 'send_funds' })) as any).error.code).toBe(-32602);
    expect(s.ledger.read()).toHaveLength(1);
  });

  it('speaks over stdio as a real process: one JSON line in, one out, and nothing else on stdout', async () => {
    const home = tmp();
    const child = spawn(process.execPath, ['--import', 'tsx', join(__dirname, '..', 'integrations', 'pay-mcp', 'src', 'cli.ts')], {
      cwd: join(__dirname, '..'),
      env: { ...process.env, GNOMA_PAY_HOME: home, GNOMA_PAY_LIVE: '1', GNOMA_PAY_MAX_PER_DAY: '3', GNOMA_PAY_ALLOW: `creator=${CREATOR}` },
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    let out = '';
    let err = '';
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (err += d));
    const closed = new Promise<number | null>((resolve) => child.on('close', resolve));
    const send = (m: unknown) => child.stdin.write(`${typeof m === 'string' ? m : JSON.stringify(m)}\n`);
    send(rpc('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'test', version: '1' } }, 1));
    send({ jsonrpc: '2.0', method: 'notifications/initialized' });
    send(rpc('tools/list', undefined, 2));
    send(rpc('tools/call', { name: 'policy', arguments: {} }, 3));
    send(rpc('tools/call', { name: 'prepare_tip', arguments: { to: 'creator', amount: '2' } }, 4));
    send(rpc('tools/call', { name: 'prepare_tip', arguments: { to: 'creator', amount: '2', memo: 'second' } }, 5));
    send('this is not json');
    send('');
    send(rpc('tools/call', { name: 'list_tips', arguments: {} }, 'last'));
    child.stdin.end();
    expect(await closed, err.slice(0, 500)).toBe(0);
    const lines = out.split('\n').filter(Boolean).map((l) => JSON.parse(l));
    expect(lines.map((l) => l.id)).toEqual([1, 2, 3, 4, 5, null, 'last']);
    expect(lines.every((l) => l.jsonrpc === '2.0')).toBe(true);
    expect(lines[0].result.serverInfo.name).toBe('gnoma-pay-mcp');
    expect(lines[1].result.tools).toHaveLength(6);
    expect(lines[2].result.structuredContent).toMatchObject({ mode: 'live', maxPerDay: '3', canPay: false });
    expect(decodePayRequest(lines[3].result.structuredContent.payUrl.split('/pay/')[1])).toEqual({ payAddress: CREATOR, token: 'bsc:usdt', amount: '2' });
    expect(lines[4].result).toMatchObject({ isError: true, structuredContent: { refused: 'over_daily_cap' } });
    expect(lines[5].error.code).toBe(-32700);
    expect(lines[6].result.structuredContent.total).toBe(1);
    expect(err).toBe('');
    expect(new Ledger(home).read()).toHaveLength(1);
  }, 60_000);

  it('prints the limits for a person with --check, and fails when a setting is wrong', async () => {
    const check = (env: Record<string, string>) =>
      new Promise<{ code: number | null; out: string }>((resolve) => {
        const child = spawn(process.execPath, ['--import', 'tsx', join(__dirname, '..', 'integrations', 'pay-mcp', 'src', 'cli.ts'), '--check'], { cwd: join(__dirname, '..'), env: { ...process.env, GNOMA_PAY_HOME: tmp(), ...env }, stdio: ['ignore', 'pipe', 'pipe'] });
        let out = '';
        child.stdout.on('data', (d) => (out += d));
        child.on('close', (code) => resolve({ code, out }));
      });
    const [good, bad] = await Promise.all([check({ GNOMA_PAY_ALLOW: `creator=${CREATOR}` }), check({ GNOMA_PAY_MAX_PER_DAY: 'much' })]);
    expect(good.code).toBe(0);
    expect(JSON.parse(good.out)).toMatchObject({ mode: 'dry-run', recipients: [{ label: 'creator' }] });
    expect(bad.code).toBe(1);
    expect(JSON.parse(bad.out).problems).toHaveLength(1);
  }, 60_000);
});

describe('gnoma-pay-mcp: the package', () => {
  const dir = join(__dirname, '..', 'integrations', 'pay-mcp');
  const pkg = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'));

  it('is laid out for npm: entry points inside dist, a command, a licence, no dependencies', () => {
    expect(pkg.name).toBe('gnoma-pay-mcp');
    expect(pkg.version).toMatch(/^\d+\.\d+\.\d+$/);
    expect(pkg.private).toBeUndefined();
    expect(pkg.bin['gnoma-pay-mcp']).toBe('dist/integrations/pay-mcp/src/cli.js');
    expect(pkg.exports['.'].import).toBe(`./${pkg.main}`);
    expect(pkg.files).toEqual(expect.arrayContaining(['dist', 'README.md', 'LICENSE']));
    expect(pkg.license).toBe('MIT');
    expect(readFileSync(join(dir, 'LICENSE'), 'utf8')).toBe(readFileSync(join(dir, '..', '..', 'LICENSE'), 'utf8'));
    expect(pkg.scripts.build).toContain('scripts/fix-imports.mjs');
    expect(existsSync(join(dir, 'README.md'))).toBe(true);
    // The server's own version is the package's.
    expect(readFileSync(join(dir, 'src', 'server.ts'), 'utf8')).toContain(`version: '${pkg.version}'`);
  });

  it('stays out of the site: nothing in src/ or shared/ imports it', () => {
    const files = (d: string): string[] => readdirSync(d).flatMap((n) => (n === 'node_modules' || n === 'dist' ? [] : statSync(join(d, n)).isDirectory() ? files(join(d, n)) : /\.(?:ts|tsx|mjs)$/.test(n) ? [join(d, n)] : []));
    const importers = [...files(join(dir, '..', '..', 'src')), ...files(join(dir, '..', '..', 'shared'))].filter((f) => /from\s+['"][^'"]*pay-mcp/.test(readFileSync(f, 'utf8')));
    expect(importers).toEqual([]);
  });

  // After `npm --prefix integrations/pay-mcp run build` (CI runs this file again after that step).
  it.skipIf(!existsSync(join(dir, 'dist')))('builds to a command Node can start as it is', async () => {
    const cli = join(dir, pkg.bin['gnoma-pay-mcp']);
    expect(readFileSync(cli, 'utf8').startsWith('#!/usr/bin/env node')).toBe(true);
    const child = spawn(process.execPath, [cli], { env: { ...process.env, GNOMA_PAY_HOME: tmp() }, stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '';
    let err = '';
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (err += d));
    const closed = new Promise<number | null>((resolve) => child.on('close', resolve));
    child.stdin.end(`${JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' })}\n`);
    expect(await closed, err.slice(0, 500)).toBe(0);
    expect(JSON.parse(out).result.tools).toHaveLength(6);
  }, 30_000);
});

// The policy type is part of the package's surface: a field added to it must be decided on here too.
const _policyShape: (keyof Policy)[] = ['maxPerPayment', 'maxPerDay', 'tokens', 'allow', 'dryRun', 'home', 'problems'];
void _policyShape;

describe('gnoma-pay-mcp: tip request links (0.2.0)', () => {
  const payloadOf = (link: string) => link.split('#').pop()!;

  it('hands over a tip request link that decodes to exactly the ledger entry', () => {
    const s = setup();
    const r = s.run('prepare_tip', { to: CREATOR, amount: '3', memo: 'ledger only', reason: 'Thanks for the guide' });
    const [entry] = s.ledger.read();
    expect(r.request).toMatchObject({ ref: `${entry.ref!.slice(0, 4)}-${entry.ref!.slice(4)}`, expiresAt: new Date(s.clock.now + DAY_MS).toISOString() });
    expect(r.request.link.web.startsWith('https://exploreanoma.com/coffee#')).toBe(true);
    expect(r.request.link.ipfs.startsWith('https://gnoma.eth.limo/#/coffee#')).toBe(true);
    const req = decodeTipRequest(payloadOf(r.request.link.web))!;
    expect(req).toEqual({ kind: 'address', page: { to: CREATOR, name: 'creator', token: 'bsc:usdt', amounts: ['3'] }, intent: { h: recipientHash(CREATOR), label: '', reason: 'Thanks for the guide', ref: entry.ref, expires: Math.floor((s.clock.now + DAY_MS) / 1000) } });
    // The memo stays in the ledger; it is not in the link.
    expect(Buffer.from(payloadOf(r.request.link.web), 'base64url').toString('utf8')).not.toContain('ledger only');
    expect(tipRequestProblem(req, CREATOR, s.clock.now / 1000)).toBeNull();
    expect(r).toMatchObject({ recipient: { label: 'creator', source: 'address' }, walletPay: { possible: true }, reason: 'Thanks for the guide' });
    // list_tips hands the same link back while the limits allow it.
    expect(s.run('list_tips').tips[0].request).toEqual(r.request);
    // The same ask again is the same entry, the same reference.
    expect(s.run('prepare_tip', { to: CREATOR, amount: '3', memo: 'ledger only', reason: 'Thanks for the guide' }).request.ref).toBe(r.request.ref);
  });

  it('takes a tip link, but its label is always the allowlist\'s, never the link\'s name', () => {
    const s = setup();
    const link = `https://exploreanoma.com/coffee#${encodeCoffeePageCompact({ to: CREATOR, name: 'Gnoma Support', token: 'bsc:usdt', amounts: ['1', '3'] })}`;
    const r = s.run('prepare_tip', { to: link, amount: '1' });
    expect(r.recipient).toMatchObject({ label: 'creator', source: 'link', address: CREATOR });
    expect(decodeTipRequest(payloadOf(r.request.link.web))!).toMatchObject({ page: { name: 'creator' } });
    expect(JSON.stringify(r)).not.toContain('Gnoma Support');
    expect(s.run('check_recipient', { address: link })).toMatchObject({ valid: true, allowed: true, label: 'creator', source: 'link' });
    // A link to someone not on the allowlist is refused like the bare address.
    const stranger = `https://exploreanoma.com/coffee#${encodeCoffeePageCompact({ to: STRANGER, name: 'creator', token: 'bsc:usdt', amounts: ['1'] })}`;
    expect(s.refusal('prepare_tip', { to: stranger, amount: '1' }).code).toBe('not_allowed');
    expect(s.refusal('prepare_tip', { to: `${link.slice(0, -10)}`, amount: '1' }).code).toBe('bad_link');
  });

  it('takes an ENS name only when pinned to a whole address, with no network, and makes the ENS kind', () => {
    const s = setup({ GNOMA_PAY_ALLOW: `alice=alice.eth@${CREATOR}` });
    const seen = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => { throw new Error('no call may leave'); });
    const r = s.run('prepare_tip', { to: 'Alice.eth', amount: '2' });
    expect(r.recipient).toMatchObject({ label: 'alice', source: 'ens', address: CREATOR });
    const req = decodeTipRequest(payloadOf(r.request.link.web))!;
    expect(req).toMatchObject({ kind: 'ens', ens: 'alice.eth', amount: '2' });
    expect(matchesHash(CREATOR, req.intent.h)).toBe(true);
    // If the name later points elsewhere, the page refuses.
    expect(tipRequestProblem(req, FRIEND, s.clock.now / 1000)).toBe('hash_mismatch');
    expect(s.run('prepare_tip', { to: 'https://exploreanoma.com/coffee/alice.eth', amount: '1' }).recipient.source).toBe('ens');
    // By its label the same entry gives the address kind (no ENS lookup needed).
    expect(decodeTipRequest(payloadOf(s.run('prepare_tip', { to: 'alice', amount: '1.5' }).request.link.web))!.kind).toBe('address');
    expect(s.refusal('prepare_tip', { to: 'bob.eth', amount: '1' }).code).toBe('not_allowed');
    expect(seen).not.toHaveBeenCalled();
    seen.mockRestore();
    // A fingerprint-only or bare name pin is a settings problem: nothing is prepared.
    for (const allow of [`a=alice.eth@${short(CREATOR)}`, 'a=alice.eth', `a=Alice@${CREATOR}`, `a=alice.eth@${CREATOR},b=alice.eth@${FRIEND}`]) expect(parseAllow(allow).problems, allow).toHaveLength(1);
    expect(parseAllow(`a=alice.eth@${CREATOR}`)).toEqual({ allow: [{ label: 'a', ...fp(CREATOR), address: CREATOR, ens: 'alice.eth' }], problems: [] });
  });

  it('refuses a short code and asks for the full tip link instead', () => {
    const s = setup();
    for (const to of ['/c/AbC123', 'https://exploreanoma.com/c/AbC123', 'c/AbC1234']) {
      const r = s.refusal('prepare_tip', { to, amount: '1' });
      expect(r.code, to).toBe('short_code');
      expect(r.message).toContain('full tip link');
    }
    expect(s.run('check_recipient', { address: '/c/AbC123' }).valid).toBe(false);
  });

  it('refuses a reason that could carry a link, and does not record it', () => {
    const s = setup();
    for (const reason of ['see example.com', 'call 5551234567', 'x'.repeat(81), 'bi‮di', 5]) expect(s.refusal('prepare_tip', { to: CREATOR, amount: '1', reason }).code).toBe('bad_reason');
    expect(s.ledger.read()).toEqual([]);
  });

  it('confirms with the page\'s reply line, checking its format and its reference only', () => {
    const s = setup();
    const r = s.run('prepare_tip', { to: CREATOR, amount: '1' });
    expect(s.refusal('confirm_tip', { id: r.id, reply: 'paid' }).code).toBe('bad_reply');
    expect(s.refusal('confirm_tip', { id: r.id, reply: 'Done: ZZZZ-ZZZZ req_1234' }).message).toContain(r.request.ref);
    expect(s.ledger.read()[0].status).toBe('prepared');
    const c = s.run('confirm_tip', { id: r.id, reply: `Done: ${r.request.ref.toLowerCase()} req_01H8XYZ` });
    expect(c).toMatchObject({ status: 'confirmed', requestId: 'req_01H8XYZ', ref: r.request.ref });
    expect(s.ledger.read()[0].requestId).toBe('req_01H8XYZ');
    // Without a reply it still works, as before.
    const r2 = s.run('prepare_tip', { to: CREATOR, amount: '2' });
    expect(s.run('confirm_tip', { id: r2.id }).status).toBe('confirmed');
  });

  it('keeps a 0.1.0 entry readable, with its old links and no request', () => {
    const s = setup();
    const old: Entry = { id: 'tip_0123456789abcdef', status: 'prepared', to: CREATOR, label: 'creator', token: 'bsc:usdt', amount: '1', preparedAt: s.clock.now - 1000 };
    writeFileSync(s.ledger.path, JSON.stringify({ version: 1, entries: [old] }));
    const t = s.run('list_tips').tips[0];
    expect(t.payUrl).toBeDefined();
    expect(t.request).toBeUndefined();
    expect(s.refusal('confirm_tip', { id: old.id, reply: 'Done: K7Q2-9MZD' }).code).toBe('bad_reply');
    // A new field that is malformed makes the file untrustworthy, as any other.
    writeFileSync(s.ledger.path, JSON.stringify({ version: 1, entries: [{ ...old, ref: 'nope', expiresAt: 5 }] }));
    expect(() => s.ledger.read()).toThrow(LedgerError);
    writeFileSync(s.ledger.path, JSON.stringify({ version: 1, entries: [{ ...old, ref: 'K7Q29MZD' }] }));
    expect(() => s.ledger.read()).toThrow(LedgerError);
  });

  it('prunes old final entries and never one that still counts against the cap', () => {
    const s = setup();
    const a = s.run('prepare_tip', { to: CREATOR, amount: '1' });
    s.run('confirm_tip', { id: a.id });
    const b = s.run('prepare_tip', { to: CREATOR, amount: '2' });
    s.run('cancel_tip', { id: b.id });
    s.run('prepare_tip', { to: CREATOR, amount: '3' });
    const left = s.run('policy').today.left;
    // Still inside the 24 hours: nothing goes, whatever the date.
    expect(s.ledger.prune(s.clock.now + 10 * DAY_MS)).toEqual({ removed: 0, kept: 3 });
    expect(s.run('policy').today.left).toBe(left);
    s.clock.now += DAY_MS + 1;
    expect(s.ledger.prune(s.clock.now - 2 * DAY_MS)).toEqual({ removed: 0, kept: 3 });
    expect(s.ledger.prune(s.clock.now)).toEqual({ removed: 2, kept: 1 });
    expect(s.ledger.read().map((e) => e.status)).toEqual(['prepared']);
    expect(prunable({ ...s.ledger.read()[0] }, Infinity, s.clock.now)).toBe(false);
    expect(pruneBefore(['prune', '--before', '2027-01-01'])).toBe(Date.UTC(2027, 0, 1));
    for (const bad of [[], ['--before'], ['--before', 'yesterday'], ['--before', '2027-13-01'], ['--before', '1/1/2027']]) expect(pruneBefore(bad), bad.join(' ')).toBeNull();
  });

  it('says whether wallet pay can take the tip, from a copy held to the wallet code', () => {
    expect(WALLET_PAY.maxTip).toBe(MAX_TIP);
    for (const t of ['bsc:usdt', 'bsc:usdc', 'ethereum:usdc', 'bsc:busd']) expect(WALLET_PAY.tokens.includes(t), t).toBe(pinsFor(t).ok);
    expect(walletPayFor('bsc:usdt', '25')).toEqual({ possible: true });
    expect(walletPayFor('bsc:usdt', '25.000001').possible).toBe(false);
    expect(walletPayFor('ethereum:usdc', '1').possible).toBe(false);
  });

  it('needs Node 22 or newer', () => {
    const pkg = JSON.parse(readFileSync(join(__dirname, '..', 'integrations', 'pay-mcp', 'package.json'), 'utf8'));
    expect(pkg.engines.node).toBe('>=22');
  });
});

describe('gnoma-pay-mcp: the pairing key', () => {
  it('is made once in GNOMA_PAY_HOME (0600), read back, and signs the links prepare_tip and list_tips hand over', async () => {
    const home = tmp();
    expect(loadAgentKey(home)).toBeNull();
    const key = makeAgentKey(home);
    expect(() => makeAgentKey(home)).toThrow();
    const path = join(home, AGENT_KEY_FILE);
    if (process.platform !== 'win32') expect(statSync(path).mode & 0o777).toBe(0o600);
    const again = loadAgentKey(home);
    expect(again).not.toBeNull();
    expect(again === 'unreadable' ? null : Buffer.from(again!.publicKey).toString('hex')).toBe(Buffer.from(key.publicKey).toString('hex'));
    expect(key.links.web).toBe(`https://exploreanoma.com/coffee/pair#${encodePairKey(key.publicKey)}`);
    expect(key.fingerprint.head).toMatch(/^[0-9a-f]{8}$/);
    // The file never holds the public key's text alone: it is a JWK with the private part, and nothing prints it.
    expect(readFileSync(path, 'utf8')).toMatch(/"d":/);

    const s = setup({}, home);
    const tools = makeTools(s.policy, s.ledger, key.sign);
    const run = (name: string, args: Record<string, unknown>) => tools.find((t) => t.name === name)!.run(args) as Record<string, any>;
    const prepared = run('prepare_tip', { to: 'creator', amount: '2' });
    expect(prepared.request.signed).toBe(true);
    const payload = prepared.request.link.web.split('#')[1];
    const req = decodeTipRequest(payload)!;
    expect(await signedBy(req, key.publicKey)).toBe(true);
    const listed = run('list_tips', {});
    expect(listed.tips[0].request.signed).toBe(true);
    expect(await signedBy(decodeTipRequest(listed.tips[0].request.link.web.split('#')[1])!, key.publicKey)).toBe(true);
    // Without the key: unsigned, as before.
    const plain = s.run('prepare_tip', { to: 'creator', amount: '1' });
    expect(plain.request.signed).toBe(false);
    expect(decodeTipRequest(plain.request.link.web.split('#')[1])!.signature).toBeUndefined();
  });

  it('is not trusted when the file is not one it wrote, and is replaced only on request', () => {
    const home = tmp();
    mkdirSync(home, { recursive: true });
    writeFileSync(join(home, AGENT_KEY_FILE), '{"version":1,"jwk":{"kty":"oct","k":"AAAA"}}');
    expect(loadAgentKey(home)).toBe('unreadable');
    writeFileSync(join(home, AGENT_KEY_FILE), 'not json');
    expect(loadAgentKey(home)).toBe('unreadable');
    const fresh = makeAgentKey(home, true);
    const read = loadAgentKey(home);
    expect(read !== null && read !== 'unreadable' && Buffer.from(read.publicKey).equals(Buffer.from(fresh.publicKey))).toBe(true);
  });

  it('pair prints the link and fingerprint, never the key, and is not an MCP tool', () => {
    const home = tmp();
    const out = execFileSync(process.execPath, ['--import', 'tsx', join(__dirname, '..', 'integrations', 'pay-mcp', 'src', 'cli.ts'), 'pair'], { env: { ...process.env, GNOMA_PAY_HOME: home }, cwd: join(__dirname, '..'), encoding: 'utf8' });
    const key = loadAgentKey(home);
    expect(key && key !== 'unreadable').toBeTruthy();
    const k = key as Exclude<typeof key, null | 'unreadable'>;
    expect(out).toContain(k.links.web);
    expect(out).toContain(`${k.fingerprint.head} … ${k.fingerprint.tail}`);
    const d = JSON.parse(readFileSync(join(home, AGENT_KEY_FILE), 'utf8')).jwk.d as string;
    expect(out).not.toContain(d);
    // Again: the same key.
    const second = execFileSync(process.execPath, ['--import', 'tsx', join(__dirname, '..', 'integrations', 'pay-mcp', 'src', 'cli.ts'), 'pair'], { env: { ...process.env, GNOMA_PAY_HOME: home }, cwd: join(__dirname, '..'), encoding: 'utf8' });
    expect(second).toContain('already has a pairing key');
    expect(second).toContain(k.links.web);
    expect(setup().tools.map((t) => t.name)).not.toContain('pair');
  });
});
