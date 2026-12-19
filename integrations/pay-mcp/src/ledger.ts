/**
 * The ledger: one JSON file in the person's config directory listing every tip this server
 * prepared, and which of them the person said they paid. The caps are counted from it, so it is
 * read and written with care:
 *
 * - one writer at a time, across processes too (two MCP clients may each run a copy):
 *   a lock file taken with O_EXCL around every read-check-write, so two prepares racing for the
 *   last of the day's allowance cannot both get it. The lock carries its taker's own token: a writer
 *   that stalled (the laptop slept) and had its lock taken as stale finds another token there, writes
 *   nothing and leaves that lock alone;
 * - written whole to a temporary file and renamed over the old one, so a crash leaves either the
 *   old ledger or the new one, never half of one;
 * - a file that cannot be read back exactly (not JSON, an unknown version, an entry with a field
 *   missing or changed) stops everything that spends: with no trusted record of the last 24 hours
 *   the honest answer is "I do not know what is left". The file is never overwritten or repaired
 *   here; the person moves it aside.
 *
 * Only this machine ever holds it (mode 0600, directory 0700). It names recipients and amounts and
 * nothing that can move money: no key, no signature, no link that pays without a person.
 */
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, renameSync, statSync, unlinkSync, writeFileSync, writeSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { join } from 'node:path';
import { isPayAddress, TOKEN_ID } from '../../../shared/anomapay';
import { toUnits } from './policy';
import { AGENT_REASON_MAX, checkAgentText, TIP_ENS_NAME, TIP_REF } from '../../../shared/agenttip';

export const DAY_MS = 24 * 60 * 60 * 1000;
export const LEDGER_FILE = 'ledger.json';
const LOCK_FILE = 'ledger.lock';
/** A lock older than this was left by a process that died; a write takes milliseconds. */
const STALE_LOCK_MS = 30_000;
const LOCK_TRIES = 150;
const LOCK_WAIT_MS = 20;

export type Status = 'prepared' | 'confirmed' | 'cancelled';

export interface Entry {
  id: string;
  status: Status;
  /** the recipient's Pay Address, whole */
  to: string;
  /** the allowlist label it matched when prepared */
  label: string;
  token: string;
  /** whole tokens, as asked */
  amount: string;
  memo?: string;
  /** Unix milliseconds */
  preparedAt: number;
  confirmedAt?: number;
  cancelledAt?: number;
  /** The tip request link's reference (8 base32 characters) and expiry (Unix milliseconds). Added in 0.2.0. */
  ref?: string;
  expiresAt?: number;
  /** what the link says the tip is for (it goes into the link, unlike memo) */
  reason?: string;
  /** the pinned ENS name the agent named the recipient by: the link is then the ENS kind */
  ens?: string;
  /** AnomaPay's request id, from the reply line the person pasted to confirm */
  requestId?: string;
}

export class LedgerError extends Error {
  constructor(public code: 'corrupt' | 'busy' | 'io', message: string) {
    super(message);
    this.name = 'LedgerError';
  }
}

const time = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v > 0;
const text = (v: unknown, max: number): v is string => typeof v === 'string' && v.length > 0 && v.length <= max;

/** An entry exactly as this server writes them, or null: one doubtful field makes the whole file doubtful. */
function checkEntry(v: unknown): Entry | null {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return null;
  const e = v as Record<string, unknown>;
  const known = ['id', 'status', 'to', 'label', 'token', 'amount', 'memo', 'preparedAt', 'confirmedAt', 'cancelledAt', 'ref', 'expiresAt', 'reason', 'ens', 'requestId'];
  if (Object.keys(e).some((k) => !known.includes(k))) return null;
  if (typeof e.id !== 'string' || !/^tip_[0-9a-f]{16}$/.test(e.id)) return null;
  if (e.status !== 'prepared' && e.status !== 'confirmed' && e.status !== 'cancelled') return null;
  if (typeof e.to !== 'string' || !isPayAddress(e.to) || e.to !== e.to.trim()) return null;
  if (!text(e.label, 200) || typeof e.token !== 'string' || !TOKEN_ID.test(e.token) || toUnits(e.amount) === null) return null;
  if (e.memo !== undefined && !text(e.memo, 500)) return null;
  if (!time(e.preparedAt)) return null;
  if ((e.status === 'confirmed') !== (e.confirmedAt !== undefined) || (e.confirmedAt !== undefined && !time(e.confirmedAt))) return null;
  if ((e.status === 'cancelled') !== (e.cancelledAt !== undefined) || (e.cancelledAt !== undefined && !time(e.cancelledAt))) return null;
  if ((e.ref === undefined) !== (e.expiresAt === undefined) || (e.ref !== undefined && (typeof e.ref !== 'string' || !TIP_REF.test(e.ref) || !time(e.expiresAt)))) return null;
  if (e.reason !== undefined && (!text(e.reason, 200) || checkAgentText(e.reason, AGENT_REASON_MAX) !== e.reason)) return null;
  if (e.ens !== undefined && (typeof e.ens !== 'string' || !TIP_ENS_NAME.test(e.ens))) return null;
  if (e.requestId !== undefined && (typeof e.requestId !== 'string' || !/^[A-Za-z0-9_-]{4,128}$/.test(e.requestId))) return null;
  return e as unknown as Entry;
}

/** The entries in a ledger file's text. Throws LedgerError('corrupt') on anything else. */
export function parseLedger(body: string, path = LEDGER_FILE): Entry[] {
  const corrupt = (why: string) => new LedgerError('corrupt', `The ledger at ${path} cannot be trusted (${why}), so what was prepared in the last 24 hours is unknown and nothing more will be prepared. Nothing was changed. Ask the person to look at the file, move it aside (for example to ledger.broken.json) and start again; a new, empty ledger is then created.`);
  let data: unknown;
  try {
    data = JSON.parse(body);
  } catch {
    throw corrupt('it is not JSON');
  }
  const d = data as { version?: unknown; entries?: unknown } | null;
  if (!d || typeof d !== 'object' || d.version !== 1 || !Array.isArray(d.entries)) throw corrupt('it is not a version 1 ledger');
  const seen = new Set<string>();
  return d.entries.map((raw, i) => {
    const e = checkEntry(raw);
    if (!e || seen.has(e.id)) throw corrupt(`entry ${i + 1} is not one this server wrote`);
    seen.add(e.id);
    return e;
  });
}

/**
 * Does this tip count against the cap at `now`? Prepared or confirmed inside the last 24 hours.
 * A cancelled one counts as well: its link was handed over and cannot be recalled, so if cancelling
 * gave the amount back, prepare-cancel-prepare would hand out any number of links under one cap.
 */
export function counts(e: Entry, now: number): boolean {
  // A time in the future (the clock was set back) counts too: when in doubt, less is left.
  return now - e.preparedAt < DAY_MS || (e.confirmedAt !== undefined && now - e.confirmedAt < DAY_MS);
}

/** What counts against the daily cap at `now`, in units, and when the oldest of it stops counting. */
export function spent(entries: Entry[], now: number): { units: bigint; freesAt: number | null } {
  let units = 0n;
  let freesAt: number | null = null;
  for (const e of entries) {
    if (!counts(e, now)) continue;
    units += toUnits(e.amount) ?? 0n;
    const until = Math.max(e.preparedAt, e.confirmedAt ?? 0) + DAY_MS;
    if (freesAt === null || until < freesAt) freesAt = until;
  }
  return { units, freesAt };
}

export const newId = (): string => `tip_${randomBytes(8).toString('hex')}`;

/** The date `prune --before` names (YYYY-MM-DD, read as UTC midnight, or a full ISO time in UTC), or null. */
export function pruneBefore(argv: string[]): number | null {
  const i = argv.indexOf('--before');
  const v = i >= 0 ? argv[i + 1] : undefined;
  if (!v || !/^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}(:\d{2}(\.\d{1,3})?)?Z)?$/.test(v)) return null;
  const t = Date.parse(v);
  return Number.isFinite(t) ? t : null;
}

/** When an entry last changed: confirmed or cancelled, else prepared. */
const lastTime = (e: Entry) => Math.max(e.preparedAt, e.confirmedAt ?? 0, e.cancelledAt ?? 0);

/**
 * Which entries `prune` may remove: confirmed or cancelled before `before`, and no longer counting
 * against the cap at `now`. An entry that still counts stays whatever its date, so pruning never
 * gives back any of today's allowance; a prepared one stays until the person confirms or cancels it.
 */
export const prunable = (e: Entry, before: number, now: number): boolean => e.status !== 'prepared' && lastTime(e) < before && !counts(e, now);

/** Blocks this thread for a few milliseconds: the ledger is tiny and every step on it is synchronous. */
const pause = (ms: number) => void Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

export class Ledger {
  readonly path: string;
  private readonly lock: string;

  constructor(readonly dir: string, private readonly clock: () => number = Date.now) {
    this.path = join(dir, LEDGER_FILE);
    this.lock = join(dir, LOCK_FILE);
  }

  now(): number {
    return this.clock();
  }

  /** Every entry, oldest first. A ledger that does not exist yet is an empty one. */
  read(): Entry[] {
    let body: string;
    try {
      body = readFileSync(this.path, 'utf8');
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === 'ENOENT') return [];
      throw new LedgerError('io', `The ledger at ${this.path} could not be read (${(e as NodeJS.ErrnoException).code ?? 'error'}).`);
    }
    return parseLedger(body, this.path);
  }

  /**
   * One read-check-write with the lock held. `change` gets the entries as they are on disk and
   * returns the entries to store (or null to store nothing) with its own answer. Synchronous from
   * the lock to the rename, so nothing else in this process runs in between either.
   */
  update<T>(change: (entries: Entry[], now: number) => { entries: Entry[] | null; result: T }): T {
    try {
      mkdirSync(this.dir, { recursive: true, mode: 0o700 });
    } catch (e) {
      throw new LedgerError('io', `The folder ${this.dir} could not be created (${(e as NodeJS.ErrnoException).code ?? 'error'}).`);
    }
    const token = this.take();
    try {
      const { entries, result } = change(this.read(), this.clock());
      if (entries) {
        const tmp = `${this.path}.${process.pid}.${randomBytes(4).toString('hex')}.tmp`;
        writeFileSync(tmp, `${JSON.stringify({ version: 1, entries }, null, 2)}\n`, { mode: 0o600, flag: 'wx' });
        // Still ours? If this process stalled past STALE_LOCK_MS another copy took the lock and may have
        // written since our read; renaming now would drop its entry and undercount the cap.
        if (!this.holds(token)) {
          try {
            unlinkSync(tmp);
          } catch {
            // nothing to clean up
          }
          throw new LedgerError('busy', 'Another copy of this server took over the ledger while this one was paused. Nothing was written; try again.');
        }
        renameSync(tmp, this.path);
      }
      return result;
    } finally {
      // Only our own lock: one that now carries another token belongs to a live writer.
      if (this.holds(token)) {
        try {
          unlinkSync(this.lock);
        } catch {
          // already gone
        }
      }
    }
  }

  /** Removes what prunable allows (recipient, memo, reason, reference and request id go with it). Returns how many. */
  prune(before: number): { removed: number; kept: number } {
    return this.update((entries, now) => {
      const kept = entries.filter((e) => !prunable(e, before, now));
      return { entries: kept.length === entries.length ? null : kept, result: { removed: entries.length - kept.length, kept: kept.length } };
    });
  }

  private holds(token: string): boolean {
    try {
      return readFileSync(this.lock, 'utf8') === token;
    } catch {
      return false;
    }
  }

  /** Takes the lock and returns the token written into it. */
  private take(): string {
    const token = randomBytes(16).toString('hex');
    for (let i = 0; i < LOCK_TRIES; i++) {
      try {
        const fd = openSync(this.lock, 'wx', 0o600);
        try {
          writeSync(fd, token);
        } finally {
          closeSync(fd);
        }
        return token;
      } catch (e) {
        if ((e as NodeJS.ErrnoException).code !== 'EEXIST') throw new LedgerError('io', `The ledger's lock in ${this.dir} could not be taken (${(e as NodeJS.ErrnoException).code ?? 'error'}).`);
      }
      try {
        if (existsSync(this.lock) && Date.now() - statSync(this.lock).mtimeMs > STALE_LOCK_MS) unlinkSync(this.lock);
      } catch {
        // someone else removed it first. (Two copies clearing the same dead lock at the same instant could
        // in theory let one remove the other's fresh lock; it takes a crashed writer first, and the
        // per-payment cap and the allowlist do not depend on the lock.)
      }
      pause(LOCK_WAIT_MS);
    }
    throw new LedgerError('busy', 'Another copy of this server is writing the ledger. Nothing was prepared; try again in a moment.');
  }
}
