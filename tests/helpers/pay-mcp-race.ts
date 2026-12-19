/**
 * One contender in the ledger race of tests/pay-mcp.test.ts: its own process, asking for `tries`
 * tips of 1 token each against the ledger in GNOMA_PAY_HOME, and printing how many it got.
 */
import { Ledger, makeTools, readPolicy, Refused } from '../../integrations/pay-mcp/src/index';

const policy = readPolicy(process.env);
const prepare = makeTools(policy, new Ledger(policy.home)).find((t) => t.name === 'prepare_tip')!;
let got = 0;
const refused: string[] = [];
for (let i = 0; i < Number(process.argv[2] ?? 1); i++) {
  try {
    // A memo of its own, so no two asks are "the same tip asked twice".
    prepare.run({ to: 'creator', amount: '1', memo: `race ${process.pid} ${i}` });
    got++;
  } catch (e) {
    if (!(e instanceof Refused)) throw e;
    refused.push(e.code);
  }
}
process.stdout.write(JSON.stringify({ got, refused }));
