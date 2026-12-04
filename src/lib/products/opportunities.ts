import { addDaysISO, daysBetweenISO } from "@/lib/time";
import type { DetailVideo, ProductDetail } from "./detail";
import type { Period } from "./analysis";

/**
 * Opportunities for ONE product in the chosen dates: which existing creators to contact and what to ask for.
 * Built only from that product's own figures (loadProductDetail), so a sale, video or sample of another product never qualifies anyone.
 *
 *  - Fresh video: a video posted BEFORE the dates still brought at least FRESH_MIN_ORDERS orders of this product in them,
 *    and the creator posted no new video for this product in the dates. Ranked by that video's orders, then sales.
 *  - Reconnect: the creator sold this product in the equal period just before and has 0 orders of it in the dates.
 *    Ranked by their sales in the period before, then orders. Not shown for Lifetime (there is no period before).
 *  - Review a video: a video tagged with this product, posted in the dates, with 0 orders of it in the dates, posted at least
 *    GRACE_DAYS before the last day of the dates (newer posts get time first). Ranked by days live, longest first.
 */
export const FRESH_MIN_ORDERS = 2;
export const GRACE_DAYS = 7;
export const TOP = 5;

export type FreshVideo = { creator: string; video: DetailVideo; otherOlder: number; ordersNow: number; salesNow: number };
export type Reconnect = { creator: string; prevOrders: number; prevSales: number; lastSale: string };
export type ReviewVideo = { creator: string; video: DetailVideo; daysLive: number; creatorOrders: number };
export type Opportunities = {
  fresh: FreshVideo[];
  reconnect: Reconnect[];
  review: ReviewVideo[];
  /** Why a list may be empty or short. */
  notes: { lifetime: boolean; freshBelowMin: number; tooNew: number };
};

/** A video of this product first seen in the dates: posted in them (tagged or not). */
const isNew = (v: DetailVideo, p: Period) => v.kind === "video" && !!v.posted && v.posted >= p.start && v.posted <= p.end;

export function productOpportunities(d: ProductDetail, period: Period, lifetime: boolean): Opportunities {
  const fresh: FreshVideo[] = [];
  let freshBelowMin = 0;
  const review: ReviewVideo[] = [];
  let tooNew = 0;
  const lastReviewDay = addDaysISO(period.end, -GRACE_DAYS);

  for (const c of d.creators) {
    const older = c.videos.filter((v) => v.kind === "video" && v.older && v.orders > 0);
    const postedNew = c.videosPosted > 0 || c.videos.some((v) => isNew(v, period));
    if (!lifetime && older.length && !postedNew) {
      const best = older[0]; // videos come sorted by orders, then sales
      if (best.orders >= FRESH_MIN_ORDERS) fresh.push({ creator: c.creator, video: best, otherOlder: older.length - 1, ordersNow: c.orders, salesNow: c.sales });
      else freshBelowMin++;
    }
    for (const v of c.videos) {
      if (v.kind !== "video" || !v.tagged || !isNew(v, period) || v.orders > 0) continue;
      if (v.posted! > lastReviewDay) { tooNew++; continue; }
      review.push({ creator: c.creator, video: v, daysLive: daysBetweenISO(v.posted!, period.end), creatorOrders: c.orders });
    }
  }
  fresh.sort((a, b) => b.video.orders - a.video.orders || b.video.sales - a.video.sales || a.creator.localeCompare(b.creator));
  review.sort((a, b) => b.daysLive - a.daysLive || a.creator.localeCompare(b.creator) || (a.video.id ?? "").localeCompare(b.video.id ?? ""));

  const reconnect: Reconnect[] = lifetime ? [] : d.previous
    .filter((p) => p.prevOrders > 0 && p.orders === 0)
    .map((p) => ({ creator: p.creator, prevOrders: p.prevOrders, prevSales: p.prevSales, lastSale: p.lastSale }))
    .sort((a, b) => b.prevSales - a.prevSales || b.prevOrders - a.prevOrders || a.creator.localeCompare(b.creator));

  return { fresh, reconnect, review, notes: { lifetime, freshBelowMin, tooNew } };
}
