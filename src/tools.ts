// Tool registry shared by the stdio and Cloudflare Worker entries.
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import {
  getFederalRevenueSpending,
  getNationalDebt,
  getTreasuryExchangeRates,
  getTreasuryInterestRates,
  getTreasurySecuritiesAuctions,
  InputError,
  REPO,
} from './core.js';
import type { FetchText } from './types.js';

export const VERSION = '1.0.0';

export const META = {
  alias: 'us-treasury-fiscal-data',
  metaDescription:
    'Live U.S. Treasury Fiscal Data MCP server for daily national debt, average interest rates, exchange rates, monthly federal revenue and outlays, and Treasury securities auctions.',
  intro:
    'Live U.S. national debt, average Treasury interest rates, official reporting exchange rates, monthly federal budget receipts and outlays, and Treasury securities auctions read directly from the official U.S. Treasury Fiscal Data API.',
};

export const TOOL_INFO = [
  {
    name: 'get_national_debt',
    blurb: 'Fetch daily U.S. national debt to the penny, including debt held by the public, intragovernmental holdings, and total public debt outstanding.',
  },
  {
    name: 'get_treasury_interest_rates',
    blurb: 'Query monthly average interest rates on marketable and non-marketable U.S. Treasury securities (Bills, Notes, Bonds, TIPS, FRNs).',
  },
  {
    name: 'get_treasury_exchange_rates',
    blurb: 'Look up official U.S. Treasury Reporting Rates of Exchange by country, currency, and date range for accounting and tax compliance.',
  },
  {
    name: 'get_federal_revenue_spending',
    blurb: 'Retrieve Monthly Treasury Statement (Table 1) federal gross receipts, gross outlays, and monthly deficit or surplus figures.',
  },
  {
    name: 'get_treasury_securities_auctions',
    blurb: 'Inspect U.S. Treasury securities auction results by security type, term, CUSIP, or issue date including yield, offering amount, and bid-to-cover ratio.',
  },
];

const RO = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true } as const;

function ok(data: Record<string, unknown> & { summary: string }) {
  return {
    content: [{ type: 'text' as const, text: `${data.summary}\n\n${JSON.stringify(data, null, 2)}` }],
    structuredContent: data,
  };
}

function fail(e: unknown) {
  const msg = e instanceof Error ? e.message : String(e);
  return {
    isError: true,
    content: [{ type: 'text' as const, text: `${e instanceof InputError ? 'Error' : 'Upstream U.S. Treasury API error'}: ${msg}` }],
  };
}

const wrap = <A>(fn: (a: A) => Promise<Record<string, unknown> & { summary: string }>) => async (a: A) => {
  try {
    return ok(await fn(a));
  } catch (e) {
    return fail(e);
  }
};

export function createServer(fetchText: FetchText): McpServer {
  const server = new McpServer({ name: REPO, version: VERSION });

  server.registerTool(
    'get_national_debt',
    {
      title: 'Get U.S. national debt to the penny',
      description:
        'Fetch daily U.S. national debt records from the Treasury Debt to the Penny dataset, sorted newest first. Returns debt held by the public, intragovernmental holdings, and total public debt outstanding.',
      inputSchema: {
        start_date: z.string().optional().describe('Optional earliest record date in YYYY-MM-DD format (e.g. "2026-01-01").'),
        end_date: z.string().optional().describe('Optional latest record date in YYYY-MM-DD format (e.g. "2026-11-30").'),
        limit: z.number().int().min(1).max(100).optional().describe('Number of daily records to return (1 to 100). Default 10.'),
        page: z.number().int().min(1).max(100).optional().describe('Page number (1 to 100). Default 1.'),
      },
      annotations: { title: 'Get U.S. national debt to the penny', ...RO },
    },
    wrap((a: any) => getNationalDebt(fetchText, a))
  );

  server.registerTool(
    'get_treasury_interest_rates',
    {
      title: 'Get Treasury average interest rates',
      description:
        'Query monthly average interest rates on U.S. Treasury marketable and non-marketable securities such as Treasury Bills, Treasury Notes, Treasury Bonds, and TIPS.',
      inputSchema: {
        security_type: z
          .string()
          .optional()
          .describe('Optional security type filter (e.g. "Marketable" or "Non-marketable").'),
        security_desc: z
          .string()
          .optional()
          .describe('Optional security description filter (e.g. "Treasury Bills", "Treasury Notes", "Treasury Bonds").'),
        start_date: z.string().optional().describe('Optional earliest record date in YYYY-MM-DD format.'),
        end_date: z.string().optional().describe('Optional latest record date in YYYY-MM-DD format.'),
        limit: z.number().int().min(1).max(100).optional().describe('Records per page (1 to 100). Default 20.'),
        page: z.number().int().min(1).max(100).optional().describe('Page number (1 to 100). Default 1.'),
      },
      annotations: { title: 'Get Treasury average interest rates', ...RO },
    },
    wrap((a: any) => getTreasuryInterestRates(fetchText, a))
  );

  server.registerTool(
    'get_treasury_exchange_rates',
    {
      title: 'Get Treasury official exchange rates',
      description:
        'Look up official U.S. Treasury Reporting Rates of Exchange (foreign currency units per USD) used for federal financial reporting, tax compliance, and cross-border accounting.',
      inputSchema: {
        country: z.string().optional().describe('Optional country name filter (e.g. "Canada", "Japan", "United Kingdom", "Euro Zone").'),
        currency: z.string().optional().describe('Optional currency name filter (e.g. "Dollar", "Yen", "Euro", "Pound").'),
        start_date: z.string().optional().describe('Optional earliest record date in YYYY-MM-DD format.'),
        end_date: z.string().optional().describe('Optional latest record date in YYYY-MM-DD format.'),
        limit: z.number().int().min(1).max(100).optional().describe('Records per page (1 to 100). Default 20.'),
        page: z.number().int().min(1).max(100).optional().describe('Page number (1 to 100). Default 1.'),
      },
      annotations: { title: 'Get Treasury official exchange rates', ...RO },
    },
    wrap((a: any) => getTreasuryExchangeRates(fetchText, a))
  );

  server.registerTool(
    'get_federal_revenue_spending',
    {
      title: 'Get federal monthly revenue and outlays',
      description:
        'Retrieve Monthly Treasury Statement (Table 1) summaries of U.S. federal government gross receipts, gross outlays, and monthly deficit or surplus.',
      inputSchema: {
        fiscal_year: z.number().int().min(1980).max(2100).optional().describe('Optional 4-digit federal fiscal year filter (e.g. 2026).'),
        start_date: z.string().optional().describe('Optional earliest record date in YYYY-MM-DD format.'),
        end_date: z.string().optional().describe('Optional latest record date in YYYY-MM-DD format.'),
        limit: z.number().int().min(1).max(100).optional().describe('Records per page (1 to 100). Default 20.'),
        page: z.number().int().min(1).max(100).optional().describe('Page number (1 to 100). Default 1.'),
      },
      annotations: { title: 'Get federal monthly revenue and outlays', ...RO },
    },
    wrap((a: any) => getFederalRevenueSpending(fetchText, a))
  );

  server.registerTool(
    'get_treasury_securities_auctions',
    {
      title: 'Get Treasury securities auction results',
      description:
        'Query U.S. Treasury securities auction announcements and results by security type, term, CUSIP, or issue date range. Returns CUSIP, issue and maturity dates, interest rate, high yield, offering amount, and bid-to-cover ratio.',
      inputSchema: {
        security_type: z
          .string()
          .optional()
          .describe('Optional security type filter (e.g. "Bill", "Note", "Bond", "TIPS", "FRN", "CMB").'),
        security_term: z
          .string()
          .optional()
          .describe('Optional security term filter (e.g. "10-Year", "5-Year", "2-Year", "13-Week").'),
        cusip: z.string().optional().describe('Optional 9-character CUSIP identifier (e.g. "91282CRR4").'),
        start_date: z.string().optional().describe('Optional earliest issue date in YYYY-MM-DD format.'),
        end_date: z.string().optional().describe('Optional latest issue date in YYYY-MM-DD format.'),
        limit: z.number().int().min(1).max(100).optional().describe('Records per page (1 to 100). Default 15.'),
        page: z.number().int().min(1).max(100).optional().describe('Page number (1 to 100). Default 1.'),
      },
      annotations: { title: 'Get Treasury securities auction results', ...RO },
    },
    wrap((a: any) => getTreasurySecuritiesAuctions(fetchText, a))
  );

  return server;
}
