import fs from 'node:fs';
import path from 'node:path';

export const DEFAULT_PRICE_TABLE = Object.freeze({
  version: 'unset',
  currency: 'USD',
  unit: 'per_million_tokens',
  prices: Object.freeze({}),
});

const MAX_PRICE_FILE_BYTES = 1024 * 1024;

function isFiniteNonNegative(value) {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0;
}

/**
 * Validate a versioned local price table. Expected shape:
 * {
 *   "version": "2026-12-16",
 *   "currency": "USD",
 *   "unit": "per_million_tokens",
 *   "prices": { "<exact model id>": { "input": 1.25, "output": 10 } }
 * }
 * No prices are bundled or fetched; an unset table disables the cost slide.
 */
export function validatePriceTable(candidate) {
  if (!candidate || typeof candidate !== 'object' || Array.isArray(candidate)) return null;
  const version = typeof candidate.version === 'string' ? candidate.version.trim() : '';
  if (!version || version === 'unset') return null;
  if (candidate.unit !== undefined && candidate.unit !== 'per_million_tokens') return null;
  if (!candidate.prices || typeof candidate.prices !== 'object' || Array.isArray(candidate.prices)) return null;
  const prices = {};
  for (const [model, rates] of Object.entries(candidate.prices)) {
    if (typeof model !== 'string' || !model.trim()) return null;
    if (!rates || typeof rates !== 'object' || Array.isArray(rates)) return null;
    if (!isFiniteNonNegative(rates.input) || !isFiniteNonNegative(rates.output)) return null;
    prices[model] = { input: rates.input, output: rates.output };
  }
  if (Object.keys(prices).length === 0) return null;
  const currency = typeof candidate.currency === 'string' && candidate.currency.trim()
    ? candidate.currency.trim().slice(0, 12)
    : 'USD';
  return { version: version.slice(0, 64), currency, unit: 'per_million_tokens', prices };
}

/**
 * Load an optional local price table from COPILOT_WRAPPED_PRICES or
 * <appDataDir>/prices.json. Invalid or missing files leave pricing disabled.
 */
export function loadLocalPriceTable(options = {}) {
  const env = options.env || process.env;
  const candidates = [];
  if (typeof env.COPILOT_WRAPPED_PRICES === 'string' && env.COPILOT_WRAPPED_PRICES.trim()) {
    candidates.push(env.COPILOT_WRAPPED_PRICES.trim());
  }
  if (options.appDataDir) candidates.push(path.join(options.appDataDir, 'prices.json'));
  for (const file of candidates) {
    try {
      const st = fs.statSync(file);
      if (!st.isFile() || st.size > MAX_PRICE_FILE_BYTES) continue;
      const parsed = JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
      const table = validatePriceTable(parsed);
      if (table) return { table, source: file, warnings: [] };
      return { table: DEFAULT_PRICE_TABLE, source: file, warnings: ['price_table_invalid'] };
    } catch (error) {
      if (error && error.code === 'ENOENT') continue;
      return { table: DEFAULT_PRICE_TABLE, source: file, warnings: ['price_table_unreadable'] };
    }
  }
  return { table: DEFAULT_PRICE_TABLE, source: null, warnings: [] };
}

function sameRates(a, b) {
  return a.input === b.input && a.output === b.output;
}

/**
 * Estimate cost only when all of the following hold:
 *   - a validated, versioned local price table is supplied;
 *   - every model observed in the period has a price entry;
 *   - all models share the same input/output rates (tokens are not split per
 *     model in aggregated usage, so mixed rates cannot be priced accurately);
 *   - input AND output token metrics are complete and trustworthy ("available").
 * Otherwise returns null; no cost is fabricated or shown as zero.
 */
export function computeCostEstimate({ models = [], usage = {}, metricAvailability = {}, priceTable = DEFAULT_PRICE_TABLE }) {
  const table = validatePriceTable(priceTable);
  if (!table) return null;
  if (!Array.isArray(models) || models.length === 0) return null;
  if (metricAvailability.input !== 'available' || metricAvailability.output !== 'available') return null;
  if (typeof usage.input !== 'number' || !Number.isFinite(usage.input) || usage.input < 0) return null;
  if (typeof usage.output !== 'number' || !Number.isFinite(usage.output) || usage.output < 0) return null;
  const rates = [];
  for (const model of models) {
    const name = typeof model === 'string' ? model : model?.name;
    if (!name || !Object.prototype.hasOwnProperty.call(table.prices, name)) return null;
    const rate = table.prices[name];
    if (!rates.some((r) => sameRates(r, rate))) rates.push(rate);
  }
  if (rates.length !== 1) return null;
  const rate = rates[0];
  const inputCost = (usage.input / 1_000_000) * rate.input;
  const outputCost = (usage.output / 1_000_000) * rate.output;
  const round = (n) => Math.round(n * 1e6) / 1e6;
  return {
    estimated: true,
    basis: 'aggregate input/output tokens at a single versioned local price',
    priceTableVersion: table.version,
    currency: table.currency,
    unit: table.unit,
    inputCost: round(inputCost),
    outputCost: round(outputCost),
    totalCost: round(inputCost + outputCost),
    ratesApplied: { input: rate.input, output: rate.output },
  };
}
