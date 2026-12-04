import "server-only";
import { sql } from "drizzle-orm";
import { rows } from "@/lib/sql";
import { ensureAffLines } from "@/lib/creators/aff-lines";
import { kd, PK_LISTING, TL } from "@/lib/creators/sql";
import { productName } from "@/lib/products/catalog";
import { creatorSql, type CreatorFilter } from "./filters";

/**
 * Every video and LIVE session linked to the chosen product and creator in the chosen dates, with orders and sales: the same lines, dates and
 * definitions as the product screen (affiliate order lines, not cancelled and not fully returned, dated by the Malaysia day, sales = price x quantity).
 *  - A video is listed when it was tagged with the product (any product when none is chosen) and POSTED in the dates, even with 0 orders,
 *    or when it SOLD in the dates, even if it was posted earlier (an "older video": it is never counted as a new post).
 *  - The product and creator filters are applied here, in the queries, before anything is ranked or cut into pages.
 *  - Orders and sales are those of the chosen product; with no product chosen, all the products the video sold.
 */
export type DateVideo = {
  id: string;
  kind: "video" | "live";
  creator: string | null;
  title: string | null;
  posted: string | null;
  firstSale: string | null;
  /** Tagged with the chosen product (or any product) and posted in the dates: counts as a new post. */
  newPost: boolean;
  tagged: boolean;
  /** In TikTok's video list at all. */
  listed: boolean;
  /** Posted before the dates, sold in them. */
  older: boolean;
  orders: number;
  sales: number;
  products: string[];
  url: string | null;
};
export type DateVideos = {
  rows: DateVideo[];
  totals: { videos: number; newPosts: number; zeroOrders: number; older: number; orders: number; sales: number };
};

export async function loadVideosInDates(range: { start: string; end: string }, f: { pk?: string; creator: CreatorFilter }): Promise<DateVideos> {
  await ensureAffLines();
  const D = kd("tl.created_at");
  const pk = f.pk ?? null;
  const [lines, tagged, sum] = await Promise.all([
    rows<{ vid: string; ct: string; creator: string; oids: number; pay: number; first_sale: string; pks: string[] }>(sql`
      select tl.content_id as vid, tl.content_type as ct, max(tl.creator) as creator, count(distinct tl.order_id)::int as oids, sum(tl.pay)::float8 as pay,
        to_char(min(${D}), 'YYYY-MM-DD') as first_sale, array_agg(distinct tl.pk) as pks
      from ${TL}
      where tl.valid and tl.creator is not null and tl.content_id is not null and tl.content_type in ('Video', 'Livestream')
        and ${D} between ${range.start}::date and ${range.end}::date
        and ${pk ? sql`tl.pk = ${pk}` : sql`true`} and ${creatorSql("tl.creator", f.creator)}
      group by tl.content_id, tl.content_type`),
    rows<{ vid: string; creator: string; title: string | null; day: string; pks: string[] }>(sql`
      select v.video_id as vid, v.creator, v.title, to_char(${kd("v.posted_at")}, 'YYYY-MM-DD') as day,
        array_agg(distinct ${sql.raw(PK_LISTING("p->>'id'"))}) as pks
      from tt_videos v cross join lateral jsonb_array_elements(coalesce(v.products, '[]'::jsonb)) p
      where v.creator is not null and v.posted_at is not null and p->>'id' is not null
        and ${kd("v.posted_at")} between ${range.start}::date and ${range.end}::date
        and ${creatorSql("v.creator", f.creator)}
        and ${pk ? sql`${sql.raw(PK_LISTING("p->>'id'"))} = ${pk}` : sql`${sql.raw(PK_LISTING("p->>'id'"))} <> 'excluded'`}
      group by v.video_id, v.creator, v.title, v.posted_at`),
    // Distinct orders and sales of the same lines (an order that holds two videos is one order).
    rows<{ orders: number; sales: number }>(sql`
      select count(distinct tl.order_id)::int as orders, coalesce(sum(tl.pay), 0)::float8 as sales from ${TL}
      where tl.valid and tl.creator is not null and tl.content_id is not null and tl.content_type in ('Video', 'Livestream')
        and ${D} between ${range.start}::date and ${range.end}::date
        and ${pk ? sql`tl.pk = ${pk}` : sql`true`} and ${creatorSql("tl.creator", f.creator)}`),
  ]);
  // Posting day and title of every video that sold (an older video is not in the "posted in the dates" query).
  const soldIds = lines.filter((l) => l.ct === "Video").map((l) => l.vid);
  const info = soldIds.length
    ? await rows<{ vid: string; title: string | null; day: string | null; pks: string[] }>(sql`
        select v.video_id as vid, v.title, to_char(${kd("v.posted_at")}, 'YYYY-MM-DD') as day,
          coalesce((select array_agg(distinct ${sql.raw(PK_LISTING("p->>'id'"))}) from jsonb_array_elements(coalesce(v.products, '[]'::jsonb)) p where p->>'id' is not null), '{}') as pks
        from tt_videos v where v.video_id in (select jsonb_array_elements_text(${JSON.stringify(soldIds)}::jsonb))`)
    : [];
  const infoOf = new Map(info.map((i) => [i.vid, i]));

  const map = new Map<string, DateVideo>();
  const urlOf = (creator: string | null, id: string) => (creator ? `https://www.tiktok.com/@${encodeURIComponent(creator)}/video/${id}` : null);
  for (const t of tagged) {
    map.set(`video:${t.vid}`, { id: t.vid, kind: "video", creator: t.creator, title: t.title, posted: t.day, firstSale: null, newPost: true, tagged: true, listed: true, older: false, orders: 0, sales: 0, products: t.pks, url: urlOf(t.creator, t.vid) });
  }
  for (const l of lines) {
    const kind = l.ct === "Livestream" ? "live" : "video";
    const key = `${kind}:${l.vid}`;
    const inf = kind === "video" ? infoOf.get(l.vid) : undefined;
    const posted = kind === "video" ? inf?.day ?? null : null;
    const prior = map.get(key);
    const taggedForFilter = pk ? (inf?.pks ?? []).includes(pk) || !!prior : (inf?.pks ?? []).some((x) => x !== "excluded") || !!prior;
    const v: DateVideo = prior ?? { id: l.vid, kind, creator: l.creator, title: inf?.title ?? null, posted, firstSale: l.first_sale, newPost: false, tagged: kind === "video" && taggedForFilter, listed: kind === "video" && !!inf, older: false, orders: 0, sales: 0, products: [], url: kind === "video" ? urlOf(l.creator, l.vid) : null };
    v.orders = l.oids; v.sales = l.pay; v.firstSale = l.first_sale;
    v.older = kind === "video" && !!posted && posted < range.start;
    v.products = [...new Set([...v.products, ...l.pks])];
    map.set(key, v);
  }
  const out = [...map.values()].sort((a, b) => b.orders - a.orders || b.sales - a.sales || (b.posted ?? b.firstSale ?? "").localeCompare(a.posted ?? a.firstSale ?? "") || a.id.localeCompare(b.id));
  const totals = out.reduce((t, v) => ({ videos: t.videos + 1, newPosts: t.newPosts + (v.newPost ? 1 : 0), zeroOrders: t.zeroOrders + (v.orders === 0 ? 1 : 0), older: t.older + (v.older ? 1 : 0), orders: sum[0]?.orders ?? 0, sales: sum[0]?.sales ?? 0 }), { videos: 0, newPosts: 0, zeroOrders: 0, older: 0, orders: 0, sales: 0 });
  return { rows: out, totals };
}

export const productLabel = (k: string) => productName(k);
