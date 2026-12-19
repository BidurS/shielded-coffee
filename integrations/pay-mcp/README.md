# gnoma-pay-mcp

A local [Model Context Protocol](https://modelcontextprotocol.io) server that lets an AI agent
**prepare** private tips through [AnomaPay](https://anomapay.app), inside limits you set. It is
part of Shielded Coffee on [Gnoma Explorer](https://exploreanoma.com/labs/coffee).

The agent can get a tip ready: the right recipient, an amount under your caps, a link with
everything filled in. It cannot pay. You open the link, AnomaPay shows you the recipient, token
and amount, and you approve with your own wallet. Who paid whom, and how much, stays private in
AnomaPay's shielded pool.

- **A cap per tip** and **a cap per 24 hours**, counted exactly (no floating point).
- **An allowlist of recipients**, by Pay Address or by its fingerprint (first and last 10 characters).
- **A ledger on your machine** of everything prepared, confirmed or cancelled.
- **Dry run by default**: until you turn it on, `prepare_tip` only says what it would do, and no
  tool hands over a link.
- **No dependencies, no network calls, no keys.** It never reads a private key or a seed from
  anywhere, and nothing in it can sign or send.

> Not on npm yet. Until it is, build it from this repository (below).

## What it does not do

It is worth being exact about this, because it is a payments tool.

- **It does not pay, and has no "execute" mode.** An agent holding a signing key could pay with no
  person in the loop. The path that would do it, a direct Permit2 deposit to a Pay Address, is
  the wallet panel in this repository: it is live in beta on the site (BNB Chain only, at most 25
  tokens per tip), with a person signing each tip in their own wallet. It is left out of this
  server on purpose, because a tool that holds a signing key could pay with nobody approving it.
- **It cannot see whether you paid.** A shielded payment is invisible from outside. `confirm_tip`
  records your word; nothing checks it.
- **It cannot tell whether AnomaPay will accept a payment.** AnomaPay refuses some regions and
  screens addresses on its own servers. This server never calls AnomaPay, so it cannot know in
  advance, and it does nothing to get around either.
- **The limits bind this server's tools, not your whole computer.** They are read from the
  environment your MCP client starts the server with, and no tool can change them. An agent that
  can also edit files or run commands on your machine could edit that config; give such an agent
  the access you would give a person.
- **A fingerprint is not a full address.** An allowlist entry given as a fingerprint matches any
  address with those 10 + 10 characters. Making a look-alike is far beyond casual effort, but
  listing the whole Pay Address is exact, and comparing the address in AnomaPay before you approve
  is the check that counts.

## Set it up

Node 20 or newer.

```sh
# from the root of this repository (shielded-coffee)
npm ci
npm --prefix integrations/pay-mcp run build
```

The server is then `integrations/pay-mcp/dist/integrations/pay-mcp/src/cli.js`. Check your settings before giving it to an
agent (it prints the limits as it read them, and exits 1 if one is wrong):

```sh
GNOMA_PAY_ALLOW='alice=<her Pay Address>' node integrations/pay-mcp/dist/integrations/pay-mcp/src/cli.js --check
```

### Desktop MCP clients

Most desktop MCP clients read a JSON config with an `mcpServers` map (for example Cursor's
`.cursor/mcp.json`):

```json
{
  "mcpServers": {
    "gnoma-pay": {
      "command": "node",
      "args": ["/absolute/path/to/shielded-coffee/integrations/pay-mcp/dist/integrations/pay-mcp/src/cli.js"],
      "env": {
        "GNOMA_PAY_ALLOW": "alice=<her Pay Address>, bob=<first 10>...<last 10>",
        "GNOMA_PAY_MAX_PER_PAYMENT": "5",
        "GNOMA_PAY_MAX_PER_DAY": "20",
        "GNOMA_PAY_LIVE": "0"
      }
    }
  }
}
```

Restart the client. Leave `GNOMA_PAY_LIVE` at `0` for a first try; set it to `1` when you
want real links.

### Command-line MCP clients

Clients that register a stdio server from the command line take the same command, arguments and
environment variables:

```sh
GNOMA_PAY_ALLOW='alice=<her Pay Address>' GNOMA_PAY_MAX_PER_PAYMENT=5 GNOMA_PAY_MAX_PER_DAY=20 GNOMA_PAY_LIVE=0 \
  node /absolute/path/to/shielded-coffee/integrations/pay-mcp/dist/integrations/pay-mcp/src/cli.js
```

Once the package is on npm, `"command": "npx", "args": ["-y", "gnoma-pay-mcp"]` replaces the path.

## Settings

All of them are environment variables, read once when the server starts.

| Variable | Default | What |
|---|---|---|
| `GNOMA_PAY_ALLOW` | empty: nobody | Recipients, separated by commas or new lines: `label=<Pay Address>` or `label=<first 10>...<last 10>`. With the whole address, the agent can name the recipient by label. |
| `GNOMA_PAY_MAX_PER_PAYMENT` | `5` | The most one tip may be, in whole tokens. |
| `GNOMA_PAY_MAX_PER_DAY` | `20` | The most that may be prepared in any 24 hours, in whole tokens, all tokens added together. |
| `GNOMA_PAY_TOKENS` | `bsc:usdt,bsc:usdc` | Token ids a tip may be in, as AnomaPay names them. The first is the default. Because the caps add tokens together, list tokens of one value (dollar stablecoins). |
| `GNOMA_PAY_LIVE` | `0` (dry run) | `1` to record tips and hand back links. Anything else stays a dry run. |
| `GNOMA_PAY_HOME` | your config directory | Where the ledger is kept. Default: `$XDG_CONFIG_HOME/gnoma-pay-mcp` or `~/.config/gnoma-pay-mcp`; on Windows `%APPDATA%\gnoma-pay-mcp`. |

A setting that cannot be read (a cap that is not a number, an allowlist entry that is neither an
address nor a fingerprint) is reported by the `policy` tool and by `--check`, and **nothing is
prepared until it is fixed**. A typo never turns into "no limit".

## Tools

| Tool | Writes | What |
|---|---|---|
| `policy` | no | Your limits, what is left of today's cap, the recipients and tokens allowed, dry run or live. |
| `check_recipient` | no | Is this a well-formed Pay Address, what is its fingerprint, is it on the allowlist. |
| `prepare_tip` | ledger | Checks recipient, token and amount against your limits, records the tip, returns the AnomaPay payment link and the Shielded Coffee page. In a dry run: the checks only. |
| `list_tips` | no | The ledger, newest first. A prepared tip comes with its link again only while your limits as they are now still allow it; otherwise `linkWithheld` says why. |
| `confirm_tip` | ledger | Records that you said you paid. Works in a dry run too, on a tip prepared earlier. |
| `cancel_tip` | ledger | Records that a prepared tip will not be paid. Works in a dry run too. |

A refusal comes back as a tool error with a reason the agent can pass on: `not_allowed`,
`over_per_payment`, `over_daily_cap`, `token_not_allowed`, `bad_address`, `bad_amount`,
`misconfigured`, `ledger_corrupt`, `ledger_busy`.

### How the daily cap counts

- The window is the last 24 hours from each tip's own time, not a calendar day.
- A tip counts from the moment it is prepared: its link is in your hands and you may pay it.
- A tip you confirm later than that counts again for 24 hours from the confirmation.
- A cancelled tip keeps counting until 24 hours after it was prepared. Its link cannot be
  recalled, so if cancelling gave the amount back, an agent could prepare, cancel and prepare
  again without end.
- The same tip asked twice within ten minutes (a retry) is one entry, counted once.
- Several copies of the server (two MCP clients at once) share one ledger and one
  cap: a lock file makes every check-and-record a single step.

## The ledger

`ledger.json` in the folder above, readable only by you (mode 0600). It holds, per tip: an id, the
status, the recipient's Pay Address and label, token, amount, your memo and the times. It holds no
key, no signature and nothing that can move money. The memo stays in this file; it is not sent
with a payment.

If the file cannot be read back exactly as the server wrote it (cut short, edited by hand into
something else), the server stops preparing and says so, with the file's path. It does not repair
or overwrite it: with no trusted record of the last 24 hours, it does not know what is left. Look
at the file, move it aside, and a new one is started.

## What a session looks like

> **You:** Tip alice 3 USDT for the guide she wrote.
>
> **Agent** calls `policy`, then `prepare_tip { "to": "alice", "amount": "3", "memo": "the guide" }`
>
> **Agent:** Ready, nothing is paid yet. Open this link in AnomaPay: `https://anomapay.app/personal/pay/…`
> The recipient is **alice**, fingerprint `7Kp2Qm9XvR…Zt4Lw8nHcB`. Check that AnomaPay shows the
> same first and last characters before you approve. 17 of today's 20 are left.
>
> **You:** Done.
>
> **Agent** calls `confirm_tip`.

## Develop

From the repository root, with its dependencies installed:

```sh
npx vitest run tests/pay-mcp.test.ts   # or: npm --prefix integrations/pay-mcp test
npm --prefix integrations/pay-mcp run build
```

The tests cover the caps (the per-tip edge, the 24-hour window to the millisecond, many asks at
once, several processes racing for one ledger), the allowlist, a damaged ledger in many forms,
address checks, the links, and the protocol over stdio against a real child process. They use no
network: the package has no call to make.

The address and link formats are shared with the site (`shared/anomapay.ts`), so the link this
server builds is byte for byte the one the Shielded Coffee page builds. The hosted, stateless
counterpart is three tools on the explorer's own MCP server at `https://exploreanoma.com/mcp`:
`anomapay_verify_pay_address`, `anomapay_pay_request` and `anomapay_supported`.

## License

MIT
