// Inventory Order: how many to order now for each SKU. Pure (no database).
//  - An order placed today can be sold LEAD_DAYS later; stock is ordered when it lasts fewer than COVER_LIMIT days.
//  - How much: enough that when it arrives there are COVER_LIMIT more days of stock, i.e. all the demand of the next LEAD_DAYS + COVER_LIMIT days minus what is on the shelf.
//  - Demand: net pieces sold per day over the whole order history (cancelled and returned pieces are not demand), from the recent level (28 and 91 days),
//    the latest trend (last 28 days against the 28 before, softened and limited) and the same time last year (so seasons and sale days are followed).
//    No safety stock is added: nothing is ordered beyond what the forecast needs.
export const LEAD_DAYS = 45;
export const COVER_LIMIT = 60;
export const HORIZON = LEAD_DAYS + COVER_LIMIT;

const clamp = (x: number, a: number, b: number) => Math.min(b, Math.max(a, x));

export type Plan = { qty: number; runOutDays: number | null; demand: number };

/**
 * `series[i]` = net pieces sold on day i, the last index being today (today is not used: it is not finished). `sellable` = stock on the shelf now.
 */
export function planSku(series: ArrayLike<number>, sellable: number): Plan {
  const n = series.length, y = n - 2; // yesterday
  const P = new Float64Array(n + 1);
  for (let i = 0; i < n; i++) P[i + 1] = P[i] + (series[i] || 0);
  const sum = (a: number, b: number) => { const lo = Math.max(0, a), hi = Math.min(n - 1, b); return hi < lo ? 0 : P[hi + 1] - P[lo]; };
  let first = -1; for (let i = 0; i <= y; i++) if (series[i] > 0) { first = i; break; }
  if (first < 0 || y - first + 1 < 7) return { qty: 0, runOutDays: null, demand: 0 }; // no sales, or too new to judge
  const span = y - first + 1;
  const level28 = sum(y - 27, y) / Math.min(28, span), level91 = sum(y - 90, y) / Math.min(91, span);
  const prev28 = span >= 56 ? sum(y - 55, y - 28) / 28 : level28;
  const base = 0.6 * level28 + 0.4 * level91;
  const trend = prev28 > 0 ? clamp(level28 / prev28, 0.8, 1.25) : 1, tf = 1 + 0.5 * (trend - 1);
  // The same days last year, compared with the 91 days before them: the season. Only when last year has enough sales to say anything.
  const today = n - 1, yearAgo = today - 364;
  const trailing = yearAgo - 91 >= 0 ? sum(yearAgo - 91, yearAgo - 1) / 91 : 0;
  const season = (d: number) => {
    const c = today + d - 364;
    if (trailing * 91 < 30 || c - 15 < 0 || c + 15 > y) return 1;
    return 0.7 * clamp(sum(c - 15, c + 15) / 31 / trailing, 0.6, 1.8) + 0.3;
  };
  const rate = (d: number) => base * tf * (d < HORIZON ? season(d) : 1);
  const have = Math.max(0, sellable);
  let cum = 0, runOut: number | null = null, demand = 0;
  for (let d = 0; d < 365; d++) {
    const r = rate(d);
    if (runOut === null && cum + r >= have) runOut = r > 0 ? d + (have - cum) / r : d;
    cum += r;
    if (d + 1 === HORIZON) demand = cum;
  }
  const days = runOut === null ? 365 : runOut;
  if (days >= COVER_LIMIT) return { qty: 0, runOutDays: days, demand };
  const need = Math.max(0, demand - have);
  return { qty: need > 0 ? Math.ceil(need / 5) * 5 : 0, runOutDays: days, demand };
}
