// Step 3 check: the product Opportunities, recomputed straight from the raw TikTok tables (not the screen's queries) and compared.
// Run: DATABASE_URL=... SWR_OFF=1 npx tsx --conditions=react-server scripts/verify-step3.ts [productKey] [from] [to]
// With no arguments it checks every product, for the default dates and an earlier 28-day window.
import postgres from "postgres";
import { loadProductDetail } from "../src/lib/products/detail";
import { resolvePeriod, type Period } from "../src/lib/products/analysis";
import { FRESH_MIN_ORDERS, GRACE_DAYS, productOpportunities, type Opportunities } from "../src/lib/products/opportunities";
import { PRODUCTS } from "../src/lib/products/catalog";
import { addDaysISO } from "../src/lib/time";

const db = postgres(process.env.DATABASE_URL!, { prepare: false, max: 2 });
let pass = 0, fail = 0;
const ok = (c: boolean, m: string) => { if (c) pass++; else fail++; console.log(`${c ? "PASS" : "FAIL"}  ${m}`); };
const sameList = (a: string[], b: string[]) => a.length === b.length && a.every((x, i) => x === b[i]);
const sameSet = (a: string[], b: string[]) => sameList([...a].sort(), [...b].sort());
const DAY = (col: string) => db.unsafe(`(${col} at time zone 'Asia/Kuala_Lumpur')::date`);

/** Valid order lines of one product (raw definition) in a date window. */
const lines = (key: string, from: string, to: string) => db`
  select a.creator, a.order_id, a.content_id, a.content_type, coalesce(a.price,0)*coalesce(a.quantity,1) as pay, to_char(${DAY("a.created_at")}, 'YYYY-MM-DD') as day
  from tt_affiliate_order_lines a join product_map pm on pm.product_id = a.product_id and pm.product_key = ${key}
  where a.creator is not null and not coalesce(a.fully_return,false)
    and not exists (select 1 from tt_cancellations c where c.order_id = a.order_id and c.status ~* '(success|complete|done)')
    and ${DAY("a.created_at")} between ${from}::date and ${to}::date`;

/** The three lists, from raw tables only. */
async function raw(key: string, p: Period) {
  const now = await lines(key, p.start, p.end), prev = await lines(key, p.prevStart, p.prevEnd);
  // Posting days of every video of this product: tagged ones, and any that sold it.
  const vids = await db`select v.video_id as id, v.creator, to_char(${DAY("v.posted_at")}, 'YYYY-MM-DD') as posted,
      exists (select 1 from jsonb_array_elements(coalesce(v.products,'[]'::jsonb)) x join product_map pm on pm.product_id = x->>'id' and pm.product_key = ${key}) as tagged
    from tt_videos v where v.creator is not null and v.posted_at is not null`;
  const posted = new Map(vids.map((v) => [v.id as string, v]));
  const inNow = (d: string) => d >= p.start && d <= p.end;
  // A creator "posted new" if a video tagged with this product, or one that sold it in the dates, was posted in the dates.
  const newPoster = new Set<string>();
  for (const v of vids) if (v.tagged && inNow(v.posted)) newPoster.add(v.creator);
  for (const l of now) if (/video/i.test(l.content_type ?? "") && l.content_id && posted.has(l.content_id) && inNow(posted.get(l.content_id)!.posted)) newPoster.add(l.creator);

  const perVid = new Map<string, { creator: string; id: string; orders: Set<string>; sales: number; posted: string }>();
  for (const l of now) {
    if (!/video/i.test(l.content_type ?? "") || !l.content_id) continue;
    const v = posted.get(l.content_id); if (!v || v.posted >= p.start) continue;
    const k = `${l.creator}|${l.content_id}`;
    const e = perVid.get(k) ?? (perVid.set(k, { creator: l.creator, id: l.content_id, orders: new Set(), sales: 0, posted: v.posted }), perVid.get(k)!);
    e.orders.add(l.order_id); e.sales += Number(l.pay);
  }
  const best = new Map<string, { id: string; orders: number; sales: number }>();
  for (const e of perVid.values()) {
    if (newPoster.has(e.creator)) continue;
    const b = best.get(e.creator), o = e.orders.size;
    if (!b || o > b.orders || (o === b.orders && e.sales > b.sales)) best.set(e.creator, { id: e.id, orders: o, sales: e.sales });
  }
  const fresh = [...best.entries()].filter(([, b]) => b.orders >= FRESH_MIN_ORDERS)
    .sort((a, b) => b[1].orders - a[1].orders || b[1].sales - a[1].sales || a[0].localeCompare(b[0])).map(([c, b]) => `${c}|${b.id}|${b.orders}`);

  const sellNow = new Set(now.map((l) => l.creator));
  const pv = new Map<string, { o: Set<string>; s: number }>();
  for (const l of prev) { const e = pv.get(l.creator) ?? (pv.set(l.creator, { o: new Set(), s: 0 }), pv.get(l.creator)!); e.o.add(l.order_id); e.s += Number(l.pay); }
  const reconnect = [...pv.entries()].filter(([c]) => !sellNow.has(c))
    .sort((a, b) => b[1].s - a[1].s || b[1].o.size - a[1].o.size || a[0].localeCompare(b[0])).map(([c, e]) => `${c}|${e.o.size}|${e.s.toFixed(2)}`);

  const soldVid = new Set(now.filter((l) => l.content_id).map((l) => l.content_id as string));
  const last = addDaysISO(p.end, -GRACE_DAYS);
  const review = vids.filter((v) => v.tagged && inNow(v.posted) && v.posted <= last && !soldVid.has(v.id)).map((v) => `${v.creator}|${v.id}`);
  const tooNew = vids.filter((v) => v.tagged && inNow(v.posted) && v.posted > last && !soldVid.has(v.id)).length;
  return { fresh, reconnect, review, tooNew, prevCreators: new Set(pv.keys()) };
}

const screen = (o: Opportunities) => ({
  fresh: o.fresh.map((x) => `${x.creator}|${x.video.id}|${x.video.orders}`),
  reconnect: o.reconnect.map((x) => `${x.creator}|${x.prevOrders}|${x.prevSales.toFixed(2)}`),
  review: o.review.map((x) => `${x.creator}|${x.video.id}`),
});

async function check(key: string, period: Period) {
  const d = await loadProductDetail(key, period);
  const o = productOpportunities(d, period, false);
  const s = screen(o), r = await raw(key, period);
  const tag = `${key} ${period.start}–${period.end}`;
  ok(sameList(s.fresh, r.fresh), `${tag}: Fresh Video = raw, same order (${s.fresh.length})`);
  ok(sameList(s.reconnect, r.reconnect), `${tag}: Reconnect = raw, same order (${s.reconnect.length})`);
  ok(sameSet(s.review, r.review) && o.notes.tooNew === r.tooNew, `${tag}: Review = raw (${s.review.length}; ${o.notes.tooNew} too new held back)`);
  ok(o.review.every((x, i, a) => i === 0 || a[i - 1].daysLive >= x.daysLive) && o.review.every((x) => x.daysLive >= GRACE_DAYS), `${tag}: Review ranked by days live, none under ${GRACE_DAYS} days`);
  return { o, d };
}

async function main() {
  const [, , argKey, from, to] = process.argv;
  const { period } = await resolvePeriod(from && to ? { start: from, end: to } : undefined);
  const earlier = (await resolvePeriod({ start: addDaysISO(period.start, -28), end: addDaysISO(period.start, -1) })).period;
  const keys = argKey ? [argKey] : PRODUCTS.map((p) => p.key);
  const results = new Map<string, Opportunities>();
  for (const k of keys) for (const p of argKey ? [period] : [period, earlier]) results.set(`${k}|${p.start}`, (await check(k, p)).o);

  // Changing the product or the dates changes the lists (they are recalculated, not cached).
  if (!argKey) {
    const sig = (o: Opportunities) => JSON.stringify(screen(o));
    const a = results.get(`${keys[0]}|${period.start}`)!, b = keys.map((k) => results.get(`${k}|${period.start}`)!).find((x) => sig(x) !== sig(a));
    ok(!!b, "another product gives different opportunities for the same dates");
    ok(keys.some((k) => sig(results.get(`${k}|${period.start}`)!) !== sig(results.get(`${k}|${earlier.start}`)!)), "other dates give different opportunities for the same product");
  }

  // Isolation: creators who sold ANOTHER product in the period before (and not this one) are never in Reconnect,
  // and every suggested video is this product's own.
  for (const k of keys.slice(0, argKey ? 1 : 4)) {
    const o = results.get(`${k}|${period.start}`)!;
    const others = await db`select distinct a.creator from tt_affiliate_order_lines a join product_map pm on pm.product_id = a.product_id and pm.product_key <> ${k}
      where a.creator is not null and ${DAY("a.created_at")} between ${period.prevStart}::date and ${period.prevEnd}::date`;
    const own = (await raw(k, period)).prevCreators;
    const onlyOther = others.map((x) => x.creator as string).filter((c) => !own.has(c));
    ok(o.reconnect.every((x) => !onlyOther.includes(x.creator)) && onlyOther.length > 0, `${k}: none of the ${onlyOther.length} creators who sold only other products before is in Reconnect`);
    const ids = [...o.fresh.map((x) => x.video.id), ...o.review.map((x) => x.video.id)].filter(Boolean) as string[];
    const bad = ids.length ? await db`select v.video_id from tt_videos v where v.video_id in ${db(ids)}
      and not exists (select 1 from jsonb_array_elements(coalesce(v.products,'[]'::jsonb)) x join product_map pm on pm.product_id = x->>'id' and pm.product_key = ${k})
      and not exists (select 1 from tt_affiliate_order_lines a join product_map pm on pm.product_id = a.product_id and pm.product_key = ${k} where a.content_id = v.video_id)` : [];
    ok(bad.length === 0, `${k}: all ${ids.length} suggested videos are tagged with, or sold, this product`);
  }

  // Lifetime: nothing to compare with, so Reconnect and Fresh Video are empty.
  const k0 = keys[0];
  const lp = (await resolvePeriod({ start: "2000-01-01", end: period.end })).period;
  const lo = productOpportunities(await loadProductDetail(k0, lp), lp, true);
  ok(lo.reconnect.length === 0 && lo.fresh.length === 0 && lo.notes.lifetime, `${k0} Lifetime: Reconnect and Fresh Video are empty with a note`);

  console.log(`\n${pass} passed, ${fail} failed`);
  await db.end(); process.exit(fail ? 1 : 0);
}
main().catch(async (e) => { console.error(e); await db.end(); process.exit(1); });
