// Core U.S. Treasury Fiscal Data API logic shared by the Cloudflare Worker and local stdio transport.
import type { FetchText } from './types.js';

export const REPO = 'us-treasury-fiscal-data-mcp';
export const TREASURY_API_BASE = 'https://api.fiscaldata.treasury.gov/services/api/fiscal_service';
export const FREE_SERVERS_URL = 'https://www.mcpstamp.com/free-servers/';
export const CHECK_URL = 'https://www.mcpstamp.com/check/';
export const SERVICES_URL = 'https://www.mcpstamp.com/services/#audit';
export const BUNDLE_URL = `https://mcp.zovo.one/buy/bundle?src=gh.${REPO}`;

export class InputError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'InputError';
  }
}

interface TreasuryApiResponse<T = Record<string, string | null>> {
  data?: T[];
  meta?: {
    count?: number;
    'total-count'?: number;
    'total-pages'?: number;
  };
}

function cleanStr(val: unknown): string | null {
  if (val === null || val === undefined) return null;
  const s = String(val).trim();
  if (!s || s.toLowerCase() === 'null') return null;
  return s;
}

function cleanNum(val: unknown): number | null {
  const s = cleanStr(val);
  if (s === null) return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

function validateDate(value: string | undefined, field: string): string | undefined {
  if (value === undefined) return undefined;
  const trimmed = value.trim();
  if (!trimmed) return undefined;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    throw new InputError(`${field} must be formatted as YYYY-MM-DD (got "${value}").`);
  }
  return trimmed;
}

function clampInt(val: number | undefined, fallback: number, min: number, max: number): number {
  if (val === undefined || !Number.isFinite(val)) return fallback;
  return Math.max(min, Math.min(max, Math.trunc(val)));
}

function formatUsdCompact(n: number | null): string {
  if (n === null) return 'n/a';
  const abs = Math.abs(n);
  const sign = n < 0 ? '-' : '';
  if (abs >= 1e12) return `${sign}$${(abs / 1e12).toFixed(2)}T`;
  if (abs >= 1e9) return `${sign}$${(abs / 1e9).toFixed(2)}B`;
  if (abs >= 1e6) return `${sign}$${(abs / 1e6).toFixed(2)}M`;
  return `${sign}$${abs.toLocaleString('en-US', { maximumFractionDigits: 2 })}`;
}

function buildUrl(
  path: string,
  params: {
    filters?: string[];
    sort?: string;
    page?: number;
    limit?: number;
    fields?: string[];
  }
): string {
  const qs = new URLSearchParams();
  if (params.filters && params.filters.length > 0) {
    qs.set('filter', params.filters.join(','));
  }
  if (params.sort) qs.set('sort', params.sort);
  if (params.fields && params.fields.length > 0) qs.set('fields', params.fields.join(','));
  qs.set('page[number]', String(params.page ?? 1));
  qs.set('page[size]', String(params.limit ?? 20));
  return `${TREASURY_API_BASE}/${path}?${qs.toString()}`;
}

async function fetchJson<T>(fetchText: FetchText, url: string, cacheTtl = 1800): Promise<TreasuryApiResponse<T>> {
  const raw = await fetchText(url, { cacheTtl });
  let parsed: TreasuryApiResponse<T>;
  try {
    parsed = JSON.parse(raw) as TreasuryApiResponse<T>;
  } catch {
    throw new Error('Upstream Treasury Fiscal Data API returned malformed JSON.');
  }
  if (!Array.isArray(parsed.data)) {
    throw new Error('Upstream Treasury Fiscal Data API response missing data array.');
  }
  return parsed;
}

export async function getNationalDebt(
  fetchText: FetchText,
  args: { start_date?: string; end_date?: string; limit?: number; page?: number } = {}
) {
  const startDate = validateDate(args.start_date, 'start_date');
  const endDate = validateDate(args.end_date, 'end_date');
  if (startDate && endDate && startDate > endDate) {
    throw new InputError('start_date cannot be later than end_date.');
  }
  const limit = clampInt(args.limit, 10, 1, 100);
  const page = clampInt(args.page, 1, 1, 100);

  const filters: string[] = [];
  if (startDate) filters.push(`record_date:gte:${startDate}`);
  if (endDate) filters.push(`record_date:lte:${endDate}`);

  const url = buildUrl('v2/accounting/od/debt_to_penny', {
    filters,
    sort: '-record_date',
    page,
    limit,
  });

  const payload = await fetchJson<Record<string, string | null>>(fetchText, url, 1800);
  const records = (payload.data ?? []).map((r) => ({
    record_date: cleanStr(r.record_date),
    debt_held_public_usd: cleanNum(r.debt_held_public_amt),
    intragovernmental_holdings_usd: cleanNum(r.intragov_hold_amt),
    total_public_debt_usd: cleanNum(r.tot_pub_debt_out_amt),
    fiscal_year: cleanStr(r.record_fiscal_year),
    fiscal_quarter: cleanStr(r.record_fiscal_quarter),
  }));

  const latest = records[0];
  const summary = latest
    ? `Returned ${records.length} daily Debt to the Penny record(s) (total matching: ${payload.meta?.['total-count'] ?? records.length}). Latest (${latest.record_date}): total public debt ${formatUsdCompact(latest.total_public_debt_usd)} (public: ${formatUsdCompact(latest.debt_held_public_usd)}, intragovernmental: ${formatUsdCompact(latest.intragovernmental_holdings_usd)}).`
    : 'No U.S. national debt records matched the specified date range.';

  return {
    summary,
    source: 'U.S. Treasury Fiscal Data (Debt to the Penny)',
    page,
    limit,
    total_count: payload.meta?.['total-count'] ?? records.length,
    total_pages: payload.meta?.['total-pages'] ?? 1,
    records,
  };
}

export async function getTreasuryInterestRates(
  fetchText: FetchText,
  args: {
    security_type?: string;
    security_desc?: string;
    start_date?: string;
    end_date?: string;
    limit?: number;
    page?: number;
  } = {}
) {
  const startDate = validateDate(args.start_date, 'start_date');
  const endDate = validateDate(args.end_date, 'end_date');
  if (startDate && endDate && startDate > endDate) {
    throw new InputError('start_date cannot be later than end_date.');
  }
  const limit = clampInt(args.limit, 20, 1, 100);
  const page = clampInt(args.page, 1, 1, 100);

  const filters: string[] = [];
  if (startDate) filters.push(`record_date:gte:${startDate}`);
  if (endDate) filters.push(`record_date:lte:${endDate}`);
  if (args.security_type?.trim()) filters.push(`security_type_desc:eq:${args.security_type.trim()}`);
  if (args.security_desc?.trim()) filters.push(`security_desc:eq:${args.security_desc.trim()}`);

  const url = buildUrl('v2/accounting/od/avg_interest_rates', {
    filters,
    sort: '-record_date',
    page,
    limit,
  });

  const payload = await fetchJson<Record<string, string | null>>(fetchText, url, 3600);
  const records = (payload.data ?? []).map((r) => ({
    record_date: cleanStr(r.record_date),
    security_type: cleanStr(r.security_type_desc),
    security_desc: cleanStr(r.security_desc),
    avg_interest_rate_pct: cleanNum(r.avg_interest_rate_amt),
    fiscal_year: cleanStr(r.record_fiscal_year),
    fiscal_quarter: cleanStr(r.record_fiscal_quarter),
  }));

  const latest = records[0];
  const summary = latest
    ? `Returned ${records.length} Treasury average interest rate record(s) (total matching: ${payload.meta?.['total-count'] ?? records.length}). Latest (${latest.record_date}): ${latest.security_desc ?? 'Security'} at ${latest.avg_interest_rate_pct ?? 'n/a'}%.`
    : 'No Treasury average interest rate records matched the specified filters.';

  return {
    summary,
    source: 'U.S. Treasury Fiscal Data (Average Interest Rates on U.S. Treasury Securities)',
    page,
    limit,
    total_count: payload.meta?.['total-count'] ?? records.length,
    total_pages: payload.meta?.['total-pages'] ?? 1,
    records,
  };
}

export async function getTreasuryExchangeRates(
  fetchText: FetchText,
  args: {
    country?: string;
    currency?: string;
    start_date?: string;
    end_date?: string;
    limit?: number;
    page?: number;
  } = {}
) {
  const startDate = validateDate(args.start_date, 'start_date');
  const endDate = validateDate(args.end_date, 'end_date');
  if (startDate && endDate && startDate > endDate) {
    throw new InputError('start_date cannot be later than end_date.');
  }
  const limit = clampInt(args.limit, 20, 1, 100);
  const page = clampInt(args.page, 1, 1, 100);

  const filters: string[] = [];
  if (startDate) filters.push(`record_date:gte:${startDate}`);
  if (endDate) filters.push(`record_date:lte:${endDate}`);
  if (args.country?.trim()) filters.push(`country:eq:${args.country.trim()}`);
  if (args.currency?.trim()) filters.push(`currency:eq:${args.currency.trim()}`);

  const url = buildUrl('v1/accounting/od/rates_of_exchange', {
    filters,
    sort: '-record_date',
    page,
    limit,
  });

  const payload = await fetchJson<Record<string, string | null>>(fetchText, url, 3600);
  const records = (payload.data ?? []).map((r) => ({
    record_date: cleanStr(r.record_date),
    effective_date: cleanStr(r.effective_date),
    country: cleanStr(r.country),
    currency: cleanStr(r.currency),
    country_currency_desc: cleanStr(r.country_currency_desc),
    exchange_rate_per_usd: cleanNum(r.exchange_rate),
    fiscal_year: cleanStr(r.record_fiscal_year),
  }));

  const latest = records[0];
  const summary = latest
    ? `Returned ${records.length} Treasury Reporting Rates of Exchange record(s) (total matching: ${payload.meta?.['total-count'] ?? records.length}). Latest (${latest.record_date}): ${latest.country_currency_desc ?? latest.country} = ${latest.exchange_rate_per_usd ?? 'n/a'} per USD.`
    : 'No Treasury exchange rate records matched the specified filters.';

  return {
    summary,
    source: 'U.S. Treasury Fiscal Data (Treasury Reporting Rates of Exchange)',
    page,
    limit,
    total_count: payload.meta?.['total-count'] ?? records.length,
    total_pages: payload.meta?.['total-pages'] ?? 1,
    records,
  };
}

export async function getFederalRevenueSpending(
  fetchText: FetchText,
  args: {
    fiscal_year?: number;
    start_date?: string;
    end_date?: string;
    limit?: number;
    page?: number;
  } = {}
) {
  const startDate = validateDate(args.start_date, 'start_date');
  const endDate = validateDate(args.end_date, 'end_date');
  if (startDate && endDate && startDate > endDate) {
    throw new InputError('start_date cannot be later than end_date.');
  }
  if (args.fiscal_year !== undefined && (!Number.isInteger(args.fiscal_year) || args.fiscal_year < 1980 || args.fiscal_year > 2100)) {
    throw new InputError('fiscal_year must be a 4-digit year between 1980 and 2100.');
  }
  const limit = clampInt(args.limit, 20, 1, 100);
  const page = clampInt(args.page, 1, 1, 100);

  const filters: string[] = [];
  if (args.fiscal_year !== undefined) filters.push(`record_fiscal_year:eq:${args.fiscal_year}`);
  if (startDate) filters.push(`record_date:gte:${startDate}`);
  if (endDate) filters.push(`record_date:lte:${endDate}`);

  const url = buildUrl('v1/accounting/mts/mts_table_1', {
    filters,
    sort: '-record_date',
    page,
    limit,
  });

  const payload = await fetchJson<Record<string, string | null>>(fetchText, url, 3600);
  const records = (payload.data ?? []).map((r) => ({
    record_date: cleanStr(r.record_date),
    classification_desc: cleanStr(r.classification_desc),
    gross_receipts_usd: cleanNum(r.current_month_gross_rcpt_amt),
    gross_outlays_usd: cleanNum(r.current_month_gross_outly_amt),
    deficit_or_surplus_usd: cleanNum(r.current_month_dfct_sur_amt),
    fiscal_year: cleanStr(r.record_fiscal_year),
    fiscal_quarter: cleanStr(r.record_fiscal_quarter),
  }));

  const latest = records.find((r) => r.gross_receipts_usd !== null || r.gross_outlays_usd !== null) ?? records[0];
  const summary = latest
    ? `Returned ${records.length} Monthly Treasury Statement (Table 1) record(s) (total matching: ${payload.meta?.['total-count'] ?? records.length}). Latest line (${latest.record_date}, ${latest.classification_desc ?? 'Summary'}): receipts ${formatUsdCompact(latest.gross_receipts_usd)}, outlays ${formatUsdCompact(latest.gross_outlays_usd)}, balance ${formatUsdCompact(latest.deficit_or_surplus_usd)}.`
    : 'No Monthly Treasury Statement revenue/spending records matched the specified filters.';

  return {
    summary,
    source: 'U.S. Treasury Fiscal Data (Monthly Treasury Statement Table 1)',
    page,
    limit,
    total_count: payload.meta?.['total-count'] ?? records.length,
    total_pages: payload.meta?.['total-pages'] ?? 1,
    records,
  };
}

export async function getTreasurySecuritiesAuctions(
  fetchText: FetchText,
  args: {
    security_type?: string;
    security_term?: string;
    cusip?: string;
    start_date?: string;
    end_date?: string;
    limit?: number;
    page?: number;
  } = {}
) {
  const startDate = validateDate(args.start_date, 'start_date');
  const endDate = validateDate(args.end_date, 'end_date');
  if (startDate && endDate && startDate > endDate) {
    throw new InputError('start_date cannot be later than end_date.');
  }
  const cusip = args.cusip?.trim().toUpperCase();
  if (cusip && !/^[A-Z0-9]{9}$/.test(cusip)) {
    throw new InputError('cusip must be a 9-character alphanumeric identifier (e.g. "91282CRR4").');
  }
  const limit = clampInt(args.limit, 15, 1, 100);
  const page = clampInt(args.page, 1, 1, 100);

  const filters: string[] = [];
  if (args.security_type?.trim()) filters.push(`security_type:eq:${args.security_type.trim()}`);
  if (args.security_term?.trim()) filters.push(`security_term:eq:${args.security_term.trim()}`);
  if (cusip) filters.push(`cusip:eq:${cusip}`);
  if (startDate) filters.push(`issue_date:gte:${startDate}`);
  if (endDate) filters.push(`issue_date:lte:${endDate}`);

  const url = buildUrl('v1/accounting/od/auctions_query', {
    filters,
    sort: '-issue_date',
    page,
    limit,
  });

  const payload = await fetchJson<Record<string, string | null>>(fetchText, url, 1800);
  const records = (payload.data ?? []).map((r) => ({
    cusip: cleanStr(r.cusip),
    security_type: cleanStr(r.security_type),
    security_term: cleanStr(r.security_term),
    auction_date: cleanStr(r.auction_date ?? r.record_date),
    issue_date: cleanStr(r.issue_date),
    maturity_date: cleanStr(r.maturity_date),
    interest_rate_pct: cleanNum(r.int_rate),
    high_yield_pct: cleanNum(r.high_yield),
    price_per_100: cleanNum(r.price_per100),
    offering_amt_usd: cleanNum(r.offering_amt),
    total_accepted_usd: cleanNum(r.total_accepted),
    bid_to_cover_ratio: cleanNum(r.bid_to_cover_ratio),
  }));

  const latest = records[0];
  const summary = latest
    ? `Returned ${records.length} Treasury securities auction record(s) (total matching: ${payload.meta?.['total-count'] ?? records.length}). Latest: ${latest.security_term ?? ''} ${latest.security_type ?? ''} (CUSIP ${latest.cusip ?? 'n/a'}, issue ${latest.issue_date ?? 'n/a'}, maturity ${latest.maturity_date ?? 'n/a'}).`
    : 'No Treasury securities auction records matched the specified filters.';

  return {
    summary,
    source: 'U.S. Treasury Fiscal Data (Treasury Securities Auctions Data)',
    page,
    limit,
    total_count: payload.meta?.['total-count'] ?? records.length,
    total_pages: payload.meta?.['total-pages'] ?? 1,
    records,
  };
}
