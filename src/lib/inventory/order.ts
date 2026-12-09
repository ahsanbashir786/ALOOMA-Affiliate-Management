// Inventory Order: how many to order now for each SKU. Pure (no database).
//  - Stock is ordered when it lasts fewer than COVER_LIMIT (60) days. The order arrives LEAD_DAYS (45) later, so by then 15 days of stock are left;
//    the order is the 60 days after that, so the new stock total is 15 + 60 = 75 days.
//    Quantity = the sales of the 75 days after arrival minus what will still be on the shelf then (nothing if it runs out first), rounded up to whole bags (or to 5 pieces when the bag size is not known).
//  - Demand: net pieces sold per day over the whole order history (cancelled and returned pieces are not demand). The normal level is 60% of the last 28 days
//    plus 40% of the last 91 days, taken without peak-day extras; the latest trend (last 28 days against the 28 before, softened and limited) moves it;
//    then each coming peak day (payday, mid month, double-digit days, CNY, Ramadan, Raya, Christmas, Deepavali) is raised by the uplift the shop's own history showed.
//    No safety stock is added: nothing is ordered beyond what the forecast needs.
export const LEAD_DAYS = 45;
export const COVER_LIMIT = 60;
export const AFTER_ARRIVAL = 75;
export const HORIZON = LEAD_DAYS + AFTER_ARRIVAL;
export const MAX_DAYS = 365;

const clamp = (x: number, a: number, b: number) => Math.min(b, Math.max(a, x));

export type Plan = { qty: number; runOutDays: number | null; demand: number };

/**
 * `series[i]` = net pieces sold on day i, the last index being today (today is not used: it is not finished). `sellable` = stock on the shelf now.
 * `arrivals` = stock in transit (days from today, pieces). `peak[i]` = the peak-day multiplier of day i (also for the coming days: index n-1 is today); without it every day is normal. `pack` = pieces to round up to.
 */
export function planSku(series: ArrayLike<number>, sellable: number, peak?: ArrayLike<number> | null, pack = 5, arrivals: { day: number; qty: number }[] = []): Plan {
  const n = series.length, y = n - 2; // yesterday
  const pk = (i: number) => (peak && peak[i] > 0 ? peak[i] : 1);
  const P = new Float64Array(n + 1);
  for (let i = 0; i < n; i++) P[i + 1] = P[i] + (series[i] || 0) / pk(i); // sales without the peak-day extra
  const sum = (a: number, b: number) => { const lo = Math.max(0, a), hi = Math.min(n - 1, b); return hi < lo ? 0 : P[hi + 1] - P[lo]; };
  let first = -1; for (let i = 0; i <= y; i++) if (series[i] > 0) { first = i; break; }
  if (first < 0 || y - first + 1 < 7) return { qty: 0, runOutDays: null, demand: 0 }; // no sales, or too new to judge
  const span = y - first + 1;
  const level28 = sum(y - 27, y) / Math.min(28, span), level91 = sum(y - 90, y) / Math.min(91, span);
  const prev28 = span >= 56 ? sum(y - 55, y - 28) / 28 : level28;
  const base = 0.6 * level28 + 0.4 * level91;
  const trend = prev28 > 0 ? clamp(level28 / prev28, 0.8, 1.25) : 1, tf = 1 + 0.5 * (trend - 1);
  const today = n - 1;
  const rate = (d: number) => base * tf * pk(today + d);
  const have = sellable; // negative = pre-orders already sold with no stock: the first pieces that arrive pay them back
  // Stock in transit lands at the start of its expected day (a date already past counts as today).
  const arrAt = new Float64Array(MAX_DAYS);
  for (const x of arrivals) if (x.qty > 0) arrAt[Math.min(MAX_DAYS - 1, Math.max(0, Math.floor(x.day)))] += x.qty;
  let s = have, cum = 0, cumLead = 0, left = 0, window = 0, runOut: number | null = null, demand = 0;
  for (let d = 0; d < MAX_DAYS; d++) {
    const r = rate(d);
    s += arrAt[d];
    if (runOut === null && s - r <= 1e-9) runOut = r > 0 ? d + Math.max(0, s) / r : d;
    s = s > 0 ? Math.max(0, s - r) : s; // an empty shelf sells nothing; pieces owed stay owed
    cum += r;
    if (d + 1 === LEAD_DAYS) { left = s; cumLead = cum; }
    if (d >= LEAD_DAYS && d < HORIZON) window += arrAt[d];
    if (d + 1 === HORIZON) demand = cum - cumLead; // the sales of the 75 days after the order arrives
  }
  const days = runOut === null ? MAX_DAYS : runOut;
  if (days >= COVER_LIMIT) return { qty: 0, runOutDays: days, demand };
  // The new stock must make 75 days when it arrives: those days' sales, minus what is left then and what else lands in that time.
  const need = Math.max(0, demand - left - window);
  const step = pack > 0 ? pack : 5;
  return { qty: need > 1e-9 ? Math.ceil(need / step - 1e-9) * step : 0, runOutDays: days, demand };
}
