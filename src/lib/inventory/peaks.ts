// Peak sales days for Inventory Order. Pure.
// Peak days sell more than normal days: payday (24-26), mid month (14-16), double-digit sale days (1.1, 2.2 ... 12.12, 3 days before and after),
// Chinese New Year, Ramadan, Hari Raya, Christmas and Deepavali. How much more is learned from the shop's own history (measureUplift);
// an event the history has not seen yet uses the small default below until it has.
import { addDaysISO, daysBetweenISO } from "../time";

export const EVENTS = ["payday", "midmonth", "double", "cny", "ramadan", "raya", "christmas", "deepavali"] as const;
export type EventKey = (typeof EVENTS)[number];

export const EVENT_LABEL: Record<EventKey, string> = {
  payday: "Payday (24th to 26th)", midmonth: "Mid Month (14th to 16th)", double: "Double Digit Days (1.1 to 12.12, 3 days before and after)",
  cny: "Chinese New Year (14 days before to 2 days after)", ramadan: "Ramadan (whole month)", raya: "Hari Raya (7 days before to 2 days after)",
  christmas: "Christmas (7 days before to 1 day after)", deepavali: "Deepavali (7 days before to 1 day after)",
};

export const EVENT_SHORT: Record<EventKey, string> = { payday: "Payday (24-26)", midmonth: "Mid Month (14-16)", double: "Double Digit Days (1.1-12.12, ±3 days)", cny: "Chinese New Year", ramadan: "Ramadan", raya: "Hari Raya", christmas: "Christmas", deepavali: "Deepavali" };

/** Used only until the shop's own history has seen the event at least once. */
export const DEFAULT_UPLIFT: Record<EventKey, number> = { payday: 1.1, midmonth: 1.05, double: 1.4, cny: 1.3, ramadan: 1.15, raya: 1.2, christmas: 1.1, deepavali: 1.1 };

// Malaysian calendar dates (Islamic dates can move by a day when the moon is sighted).
const CNY: Record<number, string> = { 2024: "2024-02-10", 2025: "2025-01-29", 2026: "2026-02-17", 2027: "2027-02-06", 2028: "2028-01-26", 2029: "2029-02-13" };
const RAMADAN: Record<number, string> = { 2024: "2024-03-12", 2025: "2025-03-02", 2026: "2026-02-19", 2027: "2027-02-09", 2028: "2028-01-29", 2029: "2029-01-17" };
const RAYA: Record<number, string> = { 2024: "2024-04-10", 2025: "2025-03-31", 2026: "2026-03-21", 2027: "2027-03-10", 2028: "2028-02-28", 2029: "2029-02-16" };
const DEEPAVALI: Record<number, string> = { 2024: "2024-10-31", 2025: "2025-10-20", 2026: "2026-11-08", 2027: "2027-10-29", 2028: "2028-10-17", 2029: "2029-11-05" };

const within = (day: string, centre: string | undefined, before: number, after: number) => { if (!centre) return false; const d = daysBetweenISO(centre, day); return d >= -before && d <= after; };
const pad = (n: number) => String(n).padStart(2, "0");

/** The peak events a day belongs to. */
export function eventsOn(day: string): EventKey[] {
  const y = +day.slice(0, 4), m = +day.slice(5, 7), d = +day.slice(8, 10);
  const out: EventKey[] = [];
  if (d >= 24 && d <= 26) out.push("payday");
  if (d >= 14 && d <= 16) out.push("midmonth");
  for (let k = 0; k < 12 && !out.includes("double"); k++) for (const yy of [y - 1, y, y + 1]) if (within(day, `${yy}-${pad(k + 1)}-${pad(k + 1)}`, 3, 3)) { out.push("double"); break; }
  if (within(day, CNY[y], 14, 2) || within(day, CNY[y + 1], 14, 2)) out.push("cny");
  for (const yy of [y, y + 1]) if (RAMADAN[yy] && RAYA[yy] && daysBetweenISO(RAMADAN[yy], day) >= 0 && daysBetweenISO(day, RAYA[yy]) >= 1) { out.push("ramadan"); break; }
  if (within(day, RAYA[y], 7, 2) || within(day, RAYA[y + 1], 7, 2)) out.push("raya");
  if (within(day, `${y}-12-25`, 7, 1)) out.push("christmas");
  if (within(day, DEEPAVALI[y], 7, 1)) out.push("deepavali");
  void m;
  return out;
}

export type Uplift = Record<EventKey, { factor: number; measured: boolean }>;

/**
 * How much more the whole shop sells on each kind of peak day than on the normal days around it (30 days either side, with every peak day left out of the normal days).
 * `daily[i]` = pieces sold on day `start + i` (all SKUs); the last day is today and is not used. An event is "measured" when the history holds at least one full
 * occurrence with enough sales to say something; otherwise the default is used. Never below 1: a peak day is not slower than normal.
 */
export function measureUplift(daily: ArrayLike<number>, start: string): Uplift {
  const n = daily.length - 1; // today is not finished
  const ev: EventKey[][] = []; for (let i = 0; i < n; i++) ev.push(eventsOn(addDaysISO(start, i)));
  const out = {} as Uplift;
  for (const e of EVENTS) {
    let eSum = 0, eDays = 0, bSum = 0, bDays = 0;
    for (let i = 0; i < n; i++) {
      if (!ev[i].includes(e)) continue;
      // a run of this event: only runs that have normal days on both sides inside the data count
      if (i > 0 && ev[i - 1].includes(e)) continue;
      let j = i; while (j + 1 < n && ev[j + 1].includes(e)) j++;
      if (i - 30 < 0 || j + 30 > n - 1 || (j + 1 < n && j === n - 1)) continue;
      for (let k = i; k <= j; k++) { eSum += daily[k]; eDays++; }
      for (let k = i - 30; k <= j + 30; k++) if (!ev[k].length) { bSum += daily[k]; bDays++; }
    }
    if (eDays >= 2 && bDays >= 10 && eSum >= 30 && bSum > 0) out[e] = { factor: Math.min(2.5, Math.max(1, eSum / eDays / (bSum / bDays))), measured: true };
    else out[e] = { factor: DEFAULT_UPLIFT[e], measured: false };
  }
  return out;
}

/** The sales multiplier for every day from `start`, `len` days long: the biggest uplift of the events that day belongs to (1 on a normal day). */
export function peakFactors(start: string, len: number, uplift: Uplift): Float64Array {
  const f = new Float64Array(len).fill(1);
  for (let i = 0; i < len; i++) for (const e of eventsOn(addDaysISO(start, i))) if (uplift[e].factor > f[i]) f[i] = uplift[e].factor;
  return f;
}
