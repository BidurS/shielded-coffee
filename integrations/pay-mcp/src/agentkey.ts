/**
 * The pairing key (`gnoma-pay-mcp pair`): an ECDSA P-256 key
 * this package makes for itself, kept in GNOMA_PAY_HOME/agent-key.json (mode 0600, folder 0700).
 * It signs the tip request links prepare_tip and list_tips hand over, so a browser the person paired
 * with it (/coffee/pair#<public key>) can show "a link from an agent you paired".
 *
 * What it is not: a wallet key. It holds no funds, can't sign a payment or any wallet message, and
 * nothing in this package signs anything but a tip request link with it. Losing it only lets someone
 * make links that look paired; the tip page still shows the fingerprint, the locked amount and the
 * "first time paying this recipient" tick, and the person still signs any payment themselves.
 * An agent with shell access to this computer can read it (README.md, "Pairing").
 *
 * It is made here, never imported, and never printed: `pair` prints only the public key (in the pair
 * link) and its fingerprint.
 */
import { createPrivateKey, generateKeyPairSync, randomBytes, sign, type JsonWebKey, type KeyObject } from 'node:crypto';
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pairKeyFingerprint, pairLinks, PAIR_KEY_BYTES, TIP_SIG_BYTES, type TipSigner } from '../../../shared/agenttip';

export const AGENT_KEY_FILE = 'agent-key.json';

export interface AgentKey {
  /** the 65 public key bytes the pair link carries */
  publicKey: Uint8Array;
  fingerprint: { head: string; tail: string };
  links: { web: string; ipfs: string };
  sign: TipSigner;
}

const fromB64 = (s: unknown): Buffer | null => (typeof s === 'string' && /^[A-Za-z0-9_-]{43}$/.test(s) ? Buffer.from(s, 'base64url') : null);

function wrap(key: KeyObject): AgentKey {
  const jwk = key.export({ format: 'jwk' });
  const x = fromB64(jwk.x);
  const y = fromB64(jwk.y);
  if (jwk.crv !== 'P-256' || !x || !y || x.length !== 32 || y.length !== 32) throw new Error('not a P-256 key');
  const publicKey = new Uint8Array(PAIR_KEY_BYTES);
  publicKey[0] = 4;
  publicKey.set(x, 1);
  publicKey.set(y, 33);
  return {
    publicKey,
    fingerprint: pairKeyFingerprint(publicKey),
    links: pairLinks(publicKey),
    sign: (signed) => {
      const sig = new Uint8Array(sign('sha256', signed, { key, dsaEncoding: 'ieee-p1363' }));
      if (sig.length !== TIP_SIG_BYTES) throw new Error('unexpected signature length');
      return sig;
    },
  };
}

/**
 * The key in `home`, if `pair` made one: null when there is none, 'unreadable' when the file is there
 * but is not a key this package wrote (links then go out unsigned; `pair --new` makes a fresh one).
 */
export function loadAgentKey(home: string): AgentKey | null | 'unreadable' {
  let text: string;
  try {
    text = readFileSync(join(home, AGENT_KEY_FILE), 'utf8');
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === 'ENOENT' ? null : 'unreadable';
  }
  try {
    const stored = JSON.parse(text) as { version?: unknown; jwk?: unknown };
    if (stored.version !== 1 || !stored.jwk || typeof stored.jwk !== 'object') return 'unreadable';
    const key = createPrivateKey({ key: stored.jwk as JsonWebKey, format: 'jwk' });
    if (key.asymmetricKeyType !== 'ec') return 'unreadable';
    return wrap(key);
  } catch {
    return 'unreadable';
  }
}

/**
 * A fresh key in `home`. Refuses to replace one unless `replace` (`pair --new`): every browser paired
 * with the old key then reads this package's links as unverified until it is paired again.
 */
export function makeAgentKey(home: string, replace = false): AgentKey {
  mkdirSync(home, { recursive: true, mode: 0o700 });
  const { privateKey: key } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const body = `${JSON.stringify({ version: 1, createdAt: new Date().toISOString(), jwk: key.export({ format: 'jwk' }) }, null, 2)}\n`;
  const path = join(home, AGENT_KEY_FILE);
  if (replace) {
    const tmp = `${path}.${process.pid}.${randomBytes(4).toString('hex')}.tmp`;
    writeFileSync(tmp, body, { mode: 0o600, flag: 'wx' });
    renameSync(tmp, path);
  } else {
    writeFileSync(path, body, { mode: 0o600, flag: 'wx' });
  }
  return wrap(key);
}
