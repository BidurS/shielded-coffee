/**
 * The one module that loads the AnomaPay SDK (and its arm-bindings WebAssembly). It is reached only
 * through a dynamic import() from the wallet panel, so neither ships with the tip page itself.
 *
 * It builds the deposit the way the SDK builds every transaction: a ResolvedParameters of
 * [EvmAddress consume (the wrap), AnomaAddress create (the creator)] through the SDK's own
 * PayloadBuilder, which derives the created resource's nonce from the wrap's nullifier. Nothing
 * here is hand-rolled but the action-tree root, which PayloadBuilder keeps private: it is the
 * tags in action order (the wrap's nullifier, then the creator's commitment), checked against
 * an ActionTree built from those two directly.
 *
 * No relative alias (@/, @shared/) on purpose: the repo-root tests import this file.
 */
import {
  ActionTree,
  calculateLabelRef,
  calculateValueRefFromUserAddress,
  decodePayAddress,
  deriveNonceFromNullifiers,
  Digest,
  initSdk,
  NullifierKey,
  PayloadBuilder,
  Resource,
  TransferLogic,
  type ConsumeIntent,
  type Parameters,
  type Permit2Data,
  type TokenRegistry,
} from '@anomaorg/anoma-app-sdk';
import { getAddress } from 'viem';
import { assertTipRequest, payKeys, TipCheckError, type CreatorRefs, type TipPins, type WireParameters } from '../../../shared/walletpay';

let ready: Promise<void> | null = null;
/** Loads the WebAssembly once. Its URL is the build's own /assets/ file (same origin). A failed load may be retried. */
export const loadSdk = () =>
  (ready ??= initSdk().catch((e: unknown) => {
    ready = null;
    throw e;
  }));

export const transferLogic = (pins: TipPins) => TransferLogic.init(pins.chain.transferLogicVerifyingKey);

const random32 = () => crypto.getRandomValues(new Uint8Array(32));
const hex0x = (h: string) => (h.startsWith('0x') ? h : `0x${h}`) as `0x${string}`;

export interface TipDraft {
  /** 0x + 64 hex: what the Permit2 signature binds */
  root: string;
  /** puts the signed permit in and returns the request, re-checked */
  finish(permit: Permit2Data): Parameters;
}

/**
 * The tip as one action. `payAddress` must be the page's own checked address (tipTarget), the one
 * whose fingerprint the supporter confirmed, and `refs` its creatorRefs (shared/walletpay.ts), computed
 * without the SDK: every request is checked against them. `wrapKey` and `wrapNonce` are for tests only; the page
 * passes neither, and both are then fresh random bytes that guard nothing once the action exists.
 */
export function draftTip(
  logic: TransferLogic,
  o: { pins: TipPins; payAddress: string; wallet: string; units: bigint; refs: CreatorRefs; wrapKey?: Uint8Array; wrapNonce?: Uint8Array },
): TipDraft {
  if (!payKeys(o.payAddress)) throw new TipCheckError('payAddress');
  const { pins } = o;
  const forwarder = hex0x(pins.chain.forwarder);
  const tokenAddress = hex0x(pins.token.address);
  // EIP-55, as AnomaPay's app sends senderWalletAddress (value_ref lowercases it, so the proof is the same).
  const wallet = getAddress(hex0x(o.wallet).toLowerCase());
  const token: TokenRegistry = { address: tokenAddress, decimals: pins.token.decimals, name: pins.token.symbol.toUpperCase(), symbol: pins.token.symbol.toUpperCase(), network: pins.chain.network, feeEnabled: false };
  const receiverPublicKeys = decodePayAddress(o.payAddress);

  // The wrap: an ephemeral resource worth the tip, valued at the wallet's address. Its nullifier key
  // is throwaway: the resource is consumed in this same action or never exists.
  const wrapKey = new NullifierKey(o.wrapKey ?? random32());
  const wrap = Resource.create(
    Digest.fromHex(logic.digest),
    calculateLabelRef(forwarder, tokenAddress),
    o.units,
    calculateValueRefFromUserAddress(wallet),
    true,
    Digest.fromBytes(o.wrapNonce ?? random32()),
    wrapKey.commit(),
  );
  // The creator's resource, from the Pay Address keys alone; its nonce is set by PayloadBuilder.
  const created = logic.createTransferResource({ forwarderAddress: forwarder, quantity: o.units, receiverPublicKeys, token: tokenAddress });

  const consume: ConsumeIntent = { type: 'EvmAddress', resource: wrap, nullifierKey: wrapKey, token, address: wallet, permit2Data: { nonce: '', deadline: 0, signature: '' } };
  const builder = new PayloadBuilder({
    intents: [{ consume }, { create: { resource: created, receiver: { type: 'AnomaAddress', userPublicKeys: receiverPublicKeys, token, quantity: o.units } } }],
  });

  // PayloadBuilder.tags(), in the same order: nullifiers of consumed, commitments of created.
  let i = 0;
  const tags = builder.intents.map((x) => ('consume' in x ? builder.nullifiers[i++] : x.create.resource.commitment()));
  const second = builder.intents[1];
  if (tags.length !== 2 || !('create' in second)) throw new TipCheckError('shape');
  const nullifier = builder.nullifiers[0];
  const commitment = second.create.resource.commitment();
  // The nonce PayloadBuilder set is the one AnomaPay's own deposit sets: deriveNonceFromNullifiers(0, [wrap nullifier]).
  if (second.create.resource.encode().nonce !== created.withNonce(deriveNonceFromNullifiers(0, [nullifier])).encode().nonce) throw new TipCheckError('nonce');
  const root = new ActionTree(tags).toWitness();
  if (root !== new ActionTree([nullifier, commitment]).toWitness()) throw new TipCheckError('root');

  const check = (params: Parameters) => assertTipRequest(params as unknown as WireParameters, { payAddress: o.payAddress, wallet, token: tokenAddress, units: o.units, refs: o.refs });
  check(builder.build());

  return {
    root,
    finish(permit) {
      consume.permit2Data = permit;
      const params = builder.build();
      check(params);
      // The intents did not move since the root was signed.
      let j = 0;
      const again = new ActionTree(builder.intents.map((x) => ('consume' in x ? builder.nullifiers[j++] : x.create.resource.commitment()))).toWitness();
      if (again !== root) throw new TipCheckError('root');
      return params;
    },
  };
}
