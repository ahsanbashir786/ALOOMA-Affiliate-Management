import "server-only";
import { sql } from "drizzle-orm";
import { rows } from "@/lib/sql";
import { ensureAffLines } from "@/lib/creators/aff-lines";
import { kd, PK_LISTING, TL } from "@/lib/creators/sql";
import { SAMPLE_SHIPPED_SQL, hasOrderSql } from "@/lib/creators/sample-status";
import { productName } from "./catalog";
import type { Period } from "./analysis";

/**
 * One product, for the chosen dates: every creator linked to it by a sample, a tagged video or a sale, and their videos.
 *
 * Definitions (the same as the rest of the portal):
 *  - Sales and orders: affiliate order lines of this product (product mapping), not cancelled and not fully returned,
 *    dated by the order's Malaysia day; sales = unit price × quantity; orders = distinct order numbers.
 *  - Sample: a sample request of this product with a real shipment that was not rejected, expired or cancelled, dated the
 *    day it was delivered (else shipped, else asked). The product is the one on the sample's SKU, so a sample of another
 *    product never counts here.
 *  - Tagged video: a video in TikTok's video list that shows this product, dated the day it was posted.
 */

export type DetailVideo = {
  /** Video or LIVE id; null for orders not linked to any content. */
  id: string | null;
  kind: "video" | "live" | "none";
  /** Day it was posted (TikTok's video list); null when the video is not in that list. */
  posted: string | null;
  /** First day it sold this product, used when the posting day is unknown. */
  firstSale: string | null;
  tagged: boolean;
  /** In TikTok's video list at all (when not, its tags and posting day are unknown). */
  listed: boolean;
  /** Posted before the chosen dates but sold in them. */
  older: boolean;
  orders: number;
  sales: number;
  url: string | null;
};
export type DetailCreator = {
  creator: string;
  samples: number;
  samplesBefore: number;
  videosPosted: number;
  orders: number;
  sales: number;
  prevSales: number;
  /** Orders of this product in the equal period just before the chosen dates. */
  prevOrders: number;
  otherProducts: number;
  /** Why this creator is on the list. */
  via: { sample: boolean; video: boolean; sale: boolean };
  videos: DetailVideo[];
};
export type ProductDetail = {
  key: string;
  name: string;
  totals: { sales: { now: number; prev: number }; orders: { now: number; prev: number }; sellers: number; videos: number; samples: number };
  creators: DetailCreator[];
  /** Every creator who sold this product in the period before, with what they sold then and in the chosen dates (Lifetime: empty). */
  previous: { creator: string; prevOrders: number; prevSales: number; lastSale: string; orders: number }[];
};

export async function loadProductDetail(key: string, period: Period): Promise<ProductDetail> {
  await ensureAffLines();
  const D = kd("tl.created_at");
  const [lines, tagged, samples, other] = await Promise.all([
    // Every valid line of this product in the chosen dates and the equal period before.
    rows<{ creator: string; oid: string; cid: string | null; ct: string; day: string; pay: number }>(sql`
      select tl.creator, tl.order_id as oid, tl.content_id as cid, tl.content_type as ct, to_char(${D}, 'YYYY-MM-DD') as day, tl.pay::float8 as pay
      from ${TL} where tl.pk = ${key} and tl.valid and tl.creator is not null and ${D} between ${period.prevStart}::date and ${period.end}::date`),
    // Videos that show this product (any posting day: needed to date older videos that still sell).
    rows<{ id: string; creator: string; day: string | null }>(sql`
      select v.video_id as id, v.creator, to_char(${kd("v.posted_at")}, 'YYYY-MM-DD') as day
      from tt_videos v
      where v.creator is not null and exists (select 1 from jsonb_array_elements(coalesce(v.products, '[]'::jsonb)) p where ${sql.raw(PK_LISTING("p->>'id'"))} = ${key})`),
    // Samples of this product (by the sample's own SKU), up to the end of the chosen dates.
    rows<{ creator: string; day: string }>(sql`
      select z.creator, z.day from (
        select r.creator, ${sql.raw(PK_LISTING("coalesce(k.product_id, r.product_id)"))} as pk,
          to_char(${kd("coalesce(o.delivered_at, case when o.status in ('DELIVERED', 'COMPLETED') then o.updated_at end, o.paid_at, o.created_at, r.first_seen_at)")}, 'YYYY-MM-DD') as day
        from tt_sample_requests r left join tt_orders o on o.order_id = r.order_id left join tt_skus k on k.sku_id = r.sku_id
        where r.creator is not null and ${sql.raw(hasOrderSql("r"))} and ${sql.raw(SAMPLE_SHIPPED_SQL)} and coalesce(upper(o.status), '') <> 'CANCELLED'
      ) z where z.pk = ${key} and z.day <= ${period.end}`),
    // How many other products each creator sold in the chosen dates (context only; never added to this product).
    rows<{ creator: string; n: number }>(sql`
      select tl.creator, count(distinct tl.pk)::int as n from ${TL}
      where tl.pk <> ${key} and tl.pk <> 'unmapped' and tl.valid and tl.creator is not null and ${D} between ${period.start}::date and ${period.end}::date group by 1`),
  ]);
  // Posting days of every content that sold this product (a video can sell a product it was not tagged with in the list we hold).
  const cids = [...new Set(lines.filter((l) => l.cid && l.ct === "Video").map((l) => l.cid!))];
  const postedRows = cids.length ? await rows<{ id: string; day: string | null }>(sql`select video_id as id, to_char(${kd("posted_at")}, 'YYYY-MM-DD') as day from tt_videos where video_id in (select jsonb_array_elements_text(${JSON.stringify(cids)}::jsonb))`) : [];
  const postedOf = new Map(postedRows.map((r) => [r.id, r.day]));
  const taggedIds = new Set(tagged.map((t) => t.id));

  const inNow = (d: string | null) => !!d && d >= period.start && d <= period.end;
  type Acc = { creator: string; samples: number; samplesBefore: number; videosPosted: number; orders: Set<string>; sales: number; prevSales: number; prevOids: Set<string>; lastPrev: string; via: DetailCreator["via"]; videos: Map<string, DetailVideo & { oids: Set<string> }> };
  const map = new Map<string, Acc>();
  const C = (c: string): Acc => map.get(c) ?? (map.set(c, { creator: c, samples: 0, samplesBefore: 0, videosPosted: 0, orders: new Set(), sales: 0, prevSales: 0, prevOids: new Set(), lastPrev: "", via: { sample: false, video: false, sale: false }, videos: new Map() }), map.get(c)!);
  const V = (a: Acc, k: string, v: Omit<DetailVideo, "orders" | "sales">) => a.videos.get(k) ?? (a.videos.set(k, { ...v, orders: 0, sales: 0, oids: new Set() }), a.videos.get(k)!);
  const totals = { sales: { now: 0, prev: 0 }, orders: { now: new Set<string>(), prev: new Set<string>() }, sellers: new Set<string>(), videos: 0, samples: 0 };

  for (const l of lines) {
    if (!inNow(l.day)) { totals.sales.prev += l.pay; totals.orders.prev.add(l.oid); const p = C(l.creator); p.prevSales += l.pay; p.prevOids.add(l.oid); if (l.day > p.lastPrev) p.lastPrev = l.day; continue; }
    const a = C(l.creator);
    a.via.sale = true; a.orders.add(l.oid); a.sales += l.pay;
    totals.sales.now += l.pay; totals.orders.now.add(l.oid); totals.sellers.add(l.creator);
    const kind: DetailVideo["kind"] = l.ct === "Video" && l.cid ? "video" : l.ct === "Livestream" && l.cid ? "live" : "none";
    const k = kind === "none" ? "none" : `${kind}:${l.cid}`;
    const posted = kind === "video" ? postedOf.get(l.cid!) ?? null : null;
    const v = V(a, k, { id: kind === "none" ? null : l.cid, kind, posted, firstSale: null, tagged: kind === "video" && taggedIds.has(l.cid!), listed: kind === "video" && postedOf.has(l.cid!), older: !!posted && posted < period.start, url: kind === "video" ? `https://www.tiktok.com/@${encodeURIComponent(l.creator)}/video/${l.cid}` : null });
    v.oids.add(l.oid); v.sales += l.pay;
    if (!v.firstSale || l.day < v.firstSale) v.firstSale = l.day;
  }
  for (const t of tagged) {
    if (!inNow(t.day)) continue;
    const a = C(t.creator);
    a.via.video = true; a.videosPosted++; totals.videos++;
    V(a, `video:${t.id}`, { id: t.id, kind: "video", posted: t.day, firstSale: null, tagged: true, listed: true, older: false, url: `https://www.tiktok.com/@${encodeURIComponent(t.creator)}/video/${t.id}` });
  }
  for (const s of samples) if (inNow(s.day)) { const a = C(s.creator); a.via.sample = true; a.samples++; totals.samples++; }
  // Earlier samples of this product: shown as context for creators already on the list (a place on the list needs activity in the dates).
  for (const s of samples) if (!inNow(s.day) && map.has(s.creator)) map.get(s.creator)!.samplesBefore++;
  const others = new Map(other.map((o) => [o.creator, o.n]));

  const creators: DetailCreator[] = [...map.values()]
    .filter((a) => a.via.sale || a.via.video || a.via.sample)
    .map((a) => ({
      creator: a.creator, samples: a.samples, samplesBefore: a.samplesBefore, videosPosted: a.videosPosted, orders: a.orders.size, sales: a.sales, prevSales: a.prevSales, prevOrders: a.prevOids.size,
      otherProducts: others.get(a.creator) ?? 0, via: a.via,
      videos: [...a.videos.values()].map(({ oids, ...v }) => ({ ...v, orders: oids.size }))
        .sort((x, y) => (x.kind === "none" ? 1 : 0) - (y.kind === "none" ? 1 : 0) || y.orders - x.orders || y.sales - x.sales || (y.posted ?? "").localeCompare(x.posted ?? "")),
    }))
    .sort((x, y) => y.sales - x.sales || y.orders - x.orders || y.videosPosted - x.videosPosted || y.samples - x.samples || x.creator.localeCompare(y.creator));

  return {
    key, name: productName(key),
    totals: { sales: totals.sales, orders: { now: totals.orders.now.size, prev: totals.orders.prev.size }, sellers: totals.sellers.size, videos: totals.videos, samples: totals.samples },
    creators,
    previous: [...map.values()].filter((a) => a.prevOids.size > 0)
      .map((a) => ({ creator: a.creator, prevOrders: a.prevOids.size, prevSales: a.prevSales, lastSale: a.lastPrev, orders: a.orders.size })),
  };
}
