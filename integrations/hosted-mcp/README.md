# Hosted MCP tools: `anomapay_*`

Four tools on the Gnoma Explorer's public MCP server, `POST https://exploreanoma.com/mcp`
(Model Context Protocol, stateless Streamable HTTP, no key needed), that let any AI agent help with
a private payment without being able to make one:

| Tool | What it returns |
| --- | --- |
| `anomapay_verify_pay_address` | whether a string is a well-formed Pay Address (characters, length, CRC-32), and its fingerprint to compare in AnomaPay |
| `anomapay_pay_request` | the AnomaPay payment-request link (recipient, token, amount filled in) and the Shielded Coffee tip page, on exploreanoma.com and on gnoma.eth.limo |
| `anomapay_tip_request` | a tip request link: the creator's tip page (from a Pay Address, a tip link, an ENS name or a short code) with one amount locked, an expiry and the recipient pinned by a hash; a recipient from a name or code is marked `verified: false` |
| `anomapay_supported` | the tokens and formats a link can name, and what these tools cannot do |

They keep nothing, hold no secret and never call AnomaPay. Three are plain byte work;
`anomapay_tip_request` may make one ENS lookup (through the host's ENS route, under the same
per-address limit as the tip page's) and one read of a stored short code, which the host passes in
(`Deps`). A person opens the link and approves in AnomaPay or their own wallet. They cannot tell whether AnomaPay will accept a
payer or a recipient (AnomaPay screens addresses and refuses some regions on its own servers), and
they say so in every answer.

`anomapay-tools.ts` is the tool code as the server runs it, extracted from the explorer's MCP module
(the explorer's own tools are routes of its API and are not part of this repository). `callTool` returns
exactly what the server sends for a `tools/call`. Tested in `tests/hosted-mcp.test.ts`.

Try it (no key, read-only):

```sh
curl -s https://exploreanoma.com/mcp -H 'content-type: application/json' \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"anomapay_supported","arguments":{}}}'
```

For an agent that should prepare tips on a person's own machine, inside spending caps and an
allowlist, see `integrations/pay-mcp/`.
