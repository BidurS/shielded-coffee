import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { encodeAbiParameters, hashTypedData, keccak256, recoverTypedDataAddress, toFunctionSelector, toHex } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { beforeAll, describe, expect, it } from 'vitest';
import {
  createUserKeyring, encodePayAddress as sdkEncodePayAddress, extractUserPublicKeys, initSdk, NullifierKey, PublicKey, TransferLogic,
} from '@anomaorg/anoma-app-sdk';
import { assertAdapterLive, connect, readAdapter, sendTip, TipSendError, watchTip, WalletError, type Eip1193 } from '../src/lib/walletPay/wallet';
import { draftTip, transferLogic } from '../src/lib/walletPay/walletPaySdk';
import { encodeCoffeePage, decodeCoffeePage, payAddressBytes } from '../shared/anomapay';
/**
 * BNB Chain entries of the Gnoma Explorer's chain registry and labels (its shared/chains.ts and
 * shared/labels.ts, themselves pinned from Anoma's published deployments.json), copied here so the
 * wallet-pay pins are checked against a second, independent copy.
 */
const REGISTRY_BSC = {
  protocolAdapter: '0x96F77C57a9fD3C3bD9fa249dEd3D81335BFD053b',
  forwarder: '0x4902fDf89CaA9F5957892367FE6ef2fa65Daa607',
  /** The labels' entry for this verifying key is named 'ERC20 Resource (v2)'. */
  transferLogicVerifyingKey: 'bcab4a348e091a47923a602d09d79077ff8a31f227355c9acdf628b6900db9f3',
  tokens: {
    '0x55d398326f99059ff775485246999027b3197955': { symbol: 'USDT', decimals: 18 },
    '0x8ac76a51cc950d9822d68b83fe1ad97b32cd580d': { symbol: 'USDC', decimals: 18 },
  } as Record<string, { symbol: string; decimals: number }>,
};
import {
  adapterState, assertTipRequest, bytesToBigInt, PA_CALLS, readBool, readBytes4, settlementPaused, checkConfig, clearPending, creatorRefs, encodeType, uncompressKey, watchGivesUp, WATCH_GRACE, type CreatorRefs, erc20, MAX_TIP, PENDING_KEY, pendingState, PERMIT2, PERMIT2_TYPES, PERMIT2_WITNESS_TYPE,
  permit2Data, permitTypedData, PINS, pinsFor, payKeys, readPending, readRequestId, readResult, screeningRejection, tipAmount, TipCheckError, toUnits, WALLET_PAY_ENABLED, walletPayOn,
  wireBody, witnessKeyBytes, writePending, type KeyValue, type PendingTip, type TipPins, type WireParameters,
} from '../shared/walletpay';

/**
 * Pay with your wallet (beta), offline: no wallet, no AnomaPay, no network. The SDK's WebAssembly is
 * read from the installed package (Node's fetch cannot read file: URLs, so that one call is served
 * from disk).
 */

const realFetch = globalThis.fetch;
beforeAll(async () => {
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = input instanceof URL ? input : new URL(String(input instanceof Request ? input.url : input));
    if (url.protocol === 'file:') return new Response(await readFile(fileURLToPath(url.href)), { headers: { 'content-type': 'application/wasm' } });
    throw new Error(`no network in this test: ${url.href}`);
  }) as typeof fetch;
  await initSdk();
  globalThis.fetch = realFetch;
});

const SEED = Uint8Array.from({ length: 32 }, (_, i) => (i * 29 + 7) & 0xff);
const keyring = () => createUserKeyring(SEED.slice());
const creator = () => sdkEncodePayAddress(extractUserPublicKeys(keyring()));
const PINNED = (() => {
  const p = pinsFor('bsc:usdt');
  if (!p.ok) throw new Error('bsc:usdt not pinned');
  return p.pins;
})();
/** The nullifier key commitment of createUserKeyring(SEED), as SDK 2.0.1 / arm-bindings 2.0.0 derive it. */
const GOLDEN_CNK = '120169cbd0c62e59317db4363f36d88214328d283c00de836708a02e6644c32d';
const WALLET = '0x1111111111111111111111111111111111111111';
const UNITS = 3n * 10n ** 18n;
const b64 = (b: Uint8Array) => Buffer.from(b).toString('base64');
const FALSE = `0x${'0'.repeat(64)}`;
const TRUE = `0x${'0'.repeat(63)}1`;
/** RISC_ZERO_VERIFIER_SELECTOR() of the BNB Chain adapter since v2.0.2 (RISC Zero Groth16 verifier 3.2.0); 0xe71e6620, the 3.1.0 one, before it. */
const SELECTOR_WORD = `0x2f34b762${'0'.repeat(56)}`;
/** The answers of a live, unpaused BNB Chain adapter (v2.0.2, read on-chain 2026-12-18), keyed by call data. */
const LIVE_ADAPTER: Record<string, string> = { [PA_CALLS.paused]: FALSE, [PA_CALLS.riscZeroVerifierPaused]: FALSE, [PA_CALLS.riscZeroVerifierSelector]: SELECTOR_WORD };
/** eth_call against the pinned adapter: a call it has no answer for reverts, as a removed router selector does. */
const adapterAnswer = (answers: Record<string, string>, params: unknown) => {
  const [tx, block] = params as [{ to: string; data: string }, string];
  if (tx.to.toLowerCase() !== PINS.bsc.protocolAdapter!.toLowerCase() || block !== 'latest') throw new Error(`unexpected eth_call to ${tx.to}`);
  if (!Object.hasOwn(answers, tx.data)) throw Object.assign(new Error('execution reverted'), { code: 3, data: '0x' });
  return answers[tx.data];
};
const refsOf = (payAddress: string) => creatorRefs(payAddress, PINNED.chain.forwarder, PINNED.token.address);

describe('the creator keys a tip is built for', () => {
  it("golden vector: the SDK's nullifier key commitment for a fixed seed is the 32 bytes in its Pay Address", () => {
    const k = keyring();
    const commit = new NullifierKey(k.nullifierKeyPair.nk).commit().inner().toBytes();
    const keys = payKeys(creator())!;
    expect(Buffer.from(commit).toString('hex')).toBe(Buffer.from(keys.nullifierKeyCommitment).toString('hex'));
    // Pinned, so a change in either derivation (arm-bindings' commit() or the SDK's keyring) shows here.
    expect(Buffer.from(commit).toString('hex')).toBe(GOLDEN_CNK);
    // The SDK's own Pay Address encoding is Gnoma's (shared/anomapay.ts), byte for byte.
    expect(payAddressBytes(creator())).not.toBeNull();
    expect(Buffer.from(keys.authority)).toEqual(Buffer.from(k.authorityKeyPair.publicKey));
    expect(Buffer.from(keys.discovery)).toEqual(Buffer.from(k.discoveryKeyPair.publicKey));
    expect(Buffer.from(keys.encryption)).toEqual(Buffer.from(k.encryptionKeyPair.publicKey));
  });

  it('reads keys the way the SDK writes them (base64 of the quoted hex), independently of the SDK', () => {
    const k = keyring();
    for (const pk of [k.authorityKeyPair.publicKey, k.discoveryKeyPair.publicKey, k.encryptionKeyPair.publicKey]) {
      expect(Buffer.from(witnessKeyBytes(new PublicKey(pk).toBase64())!)).toEqual(Buffer.from(pk));
    }
    expect(witnessKeyBytes(b64(k.authorityKeyPair.publicKey))).toBeNull();
    expect(witnessKeyBytes('not base64!')).toBeNull();
  });

  it("builds the creator's resource exactly as AnomaPay's own deposit would for them, but for their Pay Address", async () => {
    const logic = await transferLogic(PINNED);
    const k = keyring();
    const mint = logic.createMintResources({ userAddress: WALLET, forwarderAddress: PINNED.chain.forwarder as `0x${string}`, token: PINNED.token.address as `0x${string}`, quantity: UNITS, keyring: k });
    const tip = draftTip(logic, { pins: PINNED, payAddress: creator(), wallet: WALLET, units: UNITS, refs: await refsOf(creator()) });
    const params = tip.finish({ nonce: b64(new Uint8Array(32)), deadline: 1, signature: b64(new Uint8Array(65)) });
    const created = (params.resources[1] as { created: { resource: Record<string, unknown> } }).created.resource;
    const own = mint.createdResource.encode() as unknown as Record<string, unknown>;
    for (const field of ['logicRef', 'labelRef', 'valueRef', 'quantity', 'nkCommitment', 'isEphemeral']) expect(String(created[field]), field).toBe(String(own[field]));
    const wrap = (params.resources[0] as { consumed: { resource: Record<string, unknown> } }).consumed.resource;
    const ownWrap = mint.consumedResource.encode() as unknown as Record<string, unknown>;
    for (const field of ['logicRef', 'labelRef', 'valueRef', 'quantity', 'isEphemeral']) expect(String(wrap[field]), field).toBe(String(ownWrap[field]));
    expect(logic.digest).toBe(PINNED.chain.transferLogicVerifyingKey);
  });

  it("computes the owner and token references without the SDK, equal to the SDK's own", async () => {
    const logic = await transferLogic(PINNED);
    const k = keyring();
    const mint = logic.createMintResources({ userAddress: WALLET, forwarderAddress: PINNED.chain.forwarder as `0x${string}`, token: PINNED.token.address as `0x${string}`, quantity: UNITS, keyring: k });
    const own = mint.createdResource.encode() as unknown as Record<string, unknown>;
    const refs = await refsOf(creator());
    expect(refs.valueRef).toBe(own.valueRef);
    expect(refs.labelRef).toBe(own.labelRef);
    // Another creator: another owner reference, the same token reference.
    const other = await refsOf(sdkEncodePayAddress(extractUserPublicKeys(createUserKeyring(new Uint8Array(32).fill(1)))));
    expect(other.valueRef).not.toBe(refs.valueRef);
    expect(other.labelRef).toBe(refs.labelRef);
    expect(uncompressKey(Uint8Array.from([2, ...new Uint8Array(32).fill(0xff)]))).toBeNull();
    expect(uncompressKey(Uint8Array.from([4, ...new Uint8Array(32).fill(2)]))).toBeNull();
    expect(uncompressKey(new Uint8Array(32))).toBeNull();
  });

  it('binds the root to the creator: the signed tags are the wrap nullifier and the creator-owned commitment', async () => {
    const logic = await transferLogic(PINNED);
    const fixed = { pins: PINNED, payAddress: creator(), wallet: WALLET, units: UNITS, refs: await refsOf(creator()), wrapKey: new Uint8Array(32).fill(9), wrapNonce: new Uint8Array(32).fill(4) };
    const a = draftTip(logic, fixed);
    expect(a.root).toMatch(/^0x[0-9a-f]{64}$/);
    const created = (p: ReturnType<typeof a.finish>) => (p.resources[1] as { created: { resource: Record<string, unknown> } }).created.resource;
    const permit = { nonce: b64(new Uint8Array(32)), deadline: 1, signature: b64(new Uint8Array(65)) };
    // With another Pay Address the created resource (which the root commits to) has another owner and nullifier key commitment.
    const otherAddress = sdkEncodePayAddress(extractUserPublicKeys(createUserKeyring(new Uint8Array(32).fill(1))));
    const b = draftTip(logic, { ...fixed, payAddress: otherAddress, refs: await refsOf(otherAddress) });
    expect(created(b.finish(permit)).valueRef).not.toBe(created(a.finish(permit)).valueRef);
    expect(created(b.finish(permit)).nkCommitment).not.toBe(created(a.finish(permit)).nkCommitment);
    // And the draft refuses to build for one creator while checking against another's references.
    const wrongRefs = await refsOf(otherAddress);
    expect(() => draftTip(logic, { ...fixed, refs: wrongRefs })).toThrow(TipCheckError);
  });
});

describe('the request is checked against the Pay Address before anything is signed or sent', () => {
  let good: WireParameters;
  let refs: CreatorRefs;
  const opts = () => ({ payAddress: creator(), wallet: WALLET, token: PINNED.token.address, units: UNITS, refs });
  beforeAll(async () => {
    refs = await refsOf(creator());
    const tip = draftTip(await TransferLogic.init(PINNED.chain.transferLogicVerifyingKey), { pins: PINNED, payAddress: creator(), wallet: WALLET, units: UNITS, refs });
    good = JSON.parse(JSON.stringify(tip.finish({ nonce: b64(new Uint8Array(32)), deadline: 1, signature: b64(new Uint8Array(65)) }), (_k, v) => (typeof v === 'bigint' ? v.toString() : v)));
  });
  const tampered = (edit: (p: any) => void): WireParameters => {
    const p = structuredClone(good);
    edit(p);
    return p;
  };
  const codeOf = (p: WireParameters, o = opts()) => {
    try {
      assertTipRequest(p, o);
      return 'ok';
    } catch (e) {
      return e instanceof TipCheckError ? e.code : String(e);
    }
  };
  const attacker = createUserKeyring(new Uint8Array(32).fill(66));
  const swap = (pk: Uint8Array) => new PublicKey(pk).toBase64();

  it('passes the genuine request', () => expect(codeOf(good)).toBe('ok'));

  it('rejects a tampered receiver key, each of them', () => {
    expect(codeOf(tampered((p) => (p.resources[1].created.witnessData.TokenTransferPersistent.receiverDiscoveryPublicKey = swap(attacker.discoveryKeyPair.publicKey))))).toBe('discoveryKey');
    expect(codeOf(tampered((p) => (p.resources[1].created.witnessData.TokenTransferPersistent.receiverEncryptionPublicKey = swap(attacker.encryptionKeyPair.publicKey))))).toBe('encryptionKey');
    expect(codeOf(tampered((p) => (p.resources[1].created.witnessData.TokenTransferPersistent.receiverAuthorizationVerifyingKey = swap(attacker.authorityKeyPair.publicKey))))).toBe('authorityKey');
    expect(codeOf(tampered((p) => (p.resources[1].created.resource.nkCommitment = b64(attacker.nullifierKeyPair.cnk))))).toBe('nullifierKeyCommitment');
  });

  it("rejects a created resource that is not the creator's, or not the pinned token", () => {
    const zero = b64(new Uint8Array(32));
    expect(codeOf(tampered((p) => (p.resources[1].created.resource.valueRef = zero)))).toBe('valueRef');
    expect(codeOf(tampered((p) => (p.resources[1].created.resource.labelRef = zero)))).toBe('labelRef');
    expect(codeOf(tampered((p) => {
      p.resources[0].consumed.resource.labelRef = zero;
      p.resources[1].created.resource.labelRef = zero;
    }))).toBe('labelRef');
  });

  it('rejects another amount, wallet, token or shape', () => {
    expect(codeOf(good, { ...opts(), units: UNITS + 1n })).toBe('wrapAmount');
    expect(codeOf(tampered((p) => (p.resources[1].created.resource.quantity = '1')))).toBe('amount');
    expect(codeOf(good, { ...opts(), wallet: '0x2222222222222222222222222222222222222222' })).toBe('wrap');
    expect(codeOf(good, { ...opts(), token: PINS.bsc.tokens.usdc.address! })).toBe('wrap');
    expect(codeOf({ resources: [good.resources[0], good.resources[1], good.resources[1]] })).toBe('shape');
    expect(codeOf({ resources: [good.resources[1], good.resources[0]] })).toBe('shape');
  });

  it('sends resource fields in snake_case and the rest as the SDK names them, as the app does', () => {
    const body = JSON.parse(wireBody(good));
    expect(Object.keys(body.resources[0].consumed).sort()).toEqual(['nullifierKey', 'resource', 'witnessData']);
    expect(body.resources[0].consumed.resource).toHaveProperty('nk_commitment');
    expect(body.resources[0].consumed.resource).toHaveProperty('is_ephemeral', true);
    expect(body.resources[1].created.witnessData.TokenTransferPersistent).toHaveProperty('receiverDiscoveryPublicKey');
    expect(body.resources[0].consumed.witnessData.TokenTransferEphemeralWrap.permit2Data).toEqual({ nonce: b64(new Uint8Array(32)), deadline: 1, signature: b64(new Uint8Array(65)) });
  });

  // AnomaPay's app sends senderWalletAddress EIP-55 checksummed (its wagmi connector runs getAddress
  // on eth_requestAccounts); wallets usually hand back lowercase. The proof is the same either way.
  const MIXED = '0xfB6916095ca1df60bB79Ce92cE3Ea74c37c5d359';
  it('sends senderWalletAddress EIP-55 checksummed, as the app does, from a lowercase account', async () => {
    const logic = await TransferLogic.init(PINNED.chain.transferLogicVerifyingKey);
    const keys = { wrapKey: new Uint8Array(32).fill(3), wrapNonce: new Uint8Array(32).fill(4) };
    const permit = { nonce: b64(new Uint8Array(32)), deadline: 1, signature: b64(new Uint8Array(65)) };
    const params = (wallet: string) => draftTip(logic, { pins: PINNED, payAddress: creator(), wallet, units: UNITS, refs, ...keys }).finish(permit) as unknown as WireParameters;
    const build = (wallet: string) => JSON.parse(wireBody(params(wallet)));
    const lower = build(MIXED.toLowerCase());
    const wrap = lower.resources[0].consumed.witnessData.TokenTransferEphemeralWrap;
    expect(wrap.senderWalletAddress).toBe(MIXED);
    // The same wrap fields whatever casing the wallet used (each resource also draws its own random seed).
    const same = (b: typeof lower) => ({ witness: b.resources[0].consumed.witnessData, valueRef: b.resources[0].consumed.resource.value_ref, labelRef: b.resources[0].consumed.resource.label_ref });
    expect(same(build(MIXED))).toEqual(same(lower));
    expect(same(build(MIXED.toUpperCase().replace('0X', '0x')))).toEqual(same(lower));
    // The check before signing still passes with the address as the wallet gave it.
    expect(() => assertTipRequest(params(MIXED.toLowerCase()), { ...opts(), wallet: MIXED.toLowerCase() })).not.toThrow();
  });

  it('connect() hands back the checksummed account, and refuses anything else', async () => {
    const wallet = (accounts: unknown): Eip1193 => ({ request: async () => accounts });
    expect(await connect(wallet([MIXED.toLowerCase()]))).toBe(MIXED);
    expect(await connect(wallet([MIXED]))).toBe(MIXED);
    await expect(connect(wallet(['0x1234']))).rejects.toThrow(WalletError);
    await expect(connect(wallet([]))).rejects.toThrow(WalletError);
  });
});

describe('Permit2', () => {
  it("uses AnomaPay's witness types, which make Permit2's witness type string", () => {
    expect(encodeType(PERMIT2_TYPES, 'PermitWitnessTransferFrom')).toBe(PERMIT2_WITNESS_TYPE);
  });

  it('hashes to what Permit2 verifies for this witness, and recovers to the signer (fixed test key)', async () => {
    const p = { chainId: 56, token: PINNED.token.address, units: UNITS, spender: PINNED.chain.forwarder, nonce: 12345n, deadline: 1_900_000_000, actionTreeRoot: `0x${'ab'.repeat(32)}` };
    const typed = permitTypedData(p);
    const { EIP712Domain: _d, ...types } = typed.types;
    void _d;
    const viemTyped = { domain: { ...typed.domain, verifyingContract: typed.domain.verifyingContract as `0x${string}` }, types, primaryType: typed.primaryType, message: typed.message } as never;
    // By hand, the way Permit2's PermitHash.hashWithWitness does it.
    const word = (types: string, values: unknown[]) => keccak256(encodeAbiParameters(types.split(',').map((type) => ({ type })), values));
    const tokenPermissions = word('bytes32,address,uint256', [keccak256(toHex('TokenPermissions(address token,uint256 amount)')), p.token, p.units]);
    const witness = word('bytes32,bytes32', [keccak256(toHex('Witness(bytes32 actionTreeRoot)')), p.actionTreeRoot]);
    const struct = word('bytes32,bytes32,address,uint256,uint256,bytes32', [keccak256(toHex(PERMIT2_WITNESS_TYPE)), tokenPermissions, p.spender, p.nonce, BigInt(p.deadline), witness]);
    const domain = word('bytes32,bytes32,uint256,address', [keccak256(toHex('EIP712Domain(string name,uint256 chainId,address verifyingContract)')), keccak256(toHex('Permit2')), 56n, PERMIT2]);
    expect(hashTypedData(viemTyped)).toBe(keccak256(`0x1901${domain.slice(2)}${struct.slice(2)}`));
    // A test-only key, never a real one.
    const account = privateKeyToAccount(`0x${'11'.repeat(32)}`);
    const signature = await account.signTypedData(viemTyped);
    expect(await recoverTypedDataAddress({ ...(viemTyped as object), signature } as never)).toBe(account.address);
    const data = permit2Data(new Uint8Array(32).fill(1), p.deadline, signature);
    expect(Buffer.from(data.signature, 'base64')).toHaveLength(65);
    expect(bytesToBigInt(new Uint8Array(32).fill(1))).toBe(BigInt(`0x${'01'.repeat(32)}`));
    expect(() => permitTypedData({ ...p, actionTreeRoot: '0x1234' })).toThrow(TipCheckError);
  });

  it('approves exactly the tip, never more than the cap', () => {
    expect(erc20.approve(PERMIT2, UNITS, 18)).toBe(`0x095ea7b3${PERMIT2.slice(2).toLowerCase().padStart(64, '0')}${UNITS.toString(16).padStart(64, '0')}`);
    expect(erc20.approve(PERMIT2, 2n ** 256n - 1n, 18)).toBeNull();
    expect(erc20.approve(PERMIT2, BigInt(MAX_TIP + 1) * 10n ** 18n, 18)).toBeNull();
  });
});

describe('the beta limits', () => {
  const page = decodeCoffeePage(encodeCoffeePage({ to: creator(), name: 'Ana', token: 'bsc:usdt', amounts: ['1', '2.5', '30'] }))!;

  it("takes only the page's own amounts, up to MAX_TIP", () => {
    expect(tipAmount(page, '2.5', 18)).toEqual({ ok: true, units: 25n * 10n ** 17n });
    expect(tipAmount(page, '30', 18)).toEqual({ ok: false, reason: 'overCap' });
    expect(tipAmount(page, '3', 18)).toEqual({ ok: false, reason: 'notOffered' });
    expect(tipAmount(page, '', 18)).toEqual({ ok: false, reason: 'notOffered' });
    expect(tipAmount({ amounts: [String(MAX_TIP)] }, String(MAX_TIP), 18).ok).toBe(true);
    expect(toUnits('1.0000001', 6)).toBeNull();
    expect(toUnits('1.5', 6)).toBe(1_500_000n);
  });

  it('is on; with the switch off it shows only with ?walletpay=1', () => {
    expect(WALLET_PAY_ENABLED).toBe(true);
    expect(walletPayOn([])).toBe(true);
    expect(walletPayOn([], false)).toBe(false);
    expect(walletPayOn(['', null, undefined], false)).toBe(false);
    expect(walletPayOn(['?walletpay=0', '?x=1'], false)).toBe(false);
    expect(walletPayOn(['?walletpay=1'], false)).toBe(true);
    expect(walletPayOn(['', '?a=b&walletpay=1'], false)).toBe(true);
    expect(walletPayOn([], true)).toBe(true);
  });

  it('allows one signature at a time: free, resume or wait', () => {
    const base: PendingTip = { wallet: WALLET, chainId: 56, token: 'bsc:usdt', units: '1', nonce: '1', deadline: 10_000 };
    expect(pendingState(null, 5_000)).toBe('free');
    expect(pendingState(base, 5_000)).toBe('wait');
    expect(pendingState({ ...base, requestId: 'r1' }, 5_000)).toBe('resume');
    expect(pendingState({ ...base, requestId: 'r1', status: 'completed' }, 5_000)).toBe('free');
    expect(pendingState({ ...base, requestId: 'r1', status: 'failed' }, 5_000)).toBe('free');
    expect(pendingState(base, 10_030)).toBe('wait');
    // A request AnomaPay took never lapses by time: only following it (watchTip) ends it.
    expect(pendingState({ ...base, requestId: 'r1' }, 10_061)).toBe('resume');
    expect(pendingState({ ...base, requestId: 'r1' }, 99_999)).toBe('resume');
    expect(pendingState(base, 10_061)).toBe('free');
    expect(pendingState({ ...base, requestId: 'r1', status: 'unknown' }, 5_000)).toBe('free');
    const map = new Map<string, string>();
    const store: KeyValue = { getItem: (k) => map.get(k) ?? null, setItem: (k, v) => void map.set(k, v), removeItem: (k) => void map.delete(k) };
    expect(readPending(store)).toBeNull();
    writePending(store, base);
    expect(readPending(store)).toEqual(base);
    map.set(PENDING_KEY, '{broken');
    expect(readPending(store)).toBeNull();
    clearPending(store);
    expect(map.has(PENDING_KEY)).toBe(false);
  });

  it("reads AnomaPay's answers", () => {
    const hash = `0x${'cd'.repeat(32)}`;
    expect(readResult({ status: 'completed', transactionHash: hash })).toEqual({ state: 'completed', txHash: hash });
    expect(readResult({ status: 'completed', transactionHash: 'CD'.repeat(32) })).toEqual({ state: 'completed', txHash: hash });
    expect(readResult({ status: 'completed', transactionHash: 'nope' })).toEqual({ state: 'completed', txHash: null });
    expect(readResult({ status: 'failed' })).toEqual({ state: 'failed', error: 'failed' });
    expect(readResult({ status: 'failed', error: 'nope' })).toEqual({ state: 'failed', error: 'nope' });
    // Final only by status, as AnomaPay's own app reads it: an error while still proving is not a failure.
    expect(readResult({ status: 'proving', error: 'retrying' })).toEqual({ state: 'pending', status: 'proving' });
    expect(readResult({ error: 'nope' })).toEqual({ state: 'pending', status: 'pending' });
    expect(readResult({ transactionHash: hash })).toEqual({ state: 'pending', status: 'pending' });
    expect(readResult({ status: 'proving' })).toEqual({ state: 'pending', status: 'proving' });
    expect(readRequestId({ requestId: 'a1b2-c3' })).toBe('a1b2-c3');
    // AnomaPay's address screening refusal is told apart from other failures (only the wording changes).
    expect(readResult({ status: 'failed', error: 'The transaction was rejected by address screening.' })).toEqual({ state: 'failed', error: 'The transaction was rejected by address screening.' });
    expect(screeningRejection('The transaction was rejected by address screening.')).toBe(true);
    expect(screeningRejection('refused: 403 Address screening declined')).toBe(true);
    expect(screeningRejection('proof generation failed')).toBe(false);
    expect(screeningRejection(undefined)).toBe(false);
    expect(readRequestId({ requestId: '../x' })).toBeNull();
  });
});

describe('pinned values', () => {
  const config = (edit: (c: Record<string, unknown>) => void = () => {}) => {
    const c: Record<string, unknown> = {
      chain: 'bsc', chainId: 56, enabled: true, testnet: false,
      forwarderAddress: PINNED.chain.forwarder.toLowerCase(), transferLogicVerifyingKey: PINNED.chain.transferLogicVerifyingKey,
      tokens: [{ symbol: 'USDT', address: PINNED.token.address, decimals: 18 }],
    };
    edit(c);
    return { configurations: [{ chain: 'ethereum', chainId: 1, enabled: true }, c] };
  };
  const reason = (body: unknown, pins: TipPins = PINNED) => {
    const r = checkConfig(body, pins);
    return r.ok ? 'ok' : r.reason;
  };

  it('accepts AnomaPay settings only when they equal the pins', () => {
    expect(reason(config())).toBe('ok');
    expect(reason(config((c) => (c.transferLogicVerifyingKey = `0x${PINNED.chain.transferLogicVerifyingKey}`)))).toBe('ok');
    expect(reason(config((c) => (c.forwarderAddress = '0x000000000000000000000000000000000000dEaD')))).toBe('forwarder');
    expect(reason(config((c) => (c.transferLogicVerifyingKey = 'ab'.repeat(32))))).toBe('logic');
    expect(reason(config((c) => (c.tokens = [{ symbol: 'USDT', address: '0x000000000000000000000000000000000000dEaD', decimals: 18 }])))).toBe('token');
    expect(reason(config((c) => (c.tokens = [{ symbol: 'USDT', address: PINNED.token.address, decimals: 6 }])))).toBe('decimals');
    expect(reason(config((c) => (c.chainId = 97)))).toBe('chainId');
    expect(reason(config((c) => (c.enabled = false)))).toBe('disabled');
    expect(reason({ configurations: [] })).toBe('noChain');
    expect(reason({ message: 'service not available in your region' })).toBe('noChain');
  });

  it("come from Gnoma's own registry (Anoma's deployments.json) and labels", () => {
    expect(PINS.bsc.forwarder).toBe(REGISTRY_BSC.forwarder);
    expect(PINS.bsc.transferLogicVerifyingKey).toBe(REGISTRY_BSC.transferLogicVerifyingKey);
    for (const [symbol, t] of Object.entries(PINS.bsc.tokens)) {
      expect(REGISTRY_BSC.tokens[t.address!.toLowerCase()], symbol).toMatchObject({ symbol: symbol.toUpperCase(), decimals: t.decimals });
    }
  });

  it('refuses a token it has no pins for, and says "not enabled" while a pin is missing', () => {
    expect(pinsFor('ethereum:usdc')).toEqual({ ok: false, reason: 'unsupported' });
    expect(pinsFor('bsc:wbnb')).toEqual({ ok: false, reason: 'unsupported' });
    expect(pinsFor('constructor:x')).toEqual({ ok: false, reason: 'unsupported' });
    const saved = PINS.bsc.transferLogicVerifyingKey;
    PINS.bsc.transferLogicVerifyingKey = null;
    try {
      expect(pinsFor('bsc:usdt')).toEqual({ ok: false, reason: 'notEnabled' });
    } finally {
      PINS.bsc.transferLogicVerifyingKey = saved;
    }
  });
});

describe('the single-signature sequence (wallet.ts sendTip) and following a request (watchTip)', () => {
  const SIG = `0x${'ab'.repeat(65)}`;
  const memory = () => {
    const map = new Map<string, string>();
    const store: KeyValue = { getItem: (k) => map.get(k) ?? null, setItem: (k, v) => void map.set(k, v), removeItem: (k) => void map.delete(k) };
    return { map, store };
  };
  /** A fake EIP-1193 wallet: BNB Chain, one account; `onSign` decides what signing does. */
  const fakeWallet = (onSign: () => unknown, adapter: Record<string, string> = LIVE_ADAPTER): Eip1193 => ({
    request: async ({ method, params }) => {
      if (method === 'eth_requestAccounts') return [WALLET];
      if (method === 'eth_chainId') return '0x38';
      if (method === 'eth_call') return adapterAnswer(adapter, params);
      if (method === 'eth_signTypedData_v4') return onSign();
      throw new Error(`unexpected ${method}`);
    },
  });
  const tip = (finish = (_p: unknown) => '{"resources":[]}') => ({
    wallet: WALLET, network: 'bsc', units: UNITS, deadline: 2_000, nonce: new Uint8Array(32).fill(7), root: `0x${'12'.repeat(32)}`, finish,
  });
  const run = (w: Eip1193, store: KeyValue, submit: (n: string, b: string) => Promise<string>, t = tip()) =>
    sendTip({ w, store, now: () => 1_000, submit }, { pins: PINNED, token: 'bsc:usdt', tip: t });
  const outcome = async (p: Promise<unknown>) => {
    try {
      await p;
      return 'ok';
    } catch (e) {
      return e instanceof TipSendError ? `${e.signed ? 'signed' : 'unsigned'}:${e.inner instanceof WalletError ? e.inner.code : String(e.inner)}` : String(e);
    }
  };

  it('writes the lock before the wallet is asked to sign, and stores the request id after', async () => {
    const { map, store } = memory();
    let lockedWhenAsked = false;
    const w = fakeWallet(() => {
      lockedWhenAsked = readPending(store) !== null && pendingState(readPending(store), 1_000) === 'wait';
      return SIG;
    });
    let sent = '';
    const record = await run(w, store, async (network, body) => {
      sent = `${network} ${body}`;
      return 'req-1';
    });
    expect(lockedWhenAsked).toBe(true);
    expect(sent).toBe('bsc {"resources":[]}');
    expect(record.requestId).toBe('req-1');
    expect(record.nonce).toBe(BigInt(`0x${'07'.repeat(32)}`).toString());
    expect(JSON.parse(map.get(PENDING_KEY)!)).toMatchObject({ requestId: 'req-1', deadline: 2_000 });
    expect(pendingState(readPending(store), 1_000)).toBe('resume');
  });

  it('clears the lock when the wallet refuses to sign (no signature exists)', async () => {
    const { map, store } = memory();
    expect(await outcome(run(fakeWallet(() => Promise.reject({ code: 4001, message: 'User rejected' })), store, async () => 'x'))).toBe('unsigned:rejected');
    expect(map.has(PENDING_KEY)).toBe(false);
  });

  it('keeps the lock after a signature when sending fails, and says a signature exists', async () => {
    const { store } = memory();
    expect(await outcome(run(fakeWallet(() => SIG), store, () => Promise.reject(new WalletError('unreachable'))))).toBe('signed:unreachable');
    expect(pendingState(readPending(store), 1_000)).toBe('wait');
    // Still locked until the deadline (plus a minute) has passed.
    expect(pendingState(readPending(store), 2_030)).toBe('wait');
    expect(pendingState(readPending(store), 2_061)).toBe('free');
    // A check failing after the signature keeps it too.
    const second = memory();
    expect(await outcome(run(fakeWallet(() => SIG), second.store, async () => 'x', tip(() => {
      throw new TipCheckError('root');
    })))).toBe('signed:TipCheckError: wallet tip check failed: root');
    expect(pendingState(readPending(second.store), 1_000)).toBe('wait');
  });

  it('reads the Protocol Adapter again before the lock and the signature, and stops while it is paused', async () => {
    for (const adapter of [{ ...LIVE_ADAPTER, [PA_CALLS.paused]: TRUE }, { ...LIVE_ADAPTER, [PA_CALLS.riscZeroVerifierPaused]: TRUE }]) {
      const { map, store } = memory();
      let asked = false;
      expect(await outcome(run(fakeWallet(() => ((asked = true), SIG), adapter), store, async () => 'x'))).toBe('unsigned:paused');
      expect(asked).toBe(false);
      expect(map.has(PENDING_KEY)).toBe(false);
    }
    const { map, store } = memory();
    let asked = false;
    const { [PA_CALLS.riscZeroVerifierPaused]: _gone, ...unreadable } = LIVE_ADAPTER;
    expect(await outcome(run(fakeWallet(() => ((asked = true), SIG), unreadable), store, async () => 'x'))).toBe('unsigned:adapterUnreadable');
    expect(asked).toBe(false);
    expect(map.has(PENDING_KEY)).toBe(false);
  });

  it('refuses a second signature while one is pending, and leaves that lock alone', async () => {
    const { map, store } = memory();
    const first: PendingTip = { wallet: WALLET, chainId: 56, token: 'bsc:usdt', units: '1', nonce: '1', deadline: 1_500 };
    writePending(store, first);
    let asked = false;
    expect(await outcome(run(fakeWallet(() => ((asked = true), SIG)), store, async () => 'x'))).toBe('unsigned:locked');
    expect(asked).toBe(false);
    expect(JSON.parse(map.get(PENDING_KEY)!)).toEqual(first);
  });

  it('follows until a final status, and gives up as lost (not failed) once the deadline is well past or the request is gone', async () => {
    const signal = new AbortController().signal;
    const pause = async () => {};
    const answers = (list: unknown[]) => {
      let i = 0;
      return async () => {
        const a = list[Math.min(i++, list.length - 1)];
        if (a instanceof Error) throw a;
        return a;
      };
    };
    const seen: string[] = [];
    const hash = `0x${'cd'.repeat(32)}`;
    expect(await watchTip('r', { deadline: 2_000, now: () => 1_000, onStatus: (s) => seen.push(s), signal, pause, get: answers([{ status: 'proving', error: 'retrying' }, new WalletError('unreachable'), { status: 'completed', transactionHash: hash }]) }))
      .toEqual({ state: 'completed', txHash: hash });
    expect(seen).toEqual(['proving', 'unreachable']);
    expect(await watchTip('r', { deadline: 2_000, now: () => 1_000, onStatus: () => {}, signal, pause, get: answers([new WalletError('notFound')]) })).toEqual({ state: 'lost' });
    expect(await watchTip('r', { deadline: 2_000, now: () => 2_000 + WATCH_GRACE + 1, onStatus: () => {}, signal, pause, get: answers([{ status: 'proving' }]) })).toEqual({ state: 'lost' });
    await expect(watchTip('r', { deadline: 2_000, now: () => 1_000, onStatus: () => {}, signal, pause, get: answers([new WalletError('blocked')]) })).rejects.toThrow(WalletError);
    expect(watchGivesUp({ nowSeconds: 1_000, deadline: 2_000, notFound: 2 })).toBe(false);
    expect(watchGivesUp({ nowSeconds: 2_000 + WATCH_GRACE, deadline: 2_000, notFound: 0 })).toBe(false);
  });
});

describe('the Protocol Adapter pre-check (before the approval and the signature)', () => {
  const adapterWallet = (answers: Record<string, string>, calls: string[] = []): Eip1193 => ({
    request: async ({ method, params }) => {
      if (method !== 'eth_call') throw new Error(`unexpected ${method}`);
      calls.push((params as [{ data: string }])[0].data);
      return adapterAnswer(answers, params);
    },
  });

  it("calls the adapter's own view functions, by their real selectors", () => {
    expect(PA_CALLS.paused).toBe(toFunctionSelector('paused()'));
    expect(PA_CALLS.riscZeroVerifierPaused).toBe(toFunctionSelector('riscZeroVerifierPaused()'));
    expect(PA_CALLS.riscZeroVerifierSelector).toBe(toFunctionSelector('RISC_ZERO_VERIFIER_SELECTOR()'));
  });

  it("pins BNB Chain's V2 adapter from Gnoma's registry (Anoma's deployments.json)", () => {
    expect(PINS.bsc.protocolAdapter).toBe(REGISTRY_BSC.protocolAdapter);
    expect(PINS.bsc.protocolAdapter).toBe('0x96F77C57a9fD3C3bD9fa249dEd3D81335BFD053b');
    expect(PINNED.chain.protocolAdapter).toBe(PINS.bsc.protocolAdapter);
    const missing = { ...PINS.bsc, protocolAdapter: null };
    const saved = PINS.bsc;
    PINS.bsc = missing;
    try {
      expect(pinsFor('bsc:usdt')).toEqual({ ok: false, reason: 'notEnabled' });
    } finally {
      PINS.bsc = saved;
    }
  });

  it('reads ABI bools and bytes4 strictly', () => {
    expect(readBool(FALSE)).toBe(false);
    expect(readBool(TRUE)).toBe(true);
    expect(readBool(`0x${'0'.repeat(63)}2`)).toBeNull();
    expect(readBool('0x0')).toBeNull();
    expect(readBool('0x')).toBeNull();
    expect(readBool(null)).toBeNull();
    expect(readBytes4(SELECTOR_WORD)).toBe('0x2f34b762');
    expect(readBytes4(`0xE71E6620${'0'.repeat(56)}`)).toBe('0xe71e6620');
    expect(readBytes4(FALSE)).toBeNull();
    expect(readBytes4(TRUE)).toBeNull();
    expect(readBytes4('0x2f34b762')).toBeNull();
  });

  it('goes ahead only when nothing is paused and every read is well formed (fail closed)', () => {
    const ok = { paused: FALSE, verifierPaused: FALSE, selector: SELECTOR_WORD };
    expect(adapterState(ok)).toEqual({ ok: true, selector: '0x2f34b762' });
    expect(adapterState({ ...ok, paused: TRUE })).toEqual({ ok: false, reason: 'paused' });
    expect(adapterState({ ...ok, verifierPaused: TRUE })).toEqual({ ok: false, reason: 'paused' });
    // A pause wins over an unreadable answer: it is the more certain reason.
    expect(adapterState({ paused: TRUE, verifierPaused: null, selector: null })).toEqual({ ok: false, reason: 'paused' });
    expect(adapterState({ ...ok, paused: null })).toEqual({ ok: false, reason: 'unreadable' });
    expect(adapterState({ ...ok, verifierPaused: '0x' })).toEqual({ ok: false, reason: 'unreadable' });
    expect(adapterState({ ...ok, selector: FALSE })).toEqual({ ok: false, reason: 'unreadable' });
  });

  it('reads the pinned adapter through the wallet and throws before anything is approved or signed', async () => {
    const adapter = PINS.bsc.protocolAdapter!;
    const calls: string[] = [];
    expect(await readAdapter(adapterWallet(LIVE_ADAPTER, calls), adapter)).toEqual({ ok: true, selector: '0x2f34b762' });
    expect(calls.sort()).toEqual(Object.values(PA_CALLS).sort());
    await expect(assertAdapterLive(adapterWallet(LIVE_ADAPTER), adapter)).resolves.toBeUndefined();
    const code = (answers: Record<string, string>) => assertAdapterLive(adapterWallet(answers), adapter).then(() => 'ok', (e) => (e instanceof WalletError ? e.code : String(e)));
    expect(await code({ ...LIVE_ADAPTER, [PA_CALLS.paused]: TRUE })).toBe('paused');
    expect(await code({ ...LIVE_ADAPTER, [PA_CALLS.riscZeroVerifierPaused]: TRUE })).toBe('paused');
    // The router no longer knows the selector: riscZeroVerifierPaused() reverts. Never read as "not paused".
    const { [PA_CALLS.riscZeroVerifierPaused]: _r, ...reverts } = LIVE_ADAPTER;
    expect(await code(reverts)).toBe('adapterUnreadable');
    expect(await code({ ...LIVE_ADAPTER, [PA_CALLS.paused]: '0x' })).toBe('adapterUnreadable');
    expect(await code({})).toBe('adapterUnreadable');
    const offline: Eip1193 = { request: async () => Promise.reject(new Error('network down')) };
    expect(await assertAdapterLive(offline, adapter).catch((e) => e.code)).toBe('adapterUnreadable');
    expect(await readAdapter(adapterWallet(LIVE_ADAPTER), 'not an address')).toEqual({ ok: false, reason: 'unreadable' });
  });

  it("checks AnomaPay's protocol adapter against the pin when AnomaPay names one", () => {
    const body = (adapter?: string) => ({
      configurations: [{
        chain: 'bsc', chainId: 56, enabled: true, testnet: false, ...(adapter === undefined ? {} : { protocolAdapterAddress: adapter }),
        forwarderAddress: PINNED.chain.forwarder, transferLogicVerifyingKey: PINNED.chain.transferLogicVerifyingKey,
        tokens: [{ address: PINNED.token.address, decimals: 18 }],
      }],
    });
    expect(checkConfig(body(), PINNED).ok).toBe(true);
    expect(checkConfig(body(PINNED.chain.protocolAdapter.toLowerCase()), PINNED).ok).toBe(true);
    expect(checkConfig(body('0x3333333333333333333333333333333333333333'), PINNED)).toEqual({ ok: false, reason: 'adapter' });
    expect(checkConfig(body(''), PINNED)).toEqual({ ok: false, reason: 'adapter' });
  });

  it("words AnomaPay's settlement-refused errors as a pause", () => {
    expect(toFunctionSelector('RiscZeroVerifierSelectorMismatch(bytes4,bytes4)')).toBe('0x78a2221c');
    expect(toFunctionSelector('RiscZeroVerifierPaused()')).toBe('0x25ae6eaa');
    expect(toFunctionSelector('EnforcedPause()')).toBe('0xd93c0665');
    for (const m of [
      'refused: 500 execution reverted: RiscZeroVerifierSelectorMismatch(0xe71e6620, 0x2f34b762)',
      'Transaction failed: custom error 0x78a2221c',
      'verifier selector mismatch',
      'RiscZeroVerifierPaused()',
      'the verifier is paused',
      'EnforcedPause',
    ]) expect(settlementPaused(m), m).toBe(true);
    for (const m of ['proof generation failed', 'The transaction was rejected by address screening.', '', undefined, 42]) expect(settlementPaused(m), String(m)).toBe(false);
  });

  it('says the pause plainly in every language, and never names the verifier, its version or a vulnerability', async () => {
    const keys = ['cof.w.why.paused', 'cof.w.why.adapterUnreadable', 'cof.w.err.paused', 'cof.w.err.adapterUnreadable', 'cof.w.failedPaused'];
    const en = (await import('../src/i18n/messages/en/coffee')).coffee as Record<string, string>;
    expect(en['cof.w.err.paused']).toBe('Anoma is upgrading its settlement contract, so payments are paused. Nothing was approved or signed. Try again later, or pay with AnomaPay above.');
    for (const lang of ['en', 'zh', 'ko', 'vi']) {
      const m = ((await import(`../src/i18n/messages/${lang}/coffee.ts`)) as { coffee: Record<string, string> }).coffee;
      for (const k of keys) {
        expect(m[k], `${lang} ${k}`).toBeTruthy();
        expect(m[k], `${lang} ${k}`).not.toMatch(/risc|zero|3\.1|3\.2|vulnerab|exploit|forg|selector|verifier|security|advisory|GHSA/i);
      }
    }
  });
});
