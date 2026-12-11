/**
 * Overcharge Shipping Fee: the rule. Pure (no database, no server code), so it can be tested on its own.
 *
 * The seller must pay only the SST on the shipping fee (6%). TikTok's income statement shows the seller's part as "Seller shipping fee".
 * If it is more than the SST, the difference is an overcharge and can be claimed. The SST itself is shown, never claimed.
 *   SST part of a fee that includes SST = fee × rate ÷ (1 + rate)     (RM 9.01 → RM 0.51)
 *
 * All amounts here are positive numbers meaning "money the seller paid". A credit or refund (money back) is passed as 0, never as a charge.
 */
export const SST_RATE = 0.06;
/** Differences of up to 2 sen are rounding, not an overcharge. */
export const TOLERANCE = 0.02;

const r2 = (x: number) => Math.round(x * 100) / 100;

export type FeeInput = {
  /** What the courier charged TikTok for the parcel (the statement's "Actual shipping fee"), as a positive amount. */
  actual: number;
  /** The seller's part as TikTok settled it ("Seller shipping fee"), as a positive amount. When missing it is worked out: actual − platform discount − customer fee. */
  seller?: number | null;
  /** "Platform shipping fee discount" and "Customer shipping fee", positive amounts. Only used when `seller` is missing. */
  discount?: number;
  customer?: number;
};

export type Verdict = {
  /** The seller's part of the shipping fee. */
  sellerFee: number;
  /** The SST part of the shipping fee: what the seller is allowed to pay. */
  sst: number;
  /** sellerFee − sst, never below 0: the amount to claim. */
  extra: number;
  overcharged: boolean;
};

export function judge(f: FeeInput, rate = SST_RATE, tolerance = TOLERANCE): Verdict {
  const actual = Math.max(0, f.actual || 0);
  const seller = f.seller != null ? Math.max(0, f.seller) : Math.max(0, actual - (f.discount ?? 0) - (f.customer ?? 0));
  const sst = r2((actual * rate) / (1 + rate));
  const diff = r2(seller - sst);
  const overcharged = diff > tolerance;
  return { sellerFee: r2(seller), sst, extra: overcharged ? diff : 0, overcharged };
}

/** The Monday (YYYY-MM-DD) of the week a day (YYYY-MM-DD or YYYY/MM/DD) falls in. Weeks run Monday to Sunday. */
export function weekStart(day: string): string {
  const d = new Date(`${day.replace(/\//g, "-").slice(0, 10)}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) throw new Error(`Not a date: ${day}`);
  const back = (d.getUTCDay() + 6) % 7; // Monday = 0
  d.setUTCDate(d.getUTCDate() - back);
  return d.toISOString().slice(0, 10);
}

/** The Sunday that ends the week starting on `start`. */
export function weekEnd(start: string): string {
  const d = new Date(`${start}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 6);
  return d.toISOString().slice(0, 10);
}

/** Volumetric weight in kg from the parcel's size in cm. The divisor is 5000 unless the courier says otherwise. */
export function volumetricKg(l: number, w: number, h: number, divisor = 5000): number {
  return r2((l * w * h) / divisor);
}

export const STATUSES = ["new", "case_submitted", "approved"] as const;
export type WeekStatus = (typeof STATUSES)[number];
export const STATUS_LABEL: Record<WeekStatus, string> = { new: "New", case_submitted: "Case Submitted", approved: "Approved" };
