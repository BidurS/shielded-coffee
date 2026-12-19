import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { chooseWallet, discoverWallets, readAnnouncement, safeIcon, type WalletOption } from '../src/lib/walletPay/discover';
import { sendTip, switchChain, unknownChainError, WalletError, type Eip1193 } from '../src/lib/walletPay/wallet';
import { lazyT } from '../src/i18n/lazy';
import { walletPayMessages } from '../src/i18n/lazy/walletpay';
import { coffeeMessages } from '../src/i18n/lazy/coffee';
import {
  addChainParams, PA_CALLS, PENDING_KEY, PENDING_NAME_MAX, pendingName, pendingState, PINS, pinsFor, readPending, sameRecipient, writePending, type KeyValue,
} from '../shared/walletpay';

/** Wallet pay polish (2026-12): adding BNB Chain to a wallet, EIP-6963 discovery, and per-creator lock wording. Offline. */

const BSC = PINS.bsc;
const memory = () => {
  const map = new Map<string, string>();
  const store: KeyValue = { getItem: (k) => map.get(k) ?? null, setItem: (k, v) => void map.set(k, v), removeItem: (k) => void map.delete(k) };
  return { map, store };
};
const code = async (p: Promise<unknown>) => {
  try {
    await p;
    return 'ok';
  } catch (e) {
    return e instanceof WalletError ? e.code : String(e);
  }
};

/**
 * A fake EIP-1193 wallet that starts on Ethereum and may not know BNB Chain. `unknown` is what its
 * wallet_switchEthereumChain throws for a chain it lacks; `onAdd` answers wallet_addEthereumChain.
 */
function fakeWallet(o: { knows: boolean; unknown?: unknown; onAdd?: (p: unknown) => unknown; addSwitches?: boolean }) {
  const calls: { method: string; params?: unknown }[] = [];
  let chain = 1;
  let knows = o.knows;
  const w: Eip1193 = {
    request: async ({ method, params }) => {
      calls.push({ method, params });
      if (method === 'eth_chainId') return `0x${chain.toString(16)}`;
      if (method === 'wallet_switchEthereumChain') {
        const id = Number((params as [{ chainId: string }])[0].chainId);
        if (id === 56 && !knows) throw o.unknown ?? { code: 4902, message: 'Unrecognized chain ID' };
        chain = id;
        return null;
      }
      if (method === 'wallet_addEthereumChain') {
        const r = o.onAdd ? await o.onAdd(params) : null;
        knows = true;
        if (o.addSwitches) chain = 56;
        return r;
      }
      throw new Error(`unexpected ${method}`);
    },
  };
  return { w, calls };
}

describe('switching to BNB Chain when the wallet lacks it', () => {
  it('builds wallet_addEthereumChain from the pins: BNB Chain, its public RPC and explorer', () => {
    expect(addChainParams(BSC)).toEqual({
      chainId: '0x38',
      chainName: 'BNB Smart Chain',
      nativeCurrency: { name: 'BNB', symbol: 'BNB', decimals: 18 },
      rpcUrls: ['https://bsc-dataseed.bnbchain.org'],
      blockExplorerUrls: ['https://bscscan.com'],
    });
    // A copy of Gnoma Explorer's chain registry entry for BNB Chain (not part of this repository).
    expect(BSC.chainId).toBe(56);
    expect(BSC.explorer).toBe('https://bscscan.com');
    expect(BSC.addChain.rpcUrl).toBe('https://bsc-dataseed.bnbchain.org');
  });

  it('on 4902 asks the wallet to add the chain, then switches once more', async () => {
    const { w, calls } = fakeWallet({ knows: false });
    let added = 0;
    await switchChain(w, BSC, () => added++);
    expect(added).toBe(1);
    expect(calls.map((c) => c.method)).toEqual(['wallet_switchEthereumChain', 'wallet_addEthereumChain', 'wallet_switchEthereumChain', 'eth_chainId']);
    expect(calls[1].params).toEqual([addChainParams(BSC)]);
  });

  it('also on -32603 carrying 4902 in data.originalError (MetaMask Mobile and others)', async () => {
    const nested = { code: -32603, message: 'Internal error', data: { originalError: { code: 4902, message: 'Unrecognized chain ID "0x38"' } } };
    expect(unknownChainError(nested)).toBe(true);
    expect(unknownChainError({ code: -32603, message: 'Internal error' })).toBe(false);
    expect(unknownChainError({ code: -32603, data: { originalError: { code: 4001 } } })).toBe(false);
    const { w, calls } = fakeWallet({ knows: false, unknown: nested });
    await switchChain(w, BSC);
    expect(calls.filter((c) => c.method === 'wallet_addEthereumChain')).toHaveLength(1);
  });

  it('a wallet that switches as it adds is fine', async () => {
    const { w } = fakeWallet({ knows: false, addSwitches: true });
    expect(await code(switchChain(w, BSC))).toBe('ok');
  });

  it('refusing to add the chain is the usual "declined" path, and nothing is retried', async () => {
    const { w, calls } = fakeWallet({ knows: false, onAdd: () => Promise.reject({ code: 4001, message: 'User rejected the request.' }) });
    expect(await code(switchChain(w, BSC))).toBe('rejected');
    expect(calls.map((c) => c.method)).toEqual(['wallet_switchEthereumChain', 'wallet_addEthereumChain']);
  });

  it('a wallet that still lacks the chain after adding it says unknownChain (retried once only)', async () => {
    const calls: string[] = [];
    const w: Eip1193 = {
      request: async ({ method }) => {
        calls.push(method);
        if (method === 'wallet_switchEthereumChain') throw { code: 4902 };
        return null;
      },
    };
    expect(await code(switchChain(w, BSC))).toBe('unknownChain');
    expect(calls).toEqual(['wallet_switchEthereumChain', 'wallet_addEthereumChain', 'wallet_switchEthereumChain']);
  });

  it('other errors are not treated as a missing chain', async () => {
    const { w, calls } = fakeWallet({ knows: false, unknown: { code: 4001, message: 'User rejected' } });
    expect(await code(switchChain(w, BSC))).toBe('rejected');
    expect(calls.some((c) => c.method === 'wallet_addEthereumChain')).toBe(false);
  });

  it('a known chain is switched to directly', async () => {
    const { w, calls } = fakeWallet({ knows: true });
    await switchChain(w, BSC);
    expect(calls.map((c) => c.method)).toEqual(['wallet_switchEthereumChain', 'eth_chainId']);
  });
});

describe('EIP-6963 wallet discovery', () => {
  const PNG = 'data:image/png;base64,iVBORw0KGgo=';
  const provider: Eip1193 = { request: async () => null };
  const detail = (rdns: string, name: string, icon: unknown = PNG, p: unknown = provider) => ({ info: { uuid: `${rdns}-uuid`, name, icon, rdns }, provider: p });

  it('keeps an icon only when it is a data:image/ URI', () => {
    expect(safeIcon(PNG)).toBe(PNG);
    expect(safeIcon('data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=')).not.toBeNull();
    expect(safeIcon('data:image/svg+xml,<svg xmlns="http://www.w3.org/2000/svg"/>')).not.toBeNull();
    for (const bad of ['https://evil.example/x.png', 'javascript:alert(1)', 'data:text/html;base64,PGgxPg==', 'data:image/png\n;base64,x', '<img src=x onerror=alert(1)>', 42, null, `data:image/png;base64,${'A'.repeat(70_000)}`])
      expect(safeIcon(bad), String(bad).slice(0, 40)).toBeNull();
  });

  it('reads an announcement, and refuses one without a provider, rdns or name', () => {
    expect(readAnnouncement(detail('io.metamask', 'MetaMask'))).toMatchObject({ id: 'io.metamask', name: 'MetaMask', icon: PNG });
    expect(readAnnouncement(detail('io.rabby', 'Rabby', 'https://x/icon.png'))?.icon).toBeNull();
    expect(readAnnouncement(detail('io.rabby', '  Rabby\u0007 Wallet  '))?.name).toBe('Rabby Wallet');
    expect(readAnnouncement(detail('io.rabby', 'x'.repeat(80)))?.name).toHaveLength(40);
    expect(readAnnouncement(detail('io.rabby', 'Rabby', PNG, {}))).toBeNull();
    expect(readAnnouncement(detail('not a domain', 'Rabby'))).toBeNull();
    expect(readAnnouncement(detail('io.rabby', ''))).toBeNull();
    expect(readAnnouncement(null)).toBeNull();
  });

  it('asks with eip6963:requestProvider and collects each wallet once', async () => {
    const target = new EventTarget();
    target.addEventListener('eip6963:requestProvider', () => {
      for (const d of [detail('io.metamask', 'MetaMask'), detail('io.rabby', 'Rabby'), detail('io.metamask', 'MetaMask again'), { junk: true }])
        target.dispatchEvent(Object.assign(new Event('eip6963:announceProvider'), { detail: d }));
    });
    const found = await discoverWallets({ target, waitMs: 5 });
    expect(found.map((w) => [w.id, w.name])).toEqual([['io.metamask', 'MetaMask'], ['io.rabby', 'Rabby']]);
    // Late announcements (after the wait) are not collected: the listener is gone.
    target.dispatchEvent(Object.assign(new Event('eip6963:announceProvider'), { detail: detail('app.phantom', 'Phantom') }));
    expect(found).toHaveLength(2);
  });

  it('none announced → window.ethereum; one → it; several → the one chosen this session, else a picker', () => {
    const a: WalletOption = { id: 'io.metamask', name: 'MetaMask', icon: null, provider };
    const b: WalletOption = { id: 'io.rabby', name: 'Rabby', icon: null, provider };
    const injected: Eip1193 = { request: async () => null };
    expect(chooseWallet([], null, null)).toEqual({ k: 'none' });
    const fallback = chooseWallet([], injected, 'io.rabby');
    expect(fallback.k === 'one' && fallback.wallet.provider).toBe(injected);
    expect(chooseWallet([a], injected, null)).toEqual({ k: 'one', wallet: a });
    expect(chooseWallet([a, b], injected, null)).toEqual({ k: 'pick', wallets: [a, b] });
    expect(chooseWallet([a, b], injected, 'io.rabby')).toEqual({ k: 'one', wallet: b });
    expect(chooseWallet([a, b], injected, 'app.phantom')).toEqual({ k: 'pick', wallets: [a, b] });
  });
});

describe('who a pending tip is for', () => {
  const OLD = { wallet: '0x1111111111111111111111111111111111111111', chainId: 56, token: 'bsc:usdt', units: '1', nonce: '5', deadline: 2_000, requestId: 'r1' };

  it('reads records written before the recipient fields existed, and keeps them locking', () => {
    const { store } = memory();
    store.setItem(PENDING_KEY, JSON.stringify(OLD));
    const p = readPending(store);
    expect(p).toEqual(OLD);
    expect(pendingState(p, 1_000)).toBe('resume');
    // No fingerprint: it belongs to no page, so no page shows it as "your last tip".
    expect(sameRecipient(p, 'abc', 'def')).toBe(false);
  });

  it('keeps a well-formed fingerprint and name, and drops malformed ones without dropping the lock', () => {
    const { store } = memory();
    writePending(store, { ...OLD, head: 'AnomaPay12', tail: 'xyz9876543', name: 'Alice' });
    expect(readPending(store)).toMatchObject({ head: 'AnomaPay12', tail: 'xyz9876543', name: 'Alice' });
    store.setItem(PENDING_KEY, JSON.stringify({ ...OLD, head: '<b>x</b>', tail: 7, name: 42 }));
    const p = readPending(store)!;
    expect(p).toEqual(OLD);
    expect(pendingState(p, 1_000)).toBe('resume');
    store.setItem(PENDING_KEY, JSON.stringify({ ...OLD, name: `  ${'n'.repeat(60)}\u0000` }));
    expect(readPending(store)!.name).toHaveLength(PENDING_NAME_MAX);
  });

  it('matches a page only by both ends of its fingerprint', () => {
    const p = { head: 'AAAAAAAAAA', tail: 'BBBBBBBBBB' };
    expect(sameRecipient(p, 'AAAAAAAAAA', 'BBBBBBBBBB')).toBe(true);
    expect(sameRecipient(p, 'AAAAAAAAAA', 'CCCCCCCCCC')).toBe(false);
    expect(sameRecipient(null, 'AAAAAAAAAA', 'BBBBBBBBBB')).toBe(false);
    expect(pendingName('  Bob  ')).toBe('Bob');
  });

  it('sendTip stores who the tip is for with the lock, before the wallet is asked to sign', async () => {
    const pins = pinsFor('bsc:usdt');
    if (!pins.ok) throw new Error('not pinned');
    const { store } = memory();
    const SEL = `0x2f34b762${'0'.repeat(56)}`;
    const FALSE = `0x${'0'.repeat(64)}`;
    const answers: Record<string, string> = { [PA_CALLS.paused]: FALSE, [PA_CALLS.riscZeroVerifierPaused]: FALSE, [PA_CALLS.riscZeroVerifierSelector]: SEL };
    let atSign: unknown = null;
    const w: Eip1193 = {
      request: async ({ method, params }) => {
        if (method === 'eth_requestAccounts') return [OLD.wallet];
        if (method === 'eth_chainId') return '0x38';
        if (method === 'eth_call') return answers[(params as [{ data: string }])[0].data];
        if (method === 'eth_signTypedData_v4') {
          atSign = readPending(store);
          return Promise.reject({ code: 4001 });
        }
        throw new Error(method);
      },
    };
    await sendTip({ w, store, now: () => 1_000, submit: async () => 'x' }, {
      pins: pins.pins, token: 'bsc:usdt',
      tip: { wallet: OLD.wallet, network: 'bsc', units: 1n, deadline: 2_000, nonce: new Uint8Array(32), root: `0x${'12'.repeat(32)}`, recipient: { head: 'AAAAAAAAAA', tail: 'BBBBBBBBBB', name: 'Alice' }, finish: () => '{}' },
    }).catch(() => null);
    expect(atSign).toMatchObject({ head: 'AAAAAAAAAA', tail: 'BBBBBBBBBB', name: 'Alice' });
    // The wallet refused: the lock is gone again, as before.
    expect(readPending(store)).toBeNull();
  });
});

describe('chunk-local messages (src/i18n/lazy.ts)', () => {
  it('render in the page language with English per-key fallback', () => {
    const zh = lazyT(walletPayMessages, 'zh');
    expect(zh('cof.wp.lockedFor', { name: 'Alice', head: 'AAA', tail: 'BBB' })).toContain('Alice（AAA…BBB）');
    const en = lazyT(walletPayMessages, 'en');
    expect(en('cof.wp.lockedFor', { name: 'Alice', head: 'AAA', tail: 'BBB' })).toBe('A tip to Alice (AAA…BBB) from this browser (perhaps in another tab) is still in progress. To avoid paying twice, no new signature is asked for.');
    expect(lazyT(coffeeMessages, 'en')('cof.ens.badge', { name: 'alice.eth' })).toBe("Address from alice.eth's ENS record");
    const partial = lazyT({ ...coffeeMessages, ko: { ...coffeeMessages.ko, 'cof.ens.badge': undefined as unknown as string } }, 'ko');
    expect(partial('cof.ens.badge', { name: 'a.eth' })).toBe("Address from a.eth's ENS record");
  });
});

describe('the panel: last-tip links and "Pay from another wallet" (CoffeeWalletPay.tsx)', () => {
  const panel = readFileSync(join(__dirname, '..', 'src', 'pages', 'CoffeeWalletPay.tsx'), 'utf8');
  const fn = (name: string) => {
    const start = panel.indexOf(`function ${name}(`);
    expect(start).toBeGreaterThan(-1);
    return panel.slice(start, panel.indexOf('\n  }\n', start));
  };

  it('"Your last wallet tip" links to the chain explorer and to Gnoma Explorer, as the done state does', () => {
    const last = panel.slice(panel.indexOf("t('cof.w.last')"), panel.indexOf('</div>', panel.indexOf("t('cof.w.last')")));
    expect(last).toContain('href={txUrl(pending.txHash)}');
    expect(last).toContain("<ExtLink href={gnomaTxUrl(pending.txHash)}>{wt('cof.wp.gnomaTx')}</ExtLink>");
    const done = panel.slice(panel.indexOf("phase.k === 'done' && ("), panel.indexOf("phase.k === 'error' && ("));
    expect(done).toContain("<ExtLink href={gnomaTxUrl(phase.txHash)}>{wt('cof.wp.gnomaTx')}</ExtLink>");
    expect(panel).toContain('const gnomaTxUrl = (hash: string) => `https://exploreanoma.com/tx/${hash.toLowerCase()}`;');
    // The link text is in all four lazy tables.
    for (const l of ['en', 'zh', 'ko', 'vi'] as const) expect(lazyT(walletPayMessages, l)('cof.wp.gnomaTx')).toMatch(/Gnoma Explorer/);
  });

  it('"Pay from another wallet" opens the picker right away, connecting to nothing and asking for no signature', () => {
    expect(panel).toMatch(/onClick=\{\(\) => void pickAnother\(\)\}[^>]*>\{wt\('cof\.wp\.otherWallet'\)\}/);
    const body = fn('pickAnother');
    expect(body).toContain('remember(null)');
    expect(body).toContain('await discoverWallets()');
    expect(body).toContain('chooseWallet(announced, injectedWallet(), null)');
    expect(body).toContain("{ k: 'pick', wallets: choice.wallets }");
    // Nothing that reaches the wallet beyond the EIP-6963 announcement request.
    expect(body).not.toMatch(/connect\(|prepare\(|signAndSend|sendTip|approveExact|switchChain|provider\.current|\.request\(/);
    // A choice made while the fingerprint is unticked is only kept for Connect.
    expect(fn('keepChoice')).not.toMatch(/prepare\(|connect\(|provider\.current/);
    expect(panel).toContain('onPick={(w) => (ready ? void prepare(w) : keepChoice(w))}');
    expect(panel).toContain('const ready = checked && (!unknownLast || ackUnknown);');
  });

  it('the picker moves focus to its heading when it opens', () => {
    const picker = panel.slice(panel.indexOf('function WalletPicker('));
    expect(picker).toContain('useEffect(() => heading.current?.focus(), [])');
    expect(picker).toMatch(/<h3 id=\{hid\} ref=\{heading\} tabIndex=\{-1\}/);
  });

  it('with the session choice forgotten, two announced wallets mean the picker; one left means none', () => {
    const provider: Eip1193 = { request: async () => null };
    const a: WalletOption = { id: 'io.metamask', name: 'MetaMask', icon: null, provider };
    const b: WalletOption = { id: 'io.rabby', name: 'Rabby', icon: null, provider };
    expect(chooseWallet([a, b], provider, 'io.rabby').k).toBe('one');
    expect(chooseWallet([a, b], provider, null)).toEqual({ k: 'pick', wallets: [a, b] });
    expect(chooseWallet([a], provider, null).k).toBe('one');
  });
});
