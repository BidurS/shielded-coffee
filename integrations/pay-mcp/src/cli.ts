#!/usr/bin/env node
/**
 * `gnoma-pay-mcp`: the server on stdin and stdout, for an MCP client (a desktop app or an editor)
 * to start. Its settings are environment variables the client's config sets (README.md).
 * `gnoma-pay-mcp --check` prints the limits as read, for a person setting it up, and exits.
 */
import { Ledger } from './ledger';
import { readPolicy } from './policy';
import { serve } from './server';
import { makeTools } from './tools';

const policy = readPolicy(process.env);
const tools = makeTools(policy, new Ledger(policy.home));

if (process.argv.includes('--check')) {
  process.stdout.write(`${JSON.stringify(tools.find((t) => t.name === 'policy')!.run({}), null, 2)}\n`);
  process.exit(policy.problems.length ? 1 : 0);
} else {
  await serve(tools, process.stdin, process.stdout);
}
