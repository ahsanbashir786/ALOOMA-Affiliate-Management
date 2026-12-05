import "server-only";
import { sql } from "drizzle-orm";
import { rows } from "@/lib/sql";
import { ensureAffLines } from "@/lib/creators/aff-lines";
import { kd, PK_LISTING, TL } from "@/lib/creators/sql";
import { SAMPLE_SHIPPED_SQL, hasOrderSql } from "@/lib/creators/sample-status";
import { addDaysISO, daysBetweenISO } from "@/lib/time";

/**
 * Affiliate Portal · one product. Everything comes from synced TikTok data, with the same rules as the rest of the app:
 *  - Sales / orders: valid affiliate order lines of this product (not cancelled, not fully returned; sales = price × quantity), Malaysia days.
 *  - Content: videos tagged with the product in TikTok's video list (V), and any video or LIVE that sold it (L = LIVE).
 *    A video's date is its posting day; a LIVE's date is its start day (or its first sale when the LIVE is not in the list).
 *  - Samples: sample requests of this product that were shipped (not rejected, expired or cancelled), dated by delivery (else order) day.
 *  - Creators: anyone with a sample, content or a sale of this product.
 * Lifetime = no start. Otherwise the comparison is the period of the same length just before.
 */
/** Products are added to the Affiliate Portal one at a time, once each is settled. */
export const PORTAL_PRODUCTS = ["mp_nwp"];

export type Ch = "V" | "L";
export type Mix = "V" | "L" | "LV" | null;
export type Range = { start: string | null; end: string; prevStart: string | null; prevEnd: string | null; days: number | null };
export type Split = { total: number; V: number; L: number; LV: number; none?: number };
export type Kpi = { now: number; prev: number | null };
export type Point = { label: string; from: string; sales: number; content: number };

export type PContent = {
  id: string; ch: Ch; creator: string; day: string | null; url: string;
  orders: number; gmv: number; prevGmv: number | null; everSold: boolean; firstSale: string | null;
  orders14: number; status: ContentStatus[];
};
export type ContentStatus = "selling" | "best" | "steady" | "fading" | "quiet" | "nosale";
export type PCreator = {
  username: string; level: number | null; phone: string | null; mix: Mix;
  sample: { sku: string; day: string; more: number } | null;
  posted: { V: number; L: number; last: string | null };
  orders: { V: number; L: number }; gmv: { V: number; L: number }; prevGmv: number | null;
  group: "selling" | "nosale" | "pending";
  status: "Pending" | "No Sale" | "Quiet" | "New" | "Growing" | "Fading" | "Steady";
  content: PContent[];
};
export type PortalProduct = {
  pk: string; range: Range; dataEnd: string | null;
  kpi: { sales: Kpi; orders: Kpi; samples: Kpi };
  creators: { now: Split; prev: Split | null }; activeCreators: { now: Split; prev: Split | null };
  content: { now: Split; prev: Split | null }; activeContent: { now: Split; prev: Split | null };
  chart: Point[];
  creatorList: PCreator[]; contentList: PContent[];
};

type Line = { creator: string; oid: string; cid: string | null; ch: Ch; day: string; pay: number };

const mixOf = (v: boolean, l: boolean): Mix => (v && l ? "LV" : v ? "V" : l ? "L" : null);
const split = (m: Map<string, Mix>): Split => { const s: Split = { total: m.size, V: 0, L: 0, LV: 0, none: 0 }; for (const x of m.values()) { if (x) s[x]++; else s.none!++; } return s; };

export function resolvePortalRange(from: string | undefined, to: string | undefined, today: string, lifetimeFrom: string): Range {
  const ok = (d?: string) => !!d && /^\d{4}-\d{2}-\d{2}$/.test(d);
  let end = ok(to) && to! <= today ? to! : today;
  let start: string | null = ok(from) ? from! : addDaysISO(today, -29);
  if (!ok(from) && ok(to)) start = addDaysISO(end, -29);
  if (start && start <= lifetimeFrom) start = null;
  if (start && start > end) [start, end] = [end, start];
  if (!start) return { start: null, end, prevStart: null, prevEnd: null, days: null };
  const days = daysBetweenISO(start, end) + 1;
  const prevEnd = addDaysISO(start, -1);
  return { start, end, prevStart: addDaysISO(prevEnd, -(days - 1)), prevEnd, days };
}

export async function loadPortalProduct(pk: string, range: Range): Promise<PortalProduct> {
  await ensureAffLines();
  const D = kd("tl.created_at");
  const [lines, videos, lives, samples, cov] = await Promise.all([
    rows<Line & { ct: string }>(sql`
      select tl.creator, tl.order_id as oid, tl.content_id as cid, tl.content_type as ct, to_char(${D}, 'YYYY-MM-DD') as day, tl.pay::float8 as pay
      from ${TL} where tl.pk = ${pk} and tl.valid and tl.creator is not null and ${D} <= ${range.end}::date`),
    rows<{ id: string; creator: string; day: string }>(sql`
      select v.video_id as id, v.creator, to_char(min(${kd("v.posted_at")}), 'YYYY-MM-DD') as day
      from tt_videos v cross join lateral jsonb_array_elements(coalesce(v.products, '[]'::jsonb)) p
      where v.posted_at is not null and v.creator is not null and ${sql.raw(PK_LISTING("p->>'id'"))} = ${pk} and ${kd("v.posted_at")} <= ${range.end}::date
      group by v.video_id, v.creator`),
    rows<{ id: string; day: string }>(sql`select live_id as id, to_char(${kd("started_at")}, 'YYYY-MM-DD') as day from tt_lives where started_at is not null`),
    rows<{ creator: string; sku: string; day: string }>(sql`
      select z.creator, z.sku, z.day from (
        select r.creator, coalesce(nullif(k.seller_sku, ''), nullif(r.sku_name, ''), 'Sample') as sku, ${sql.raw(PK_LISTING("coalesce(k.product_id, r.product_id)"))} as pk,
          to_char(${kd("coalesce(o.delivered_at, case when o.status in ('DELIVERED', 'COMPLETED') then o.updated_at end, o.paid_at, o.created_at, r.first_seen_at)")}, 'YYYY-MM-DD') as day
        from tt_sample_requests r left join tt_orders o on o.order_id = r.order_id left join tt_skus k on k.sku_id = r.sku_id
        where r.creator is not null and ${sql.raw(hasOrderSql("r"))} and ${sql.raw(SAMPLE_SHIPPED_SQL)} and coalesce(upper(o.status), '') <> 'CANCELLED'
      ) z where z.pk = ${pk} and z.day <= ${range.end} order by z.day desc`),
    rows<{ d: string | null }>(sql`select to_char(max(${kd("created_at")}), 'YYYY-MM-DD') as d from tt_affiliate_order_lines`),
  ]);
  const L: Line[] = lines.map((l) => ({ ...l, ch: l.ct === "Livestream" ? "L" : "V" }));
  const inNow = (d: string | null) => !!d && (range.start == null || d >= range.start) && d <= range.end;
  const inPrev = (d: string | null) => !!d && range.prevStart != null && d >= range.prevStart && d <= range.prevEnd!;
  // Status window: the range, or for Lifetime the last 30 days to the end (so Growing / Fading still mean something).
  const sw = range.start ? range : resolvePortalRange(addDaysISO(range.end, -29), range.end, range.end, "2000-01-01");
  const inSw = (d: string) => d >= sw.start! && d <= sw.end;
  const inSwPrev = (d: string) => d >= sw.prevStart! && d <= sw.prevEnd!;

  // ── Content ──
  const liveDay = new Map(lives.map((l) => [l.id, l.day]));
  const content = new Map<string, PContent>();
  const add = (id: string, ch: Ch, creator: string, day: string | null) => {
    if (!content.has(id)) content.set(id, { id, ch, creator, day, url: ch === "V" ? `https://www.tiktok.com/@${encodeURIComponent(creator)}/video/${encodeURIComponent(id)}` : `https://www.tiktok.com/@${encodeURIComponent(creator)}`, orders: 0, gmv: 0, prevGmv: range.start ? 0 : null, everSold: false, firstSale: null, orders14: 0, status: [] });
    return content.get(id)!;
  };
  for (const v of videos) add(v.id, "V", v.creator, v.day);
  const oNow = new Map<string, Set<string>>(), swNow = new Map<string, number>(), swPrev = new Map<string, number>();
  for (const l of L) {
    if (!l.cid) continue;
    const c = content.get(l.cid) ?? add(l.cid, l.ch, l.creator, l.ch === "L" ? liveDay.get(l.cid) ?? null : null);
    c.everSold = true;
    if (!c.firstSale || l.day < c.firstSale) c.firstSale = l.day;
    if (inNow(l.day)) { c.gmv += l.pay; (oNow.get(c.id) ?? oNow.set(c.id, new Set()).get(c.id)!).add(l.oid); }
    if (inPrev(l.day)) c.prevGmv = (c.prevGmv ?? 0) + l.pay;
    if (inSw(l.day)) swNow.set(c.id, (swNow.get(c.id) ?? 0) + l.pay);
    if (inSwPrev(l.day)) swPrev.set(c.id, (swPrev.get(c.id) ?? 0) + l.pay);
  }
  for (const c of content.values()) { c.orders = oNow.get(c.id)?.size ?? 0; if (!c.day) c.day = c.firstSale; }
  // Content status (filters may overlap): judged on the status window.
  const selling = [...content.values()].filter((c) => (swNow.get(c.id) ?? 0) > 0);
  const cut = [...selling].sort((a, b) => (swNow.get(b.id) ?? 0) - (swNow.get(a.id) ?? 0))[Math.max(0, Math.ceil(selling.length * 0.2) - 1)];
  const bestMin = cut ? swNow.get(cut.id) ?? 0 : Infinity;
  for (const c of content.values()) {
    const n = swNow.get(c.id) ?? 0, p = swPrev.get(c.id) ?? 0, soldBefore = !!c.firstSale && c.firstSale < sw.start!;
    if (n > 0) c.status.push("selling");
    if (n > 0 && n >= bestMin && c.day && daysBetweenISO(c.day, sw.end) >= 30) c.status.push("best");
    if (n > 0 && p > 0 && n >= p * 0.8) c.status.push("steady");
    if (p > 0 && n < p * 0.8) c.status.push("fading");
    if (n === 0 && soldBefore) c.status.push("quiet");
    if (!c.everSold) c.status.push("nosale");
  }

  // ── Creators ──
  const names = [...new Set([...samples.map((x) => x.creator), ...[...content.values()].map((x) => x.creator), ...L.map((x) => x.creator)])];
  const meta = names.length ? await rows<{ u: string; level: number | null; phone: string | null }>(sql`
    select x.u, (select max(p.level) from tt_creator_profiles p where lower(p.username) = lower(x.u))::int as level, (select c.phone from creators c where c.username = x.u) as phone
    from jsonb_array_elements_text(${JSON.stringify(names)}::jsonb) as x(u)`) : [];
  const metaBy = new Map(meta.map((m) => [m.u, m]));
  const cr = new Map<string, PCreator & { ever: boolean; first: string | null; swN: number; swP: number; chs: Set<Ch> }>();
  const C = (u: string) => cr.get(u) ?? cr.set(u, { username: u, level: metaBy.get(u)?.level ?? null, phone: metaBy.get(u)?.phone ?? null, mix: null, sample: null, posted: { V: 0, L: 0, last: null }, orders: { V: 0, L: 0 }, gmv: { V: 0, L: 0 }, prevGmv: range.start ? 0 : null, group: "pending", status: "Pending", content: [], ever: false, first: null, swN: 0, swP: 0, chs: new Set() }).get(u)!;
  for (const s of samples) { const c = C(s.creator); if (!c.sample) c.sample = { sku: s.sku, day: s.day, more: 0 }; else c.sample.more++; }
  for (const k of content.values()) {
    const c = C(k.creator); c.content.push(k); c.chs.add(k.ch);
    if (inNow(k.day)) c.posted[k.ch]++;
    if (k.day && (!c.posted.last || k.day > c.posted.last)) c.posted.last = k.day;
  }
  const crOrders = new Map<string, { V: Set<string>; L: Set<string> }>();
  for (const l of L) {
    const c = C(l.creator); c.ever = true; c.chs.add(l.ch);
    if (!c.first || l.day < c.first) c.first = l.day;
    if (inNow(l.day)) { c.gmv[l.ch] += l.pay; const o = crOrders.get(c.username) ?? crOrders.set(c.username, { V: new Set(), L: new Set() }).get(c.username)!; o[l.ch].add(l.oid); }
    if (inPrev(l.day)) c.prevGmv = (c.prevGmv ?? 0) + l.pay;
    if (inSw(l.day)) c.swN += l.pay;
    if (inSwPrev(l.day)) c.swP += l.pay;
  }
  for (const c of cr.values()) {
    const o = crOrders.get(c.username); c.orders = { V: o?.V.size ?? 0, L: o?.L.size ?? 0 };
    c.mix = mixOf(c.chs.has("V"), c.chs.has("L"));
    c.group = c.ever ? "selling" : c.content.length ? "nosale" : "pending";
    c.status = c.group === "pending" ? "Pending" : c.group === "nosale" ? "No Sale" : c.swN === 0 ? "Quiet" : c.first && c.first >= sw.start! ? "New" : c.swP > 0 && c.swN >= c.swP * 1.2 ? "Growing" : c.swP > 0 && c.swN <= c.swP * 0.8 ? "Fading" : "Steady";
    c.content.sort((a, b) => (b.day ?? "").localeCompare(a.day ?? ""));
  }

  // ── Headline figures ──
  const sum = (f: (d: string) => boolean) => { let s = 0; const o = new Set<string>(); for (const l of L) if (f(l.day)) { s += l.pay; o.add(l.oid); } return { s, o: o.size }; };
  const now = sum(inNow), prev = range.start ? sum(inPrev) : null;
  const sampN = samples.filter((s) => inNow(s.day)).length, sampP = range.start ? samples.filter((s) => inPrev(s.day)).length : null;
  const people = (f: (d: string | null) => boolean) => {
    const all = new Map<string, { v: boolean; l: boolean }>(), act = new Map<string, { v: boolean; l: boolean }>();
    const t = (m: typeof all, u: string, ch: Ch | null) => { const x = m.get(u) ?? m.set(u, { v: false, l: false }).get(u)!; if (ch === "V") x.v = true; if (ch === "L") x.l = true; };
    for (const s of samples) if (f(s.day)) t(all, s.creator, null);
    for (const k of content.values()) if (f(k.day)) t(all, k.creator, k.ch);
    for (const l of L) if (f(l.day)) { t(all, l.creator, l.ch); t(act, l.creator, l.ch); }
    const toMix = (m: typeof all) => new Map([...m].map(([u, x]) => [u, mixOf(x.v, x.l)]));
    return { all: split(toMix(all)), act: split(toMix(act)) };
  };
  const contentSplit = (f: (d: string | null) => boolean) => {
    const all: Split = { total: 0, V: 0, L: 0, LV: 0 }, act: Split = { total: 0, V: 0, L: 0, LV: 0 };
    for (const k of content.values()) if (f(k.day)) { all.total++; all[k.ch]++; }
    const sold = new Map<string, Ch>(); for (const l of L) if (l.cid && f(l.day)) sold.set(l.cid, l.ch);
    for (const ch of sold.values()) { act.total++; act[ch]++; }
    return { all, act };
  };
  const pN = people(inNow), pP = range.start ? people(inPrev) : null;
  const cN = contentSplit(inNow), cP = range.start ? contentSplit(inPrev) : null;

  // ── Chart: sales over time, with content posted (days; weeks over 92 days; months over 2 years) ──
  const first = range.start ?? [...L.map((l) => l.day), ...[...content.values()].map((c) => c.day ?? "9999")].sort()[0] ?? range.end;
  const last = cov[0]?.d && cov[0].d < range.end ? cov[0].d : range.end; // stop at the last synced day
  const span = daysBetweenISO(first, last) + 1;
  const step = span <= 92 ? 1 : span <= 730 ? 7 : 30;
  const chart: Point[] = [];
  for (let d = first; d <= last; d = addDaysISO(d, step)) chart.push({ label: d, from: d, sales: 0, content: 0 });
  const slot = (d: string) => Math.floor(daysBetweenISO(first, d) / step);
  for (const l of L) if (l.day >= first && inNow(l.day)) { const p = chart[slot(l.day)]; if (p) p.sales += l.pay; }
  for (const k of content.values()) if (k.day && k.day >= first && inNow(k.day)) { const p = chart[slot(k.day)]; if (p) p.content++; }

  const strip = ({ ever, first, swN, swP, chs, ...c }: PCreator & { ever: boolean; first: string | null; swN: number; swP: number; chs: Set<Ch> }): PCreator => { void ever; void first; void swN; void swP; void chs; return c; };
  const creatorList = [...cr.values()].sort((a, b) => (b.gmv.V + b.gmv.L) - (a.gmv.V + a.gmv.L) || b.swN - a.swN || (b.posted.last ?? "").localeCompare(a.posted.last ?? "") || a.username.localeCompare(b.username)).map(strip);
  const contentList = [...content.values()].sort((a, b) => b.gmv - a.gmv || (b.day ?? "").localeCompare(a.day ?? ""));
  return {
    pk, range, dataEnd: cov[0]?.d ?? null,
    kpi: { sales: { now: now.s, prev: prev?.s ?? null }, orders: { now: now.o, prev: prev?.o ?? null }, samples: { now: sampN, prev: sampP } },
    creators: { now: pN.all, prev: pP?.all ?? null }, activeCreators: { now: pN.act, prev: pP?.act ?? null },
    content: { now: cN.all, prev: cP?.all ?? null }, activeContent: { now: cN.act, prev: cP?.act ?? null },
    chart, creatorList, contentList,
  };
}
