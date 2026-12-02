# us-treasury-fiscal-data-mcp

Live U.S. national debt, average Treasury interest rates, official reporting exchange rates, monthly federal revenue and outlays, and Treasury securities auction results over Model Context Protocol (MCP). Finance teams, macro analysts, and FinTech engineers can pull direct data from `api.fiscaldata.treasury.gov` with zero API keys and zero sign-up. It works right out of the box.

## Hosted endpoint

Point any Streamable HTTP MCP client at the free hosted Cloudflare Worker endpoint.

```text
https://us-treasury-fiscal-data-mcp.lipmichal.workers.dev/mcp
```

## Available tools

| Tool | Purpose |
| --- | --- |
| `get_national_debt` | Fetch daily U.S. Debt to the Penny figures including debt held by the public, intragovernmental holdings, and total public debt outstanding |
| `get_treasury_interest_rates` | Query monthly average interest rates across marketable and non-marketable Treasury securities |
| `get_treasury_exchange_rates` | Look up official Treasury Reporting Rates of Exchange by country, currency, and date range |
| `get_federal_revenue_spending` | Retrieve Monthly Treasury Statement Table 1 gross receipts, gross outlays, and monthly deficit or surplus figures |
| `get_treasury_securities_auctions` | Inspect Treasury securities auction results by security type, term, CUSIP, or issue date |

## Client configuration

Add the remote URL to Claude Desktop, Cursor, or VS Code MCP settings.

```json
{
  "mcpServers": {
    "us-treasury-fiscal-data": {
      "url": "https://us-treasury-fiscal-data-mcp.lipmichal.workers.dev/mcp"
    }
  }
}
```

## Run locally over stdio

You can also run the server locally on Node 20 or newer over stdio.

```bash
npm install
npm run build
npm start
```

## Compliance and reliability

Every upstream call to `api.fiscaldata.treasury.gov` includes a clear `User-Agent` header (`McpStamp-USTreasury/1.0 (hello@mcpstamp.com)`). Cloudflare edge caching applies only to HTTP 2xx responses, so upstream errors don't stick in cache. All five tools declare read-only, non-destructive, idempotent, open-world annotations, and the Worker negotiates protocol version `2026-07-28` cleanly to `2025-11-25`.

## More MCP Servers and Readiness Check

This server belongs to the public MCP directory maintained by MCPStamp and Zovo.

- [Free live-data MCP directory](https://www.mcpstamp.com/free-servers/) with hosted keyless endpoints and client setup guides.
- [Free MCP readiness checker](https://www.mcpstamp.com/check/) to score any MCP server for Claude, ChatGPT, and registry submission.
- [MCP Readiness Audit ($490)](https://www.mcpstamp.com/services/#audit) for teams shipping a production server who want a hands-on security, schema, and store review.
- [Zovo Pro MCP Bundle ($39 one-time)](https://mcp.zovo.one/buy/bundle?src=gh.us-treasury-fiscal-data-mcp) with hosted commercial servers and priority endpoints.
