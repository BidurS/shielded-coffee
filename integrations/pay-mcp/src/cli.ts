#!/usr/bin/env node
/**
 * `gnoma-pay-mcp`: the server on stdin and stdout, for an MCP client (a desktop app or an editor)
 * to start. Its settings are environment variables the client's config sets (README.md).
 * `gnoma-pay-mcp --check` prints the limits as read, for a person setting it up, and exits.
 * `gnoma-pay-mcp prune --before <date>` removes old confirmed and cancelled tips from the ledger
 * (a command for the person, never an MCP tool: an agent cannot erase the record).
 * `gnoma-pay-mcp pair [--new]` makes this server's pairing key (agentkey.ts) if it has none and prints
 * the pair link and the key's fingerprint, for the person to open in their own browser. Also a
 * command only: no tool makes, shows or replaces the key.
 */
import { loadAgentKey, makeAgentKey, type AgentKey } from './agentkey';
import { Ledger, LedgerError, pruneBefore } from './ledger';
import { readPolicy } from './policy';
import { serve } from './server';
import { makeTools } from './tools';

const policy = readPolicy(process.env);
const ledger = new Ledger(policy.home);
const args = process.argv.slice(2);
const agentKey = args[0] === 'pair' ? null : loadAgentKey(policy.home);
if (agentKey === 'unreadable') process.stderr.write(`gnoma-pay-mcp: ${policy.home}/agent-key.json is not a pairing key this server wrote; tip request links go out unsigned. Run gnoma-pay-mcp pair --new for a fresh one.\n`);
const tools = makeTools(policy, ledger, agentKey && agentKey !== 'unreadable' ? agentKey.sign : undefined);

const pairText = (key: AgentKey, fresh: boolean) => [
  fresh ? 'Made a new pairing key for this server.' : 'This server already has a pairing key.',
  '',
  'Open this link in your own browser, check the fingerprint, and type a name for this agent:',
  `  ${key.links.web}`,
  `  ${key.links.ipfs}   (the IPFS copy)`,
  '',
  `Key fingerprint: ${key.fingerprint.head} … ${key.fingerprint.tail}`,
  '',
  'Tip request links this server makes will then show "A link from an agent you paired" in that browser.',
  'Restart your MCP client so the running server signs with this key. Pairing proves a link came from this',
  'computer; it does not stop an agent with shell access here, and you still check the fingerprint and approve.',
  '',
].join('\n');

if (args[0] === 'pair') {
  const fresh = args.includes('--new');
  if (args.slice(1).some((a) => a !== '--new')) {
    process.stderr.write('Usage: gnoma-pay-mcp pair [--new]\n');
    process.exit(2);
  }
  try {
    const existing = fresh ? null : loadAgentKey(policy.home);
    if (existing === 'unreadable') {
      process.stderr.write(`${policy.home}/agent-key.json is not a pairing key this server wrote. Run gnoma-pay-mcp pair --new to replace it.\n`);
      process.exit(1);
    }
    const key = existing ?? makeAgentKey(policy.home, fresh);
    process.stdout.write(pairText(key, !existing));
    if (fresh) process.stdout.write('Browsers paired with the old key now read this server\'s links as unverified: remove the old entry there and pair again.\n');
  } catch (e) {
    process.stderr.write(`The pairing key could not be written (${(e as NodeJS.ErrnoException).code ?? 'error'}).\n`);
    process.exit(1);
  }
} else if (args.includes('--check')) {
  process.stdout.write(`${JSON.stringify(tools.find((t) => t.name === 'policy')!.run({}), null, 2)}\n`);
  process.exit(policy.problems.length ? 1 : 0);
} else if (args[0] === 'prune') {
  const before = pruneBefore(args);
  if (before === null) {
    process.stderr.write('Usage: gnoma-pay-mcp prune --before YYYY-MM-DD\n');
    process.exit(2);
  }
  try {
    const r = ledger.prune(before);
    process.stdout.write(`Removed ${r.removed} confirmed or cancelled tip(s) last changed before ${new Date(before).toISOString().slice(0, 10)}; ${r.kept} kept (tips still counting against today's cap always stay).\n`);
  } catch (e) {
    process.stderr.write(`${e instanceof LedgerError ? e.message : 'The ledger could not be pruned.'}\n`);
    process.exit(1);
  }
} else {
  await serve(tools, process.stdin, process.stdout);
}
