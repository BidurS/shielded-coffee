# Integrations

Shielded Coffee also reaches people where they already are. All three hand a person a link to a
tip page or to AnomaPay's own payment request; none of them can move money.

| Folder | What it is | Status |
| --- | --- | --- |
| [`telegram-bot/`](telegram-bot/) | `/tip` and `/setpay` on [@Exploreanomabot](https://t.me/Exploreanomabot) | live; reference code (runs inside the Gnoma Worker) |
| [`hosted-mcp/`](hosted-mcp/) | three `anomapay_*` tools on `https://exploreanoma.com/mcp` for any AI agent | live; the tool code, tested here |
| [`pay-mcp/`](pay-mcp/) | `gnoma-pay-mcp`, a local MCP server: an agent prepares tips under a per-tip cap, a daily cap and an allowlist; a person approves in AnomaPay | complete and tested here; not on npm yet |
