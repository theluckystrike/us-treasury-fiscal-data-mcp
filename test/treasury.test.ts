import { describe, it, expect } from 'vitest';
import {
  getNationalDebt,
  getTreasuryInterestRates,
  getTreasuryExchangeRates,
  getFederalRevenueSpending,
  getTreasurySecuritiesAuctions,
  InputError,
  REPO,
} from '../src/core.js';
import worker, { normalizeProtocolVersion } from '../src/worker.js';
import { LATEST_PROTOCOL_VERSION } from '@modelcontextprotocol/sdk/types.js';
import type { FetchText } from '../src/types.js';

const mockFetch = (payload: unknown, capture?: { url: string }): FetchText => {
  return async (url: string) => {
    if (capture) capture.url = url;
    return typeof payload === 'string' ? payload : JSON.stringify(payload);
  };
};

describe('us-treasury-fiscal-data-mcp core', () => {
  it('fetches daily national debt and parses numeric amounts', async () => {
    const cap = { url: '' };
    const res = await getNationalDebt(
      mockFetch(
        {
          data: [
            {
              record_date: '2026-11-30',
              debt_held_public_amt: '33083222601776.69',
              intragov_hold_amt: '7822821325750.39',
              tot_pub_debt_out_amt: '40906043927527.08',
              record_fiscal_year: '2027',
              record_fiscal_quarter: '1',
            },
          ],
          meta: { count: 1, 'total-count': 8000, 'total-pages': 800 },
        },
        cap
      ),
      { start_date: '2026-11-01', end_date: '2026-11-30', limit: 5 }
    );
    expect(cap.url).toContain('v2/accounting/od/debt_to_penny');
    expect(cap.url).toContain('record_date%3Agte%3A2026-11-01');
    expect(cap.url).toContain('record_date%3Alte%3A2026-11-30');
    expect(res.records).toHaveLength(1);
    expect(res.records[0].total_public_debt_usd).toBeCloseTo(40906043927527.08, 2);
    expect(res.summary).toContain('$40.91T');
  });

  it('rejects invalid date formats and inverted date ranges', async () => {
    await expect(getNationalDebt(mockFetch({ data: [] }), { start_date: '11/30/2026' })).rejects.toThrow(InputError);
    await expect(
      getNationalDebt(mockFetch({ data: [] }), { start_date: '2026-12-01', end_date: '2026-11-01' })
    ).rejects.toThrow(InputError);
  });

  it('fetches Treasury average interest rates with security filters', async () => {
    const cap = { url: '' };
    const res = await getTreasuryInterestRates(
      mockFetch(
        {
          data: [
            {
              record_date: '2026-10-31',
              security_type_desc: 'Marketable',
              security_desc: 'Treasury Bills',
              avg_interest_rate_amt: '4.014',
              record_fiscal_year: '2027',
              record_fiscal_quarter: '1',
            },
          ],
          meta: { 'total-count': 120, 'total-pages': 6 },
        },
        cap
      ),
      { security_type: 'Marketable', security_desc: 'Treasury Bills', limit: 10 }
    );
    expect(cap.url).toContain('v2/accounting/od/avg_interest_rates');
    expect(cap.url).toContain('security_type_desc%3Aeq%3AMarketable');
    expect(res.records[0].avg_interest_rate_pct).toBe(4.014);
    expect(res.summary).toContain('Treasury Bills');
  });

  it('fetches Treasury reporting exchange rates by country and currency', async () => {
    const cap = { url: '' };
    const res = await getTreasuryExchangeRates(
      mockFetch(
        {
          data: [
            {
              record_date: '2026-09-30',
              effective_date: '2026-09-30',
              country: 'Japan',
              currency: 'Yen',
              country_currency_desc: 'Japan-Yen',
              exchange_rate: '148.25',
              record_fiscal_year: '2026',
            },
          ],
          meta: { 'total-count': 40, 'total-pages': 2 },
        },
        cap
      ),
      { country: 'Japan', currency: 'Yen' }
    );
    expect(cap.url).toContain('v1/accounting/od/rates_of_exchange');
    expect(cap.url).toContain('country%3Aeq%3AJapan');
    expect(res.records[0].exchange_rate_per_usd).toBe(148.25);
    expect(res.summary).toContain('Japan-Yen');
  });

  it('fetches Monthly Treasury Statement Table 1 revenue and spending', async () => {
    const cap = { url: '' };
    const res = await getFederalRevenueSpending(
      mockFetch(
        {
          data: [
            {
              record_date: '2026-10-31',
              classification_desc: 'August',
              current_month_gross_rcpt_amt: '360032735841.42',
              current_month_gross_outly_amt: '526811547895.67',
              current_month_dfct_sur_amt: '-166778812054.25',
              record_fiscal_year: '2026',
              record_fiscal_quarter: '4',
            },
          ],
          meta: { 'total-count': 12, 'total-pages': 1 },
        },
        cap
      ),
      { fiscal_year: 2026 }
    );
    expect(cap.url).toContain('v1/accounting/mts/mts_table_1');
    expect(cap.url).toContain('record_fiscal_year%3Aeq%3A2026');
    expect(res.records[0].gross_receipts_usd).toBeCloseTo(360032735841.42, 2);
    expect(res.records[0].deficit_or_surplus_usd).toBeCloseTo(-166778812054.25, 2);
    expect(res.summary).toContain('$360.03B');
  });

  it('validates fiscal_year bounds', async () => {
    await expect(getFederalRevenueSpending(mockFetch({ data: [] }), { fiscal_year: 1950 })).rejects.toThrow(InputError);
  });

  it('fetches Treasury securities auctions and normalizes null string fields', async () => {
    const cap = { url: '' };
    const res = await getTreasurySecuritiesAuctions(
      mockFetch(
        {
          data: [
            {
              cusip: '91282CRR4',
              security_type: 'Note',
              security_term: '5-Year',
              auction_date: '2026-10-22',
              issue_date: '2026-10-30',
              maturity_date: '2031-10-15',
              int_rate: '3.875',
              high_yield: '3.920',
              price_per100: 'null',
              offering_amt: '70000000000',
              total_accepted: '70000000000',
              bid_to_cover_ratio: '2.41',
            },
          ],
          meta: { 'total-count': 1, 'total-pages': 1 },
        },
        cap
      ),
      { security_type: 'Note', security_term: '5-Year', cusip: '91282crr4' }
    );
    expect(cap.url).toContain('v1/accounting/od/auctions_query');
    expect(cap.url).toContain('cusip%3Aeq%3A91282CRR4');
    expect(res.records[0].price_per_100).toBeNull();
    expect(res.records[0].high_yield_pct).toBe(3.92);
    expect(res.records[0].bid_to_cover_ratio).toBe(2.41);
  });

  it('rejects invalid CUSIP length', async () => {
    await expect(getTreasurySecuritiesAuctions(mockFetch({ data: [] }), { cusip: 'BAD' })).rejects.toThrow(InputError);
  });

  it('throws clean error on malformed upstream JSON', async () => {
    await expect(getNationalDebt(mockFetch('not-json'))).rejects.toThrow('malformed JSON');
  });

  it('handles empty result arrays cleanly', async () => {
    const res = await getTreasuryExchangeRates(mockFetch({ data: [], meta: { 'total-count': 0 } }), { country: 'Nowhere' });
    expect(res.records).toEqual([]);
    expect(res.summary).toContain('No Treasury exchange rate records');
  });
});

describe('Cloudflare Worker HTTP and MCP protocol', () => {
  it('serves /health with ok true and server metadata', async () => {
    const res = await worker.fetch(new Request('https://example.workers.dev/health'));
    expect(res.status).toBe(200);
    const body = (await res.json()) as { ok: boolean; name: string; version: string };
    expect(body).toEqual({ ok: true, name: REPO, version: '1.0.0' });
  });

  it('serves HTML landing page on GET / and 405 on GET /mcp', async () => {
    const home = await worker.fetch(new Request('https://example.workers.dev/'));
    expect(home.status).toBe(200);
    expect(await home.text()).toContain(REPO);

    const getMcp = await worker.fetch(new Request('https://example.workers.dev/mcp', { method: 'GET' }));
    expect(getMcp.status).toBe(405);
  });

  it('normalizes future MCP protocol version 2026-07-28 down to LATEST_PROTOCOL_VERSION', () => {
    const req = new Request('https://example.workers.dev/mcp', {
      method: 'POST',
      headers: { 'Mcp-Protocol-Version': '2026-07-28' },
    });
    const norm = normalizeProtocolVersion(req);
    expect(norm.headers.get('mcp-protocol-version')).toBe(LATEST_PROTOCOL_VERSION);
  });

  it('handles MCP initialize and tools/list with Grade A read-only annotations', async () => {
    const initRes = await worker.fetch(
      new Request('https://example.workers.dev/mcp', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json, text/event-stream',
          'Mcp-Protocol-Version': '2026-07-28',
        },
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: 1,
          method: 'initialize',
          params: {
            protocolVersion: '2026-07-28',
            capabilities: {},
            clientInfo: { name: 'vitest', version: '1.0.0' },
          },
        }),
      })
    );
    expect(initRes.status).toBe(200);
    const initJson = (await initRes.json()) as { result: { serverInfo: { name: string } } };
    expect(initJson.result.serverInfo.name).toBe(REPO);

    const listRes = await worker.fetch(
      new Request('https://example.workers.dev/mcp', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json, text/event-stream',
          'Mcp-Protocol-Version': '2026-07-28',
        },
        body: JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} }),
      })
    );
    expect(listRes.status).toBe(200);
    const listJson = (await listRes.json()) as {
      result: { tools: Array<{ name: string; annotations?: Record<string, unknown> }> };
    };
    expect(listJson.result.tools).toHaveLength(5);
    for (const t of listJson.result.tools) {
      expect(t.annotations?.readOnlyHint).toBe(true);
      expect(t.annotations?.destructiveHint).toBe(false);
      expect(t.annotations?.idempotentHint).toBe(true);
      expect(t.annotations?.openWorldHint).toBe(true);
    }
  });
});
