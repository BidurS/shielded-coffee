# gnoma-pay-mcp

A local [Model Context Protocol](https://modelcontextprotocol.io) server that lets an AI agent
**prepare** private tips through [AnomaPay](https://anomapay.app), inside limits you set. It is
part of Shielded Coffee on [Gnoma Explorer](https://exploreanoma.com/labs/coffee).

The agent can get a tip ready: the right recipient, an amount under your caps, a link with
everything filled in. It cannot pay. You open the link (a *tip request link*: the creator's tip
page with that one amount locked, the recipient's fingerprint and an expiry 24 hours ahead),
compare the fingerprint, and approve in AnomaPay or with your own wallet. Who paid whom, and how much, stays private in
AnomaPay's shielded pool.

- **A cap per tip** and **a cap per 24 hours**, counted exactly (no floating point).
- **An allowlist of recipients**, by Pay Address, by its fingerprint (first and last 10 characters),
  or by an ENS name you pin to a whole Pay Address.
- **A ledger on your machine** of everything prepared, confirmed or cancelled.
- **Dry run by default**: until you turn it on, `prepare_tip` only says what it would do, and no
  tool hands over a link.
- **No dependencies, no network calls, no wallet keys.** It never reads a wallet's private key or a
  seed from anywhere, and nothing in it can sign a payment or send one. The one key it can hold is
  its own optional pairing key, which signs tip request links and nothing else (see Pairing).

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

Node 22 or newer.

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
| `GNOMA_PAY_ALLOW` | empty: nobody | Recipients, separated by commas or new lines: `label=<Pay Address>`, `label=<first 10>...<last 10>` or `label=<name>.eth@<Pay Address>`. With the whole address, the agent can name the recipient by label; with a pinned name, by the name too. An ENS name with only a fingerprint, or alone, is refused: whoever controls a name can point it anywhere. |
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
| `check_recipient` | no | Is this a well-formed Pay Address (or a tip link, or a pinned name), what is its fingerprint, is it on the allowlist. |
| `prepare_tip` | ledger | Checks recipient, token and amount against your limits, records the tip, returns the tip request link (`request.link`), its reference and expiry, and the AnomaPay payment link. Takes a Pay Address, a label, a tip link (`/coffee#…`; the label is always your allowlist's, never the name in the link) or a pinned `name.eth`. A short code (`/c/…`) is refused: reading it would need Gnoma's server. `reason` (optional, at most 80 characters, no links or numbers) goes into the link, folded away on the page; `memo` stays in the ledger. In a dry run: the checks only. |
| `list_tips` | no | The ledger, newest first. A prepared tip comes with its link again only while your limits as they are now still allow it; otherwise `linkWithheld` says why. |
| `confirm_tip` | ledger | Records that you said you paid. Takes the page's reply line (`Done: K7Q2-9MZD <request id>`) as `reply`: its reference must be this tip's, and the request id is kept. Only the format is checked. Works in a dry run too, on a tip prepared earlier. |
| `cancel_tip` | ledger | Records that a prepared tip will not be paid. Works in a dry run too. |

A refusal comes back as a tool error with a reason the agent can pass on: `not_allowed`,
`over_per_payment`, `over_daily_cap`, `token_not_allowed`, `bad_address`, `bad_amount`,
`bad_link`, `short_code`, `bad_reason`, `bad_reply`, `misconfigured`, `ledger_corrupt`, `ledger_busy`.

### The tip request link

The page it opens leads with "This link says an AI agent made it. Anyone can make such a link."
It shows the amount (locked), the recipient's fingerprint, the name as the link gives it and the
expiry, and folds the reason away as the link's words. The page pays only an address whose hash is
in the link, so an edited or corrupted link, or a pinned ENS name that now points elsewhere, is
refused. The first time your browser pays a recipient, and when it already paid the same request,
it asks you to confirm once more. After 24 hours the link opens the creator's normal tip page.
After a wallet payment the page shows `Done: <reference> <request id>`: paste it to your agent.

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

## Pairing (optional)

Anyone can make a tip request link, so by default the tip page says only "This link says an AI agent
made it". Pairing lets your own browser tell your agent's links apart:

```sh
node integrations/pay-mcp/dist/integrations/pay-mcp/src/cli.js pair
```

makes an ECDSA P-256 key in `agent-key.json` in the folder above (mode 0600; it is never printed),
and prints a link `https://exploreanoma.com/coffee/pair#<public key>` with the key's fingerprint.
Open the link in your own browser, check the fingerprint matches, type a name for this agent and
press Pair, then restart your MCP client. From then on the links `prepare_tip` and `list_tips` hand
over are signed (`request.signed: true`), and that browser shows "A link from an agent you paired
on <date>: <your name>".

- **The name is yours.** The pair link carries the key only; the page never takes a name from it.
- **Pair only a link your own terminal just printed.** Someone who sends you their own pair link
  and gets you to pair it can make links that look paired in that browser. Each browser keeps at
  most 3 paired agents, and every tip request page lists them with a remove button.
- **Nothing else changes.** A paired link still shows the recipient's fingerprint, the fixed
  amount and, the first time a browser pays a recipient, the extra confirmation; you still approve
  every payment yourself.
- **What it does not stop.** An agent or program with shell access to this computer can read
  `agent-key.json` and sign anything. Pairing stops forged links from other people (in chat or
  email), not a compromised computer. The key holds no funds and cannot sign a payment.
- `pair` again prints the same link; `pair --new` replaces the key (re-pair your browsers, and
  remove the old entry there). Deleting `agent-key.json` turns signing off.

## The ledger

`ledger.json` in the folder above, readable only by you (mode 0600, folder 0700). It holds, per
tip: an id, the status, the recipient's Pay Address and label, token, amount, your memo, the
reason, the request reference and expiry, AnomaPay's request id once you pasted the reply line,
and the times. It holds no key, no signature and nothing that can move money. The memo stays in
this file; it is not sent with a payment.

**Privacy.** The ledger is a plain-text record of whom you tipped. Remove old entries with

```sh
node integrations/pay-mcp/dist/integrations/pay-mcp/src/cli.js prune --before 2027-01-01
```

which deletes confirmed and cancelled tips last changed before that date (their recipient, memo,
reason, reference and request id go with them). A tip that still counts against today's cap is
kept whatever its date, so pruning never gives allowance back; a prepared tip stays until you
confirm or cancel it. Your agent's chat also sends the recipient and amount to the model's
provider, like anything else you tell it. A version before 0.2.0 reads a ledger written by 0.2.0
as one it cannot trust and stops (it does not overwrite it).

If the file cannot be read back exactly as the server wrote it (cut short, edited by hand into
something else), the server stops preparing and says so, with the file's path. It does not repair
or overwrite it: with no trusted record of the last 24 hours, it does not know what is left. Look
at the file, move it aside, and a new one is started.

## What a session looks like

> **You:** Tip alice 3 USDT for the guide she wrote.
>
> **Agent** calls `policy`, then `prepare_tip { "to": "alice", "amount": "3", "memo": "the guide" }`
>
> **Agent:** Ready, nothing is paid yet. Open this link: `https://exploreanoma.com/coffee#Aw…`
> The recipient is **alice**, fingerprint `3XznF9dXov…A7CKo9aBSP`, 3 USDT, valid for 24 hours.
> Check the fingerprint against the one alice posted before you approve. 17 of today's 20 are left.
>
> **You:** Done: K7Q2-9MZD 6f1c…
>
> **Agent** calls `confirm_tip { "id": "tip_…", "reply": "Done: K7Q2-9MZD 6f1c…" }`.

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
