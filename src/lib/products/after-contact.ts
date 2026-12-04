import "server-only";
import { sql } from "drizzle-orm";
import { rows } from "@/lib/sql";
import { ensureAffLines } from "@/lib/creators/aff-lines";
import { PK_LISTING, TL } from "@/lib/creators/sql";
import { dayKL } from "@/lib/time";

/**
 * What happened after the latest contact with a creator about one product, from synced data only (staff enter nothing).
 *
 *  - Latest contact: the newest logged contact (Log Contact) that completed an ask of this creator for this product.
 *  - New videos afterwards: videos in TikTok's video list by this creator, tagged with THIS product, posted after the contact.
 *      · posted later than the logged contact time  → counts as after the contact;
 *      · posted the same Malaysia day but not later than the logged time → UNCERTAIN (the message may have gone out before it was logged,
 *        or the post time is only a date): listed and labelled, but not counted in the totals;
 *      · posted on an earlier day → not after the contact.
 *  - Orders and sales: affiliate order lines of THIS product linked to those videos (not cancelled, not fully returned; sales = price × quantity),
 *    from the contact to the latest synced order. Older videos that keep selling are never counted here, and neither is any other product.
 */
export type AfterVideo = { id: string; url: string; postedAt: string; postedDay: string; orders: number; sales: number; uncertain: boolean };
export type AfterContact = {
  creator: string; pk: string; contactId: number; at: string; day: string; channel: string; by: string | null;
  videos: AfterVideo[];
  /** Same-day videos whose order against the contact is unclear. */
  uncertain: AfterVideo[];
  /** Counted (certain) videos only. */
  orders: number; sales: number;
};

export const afterKey = (creator: string, pk: string) => `${creator}|${pk}`;

export async function loadAfterContact(pairs: { creator: string; pk: string }[]): Promise<Map<string, AfterContact>> {
  const out = new Map<string, AfterContact>();
  const want = [...new Map(pairs.filter((p) => p.pk && p.pk !== "unmapped").map((p) => [afterKey(p.creator, p.pk), { u: p.creator, p: p.pk }])).values()];
  if (!want.length) return out;
  await ensureAffLines();
  const contacts = await rows<{ u: string; p: string; id: number; ms: number; channel: string; by: string | null }>(sql`
    select distinct on (f.username, f.product_key) f.username as u, f.product_key as p, k.id, (extract(epoch from k.contacted_at) * 1000)::float8 as ms, k.channel, w.name as by
    from jsonb_to_recordset(${JSON.stringify(want)}::jsonb) as x(u text, p text)
    join follow_ups f on f.username = x.u and f.product_key = x.p and f.closed_contact_id is not null
    join follow_up_contacts k on k.id = f.closed_contact_id
    left join users w on w.id = k.contacted_by
    order by f.username, f.product_key, k.contacted_at desc, k.id desc`);
  if (!contacts.length) return out;

  // Videos of these creators tagged with the product, posted from the day before the contact on (enough to see same-day ones).
  const vids = await rows<{ id: string; u: string; p: string; ms: number }>(sql`
    select v.video_id as id, x.u, x.p, (extract(epoch from v.posted_at) * 1000)::float8 as ms
    from jsonb_to_recordset(${JSON.stringify(contacts.map((c) => ({ u: c.u, p: c.p, t: c.ms })))}::jsonb) as x(u text, p text, t float8)
    join tt_videos v on v.creator = x.u and v.posted_at is not null and v.posted_at >= to_timestamp((x.t - 86400000) / 1000.0)
    where exists (select 1 from jsonb_array_elements(coalesce(v.products, '[]'::jsonb)) q where ${sql.raw(PK_LISTING("q->>'id'"))} = x.p)
    group by v.video_id, x.u, x.p, v.posted_at`);

  const kept = new Map<string, { id: string; u: string; p: string; ms: number; uncertain: boolean }[]>();
  for (const c of contacts) {
    const cDay = dayKL(new Date(c.ms));
    for (const v of vids.filter((x) => x.u === c.u && x.p === c.p)) {
      const later = v.ms > c.ms;
      if (!later && dayKL(new Date(v.ms)) !== cDay) continue; // an earlier day: before the contact
      const k = afterKey(c.u, c.p);
      kept.set(k, [...(kept.get(k) ?? []), { ...v, uncertain: !later }]);
    }
  }
  const lineKeys = [...kept.values()].flat().map((v) => ({ v: v.id, p: v.p }));
  const lines = lineKeys.length ? await rows<{ oid: string; vid: string; p: string; pay: number }>(sql`
    select tl.order_id as oid, tl.content_id as vid, tl.pk as p, tl.pay::float8 as pay
    from ${TL} join jsonb_to_recordset(${JSON.stringify(lineKeys)}::jsonb) as x(v text, p text) on x.v = tl.content_id and x.p = tl.pk
    where tl.valid and tl.content_type = 'Video'`) : [];

  for (const c of contacts) {
    const k = afterKey(c.u, c.p);
    const mk = (v: { id: string; ms: number; uncertain: boolean }): AfterVideo => {
      const mine = lines.filter((l) => l.vid === v.id && l.p === c.p);
      return { id: v.id, url: `https://www.tiktok.com/@${encodeURIComponent(c.u)}/video/${v.id}`, postedAt: new Date(v.ms).toISOString(), postedDay: dayKL(new Date(v.ms)), orders: new Set(mine.map((l) => l.oid)).size, sales: mine.reduce((n, l) => n + l.pay, 0), uncertain: v.uncertain };
    };
    const all = (kept.get(k) ?? []).map(mk).sort((a, b) => a.postedAt.localeCompare(b.postedAt));
    const sure = all.filter((v) => !v.uncertain);
    const sureIds = new Set(sure.map((v) => v.id));
    const mine = lines.filter((l) => sureIds.has(l.vid) && l.p === c.p);
    out.set(k, {
      creator: c.u, pk: c.p, contactId: c.id, at: new Date(c.ms).toISOString(), day: dayKL(new Date(c.ms)), channel: c.channel, by: c.by,
      videos: sure, uncertain: all.filter((v) => v.uncertain),
      orders: new Set(mine.map((l) => l.oid)).size, sales: mine.reduce((n, l) => n + l.pay, 0),
    });
  }
  return out;
}
