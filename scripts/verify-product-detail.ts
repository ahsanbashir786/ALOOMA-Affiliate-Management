// Checks the Products list and the product detail against the raw TikTok records, without using the screens' own queries.
// Run: DATABASE_URL=... npx tsx --conditions=react-server scripts/verify-product-detail.ts [productKey] [from] [to]
// With no product it checks the best-selling product of the default period (the last 28 days ending at the latest order).
import postgres from "postgres";
import { loadProductDetail } from "../src/lib/products/detail";
import { analyseProducts, resolvePeriod } from "../src/lib/products/analysis";

const db = postgres(process.env.DATABASE_URL!, { prepare: false, max: 2 });
let pass = 0, fail = 0;
const ok = (cond: boolean, msg: string) => { if (cond) pass++; else fail++; console.log(`${cond ? "PASS" : "FAIL"}  ${msg}`); };
const rm = (n: number) => `RM ${n.toFixed(2)}`;
const same = (a: number, b: number) => Math.abs(a - b) < 0.005;

/** The raw definition, written out from the TikTok tables: mapped to the product, not fully returned, no successful cancellation, Malaysia day. */
const RAW = (key: string, start: string, end: string) => db`
  select a.creator, a.order_id, a.content_id, a.content_type, coalesce(a.price, 0) * coalesce(a.quantity, 1) as pay
  from tt_affiliate_order_lines a
  join product_map pm on pm.product_id = a.product_id and pm.product_key = ${key}
  where a.creator is not null
    and not coalesce(a.fully_return, false)
    and not exists (select 1 from tt_cancellations c where c.order_id = a.order_id and c.status ~* '(success|complete|done)')
    and (a.created_at at time zone 'Asia/Kuala_Lumpur')::date between ${start}::date and ${end}::date`;

async function main() {
  const [, , argKey, from, to] = process.argv;
  const range = from && to ? { start: from, end: to } : undefined;
  const { period } = await resolvePeriod(range);
  const list = await analyseProducts(range);
  const key = argKey ?? [...list.products].filter((p) => p.key !== "unmapped").sort((a, b) => b.metrics.sales.now - a.metrics.sales.now)[0].key;
  const lp = list.products.find((p) => p.key === key);
  const d = await loadProductDetail(key, period);
  console.log(`Product ${d.name} (${key}) · ${period.start} – ${period.end} · before ${period.prevStart} – ${period.prevEnd}\n`);

  // 1) Totals: detail = raw records = Products list.
  const raw = await RAW(key, period.start, period.end);
  const rawPrev = await RAW(key, period.prevStart, period.prevEnd);
  const rawSales = raw.reduce((n, l) => n + Number(l.pay), 0), rawOrders = new Set(raw.map((l) => l.order_id)).size;
  const rawPrevSales = rawPrev.reduce((n, l) => n + Number(l.pay), 0), rawPrevOrders = new Set(rawPrev.map((l) => l.order_id)).size;
  ok(same(d.totals.sales.now, rawSales) && d.totals.orders.now === rawOrders, `detail totals = raw order lines: ${rm(d.totals.sales.now)} / ${d.totals.orders.now} orders vs ${rm(rawSales)} / ${rawOrders}`);
  ok(same(d.totals.sales.prev, rawPrevSales) && d.totals.orders.prev === rawPrevOrders, `period before = raw: ${rm(d.totals.sales.prev)} / ${d.totals.orders.prev} vs ${rm(rawPrevSales)} / ${rawPrevOrders}`);
  ok(!!lp && same(lp.metrics.sales.now, d.totals.sales.now) && lp.orders.now === d.totals.orders.now && same(lp.metrics.sales.prev, d.totals.sales.prev) && lp.orders.prev === d.totals.orders.prev, `Products list row = detail: ${rm(lp?.metrics.sales.now ?? 0)} / ${lp?.orders.now} orders (before ${rm(lp?.metrics.sales.prev ?? 0)} / ${lp?.orders.prev})`);
  const sumCreators = d.creators.reduce((n, c) => n + c.sales, 0);
  ok(same(sumCreators, d.totals.sales.now), `creator rows add up to the product total (${rm(sumCreators)})`);

  // 2) Every creator and every video against the raw lines.
  const byCreator = new Map<string, { pay: number; oids: Set<string>; content: Map<string, { pay: number; oids: Set<string> }> }>();
  for (const l of raw) {
    const c = byCreator.get(l.creator) ?? byCreator.set(l.creator, { pay: 0, oids: new Set(), content: new Map() }).get(l.creator)!;
    c.pay += Number(l.pay); c.oids.add(l.order_id);
    const k = l.content_id && /video/i.test(l.content_type ?? "") ? `video:${l.content_id}` : l.content_id && /live/i.test(l.content_type ?? "") ? `live:${l.content_id}` : "none";
    const v = c.content.get(k) ?? c.content.set(k, { pay: 0, oids: new Set() }).get(k)!;
    v.pay += Number(l.pay); v.oids.add(l.order_id);
  }
  let creatorBad = 0, videoBad = 0, videosChecked = 0;
  for (const [name, r] of byCreator) {
    const c = d.creators.find((x) => x.creator === name);
    if (!c || !same(c.sales, r.pay) || c.orders !== r.oids.size) { creatorBad++; if (creatorBad <= 3) console.log(`   mismatch @${name}: shown ${c ? `${rm(c.sales)}/${c.orders}` : "missing"} vs raw ${rm(r.pay)}/${r.oids.size}`); continue; }
    for (const [k, v] of r.content) {
      videosChecked++;
      const shown = c.videos.find((x) => `${x.kind === "none" ? "none" : `${x.kind}:${x.id}`}` === k);
      if (!shown || !same(shown.sales, v.pay) || shown.orders !== v.oids.size) { videoBad++; if (videoBad <= 3) console.log(`   video mismatch @${name} ${k}`); }
    }
  }
  ok(creatorBad === 0, `every selling creator matches the raw lines (${byCreator.size} creators)`);
  ok(videoBad === 0, `every video's orders and sales match the raw lines (${videosChecked} videos/LIVE/unlinked)`);
  ok(d.creators.every((c) => c.videos.every((v, i, a) => i === 0 || v.kind === "none" || a[i - 1].kind === "none" || a[i - 1].orders >= v.orders)), "videos are ranked by orders");

  // Case A: a creator who sells the product.
  const seller = d.creators.find((c) => c.orders > 0 && c.videos.some((v) => v.kind === "video"));
  if (seller) {
    const r = byCreator.get(seller.creator)!;
    console.log(`\nCase A · seller @${seller.creator}: ${seller.orders} orders, ${rm(seller.sales)}, ${seller.videos.length} rows`);
    for (const v of seller.videos.slice(0, 4)) console.log(`   ${v.kind} ${v.id ?? "-"} posted ${v.posted ?? "?"} ${v.older ? "(older)" : ""} → ${v.orders} orders ${rm(v.sales)}`);
    ok(same(seller.sales, r.pay) && seller.orders === r.oids.size, `seller @${seller.creator}: shown = raw (${rm(r.pay)}, ${r.oids.size} orders)`);
  } else ok(false, "Case A: no creator sells this product in these dates");

  // Case B: a creator who posted a tagged video in the period and sold nothing.
  const tagged = await db`
    select v.creator, v.video_id from tt_videos v
    where v.creator is not null and (v.posted_at at time zone 'Asia/Kuala_Lumpur')::date between ${period.start}::date and ${period.end}::date
      and exists (select 1 from jsonb_array_elements(coalesce(v.products, '[]'::jsonb)) p join product_map pm on pm.product_id = p->>'id' and pm.product_key = ${key})`;
  const noSale = tagged.find((t) => !byCreator.has(t.creator));
  if (noSale) {
    const c = d.creators.find((x) => x.creator === noSale.creator);
    const v = c?.videos.find((x) => x.id === noSale.video_id);
    console.log(`\nCase B · posted without selling @${noSale.creator}: video ${noSale.video_id}`);
    ok(!!c && c.orders === 0 && same(c.sales, 0) && !!v && v.orders === 0 && v.tagged, `@${noSale.creator} is listed with 0 orders and its tagged video shows 0 orders`);
  } else console.log("\nCase B · not found: every creator who posted a tagged video in these dates also sold (try other dates)");
  ok(tagged.every((t) => d.creators.find((c) => c.creator === t.creator)?.videos.some((v) => v.id === t.video_id)), `every tagged video posted in the dates is listed (${tagged.length})`);
  const older = d.creators.flatMap((c) => c.videos.filter((v) => v.older));
  ok(older.every((v) => v.orders > 0 && !!v.posted && v.posted < period.start), `older videos that still sold are included (${older.length}), each dated before the period with orders in it`);

  // Case C: a creator who sells several products: only this product's lines count.
  const multi = await db`
    select a.creator, count(distinct pm.product_key)::int as n, sum(coalesce(a.price, 0) * coalesce(a.quantity, 1))::float8 as all_pay
    from tt_affiliate_order_lines a join product_map pm on pm.product_id = a.product_id and pm.product_key not in ('excluded')
    where a.creator is not null and not coalesce(a.fully_return, false)
      and not exists (select 1 from tt_cancellations c where c.order_id = a.order_id and c.status ~* '(success|complete|done)')
      and (a.created_at at time zone 'Asia/Kuala_Lumpur')::date between ${period.start}::date and ${period.end}::date
    group by 1 having count(distinct pm.product_key) > 1 and bool_or(pm.product_key = ${key}) order by 3 desc limit 1`;
  if (multi[0]) {
    const m = multi[0], c = d.creators.find((x) => x.creator === m.creator)!, r = byCreator.get(m.creator)!;
    console.log(`\nCase C · multi-product @${m.creator}: ${m.n} products, all products ${rm(m.all_pay)}, this product ${rm(r.pay)}`);
    ok(same(c.sales, r.pay) && c.sales < m.all_pay - 0.005 && c.otherProducts === m.n - 1, `@${m.creator} shows only this product (${rm(c.sales)}) and ${c.otherProducts} other product(s) as context`);
  } else ok(false, "Case C: no creator sells this and another product in these dates");

  // Samples: counted only when the sample's own SKU is this product.
  const samples = await db`
    select r.creator, coalesce(pk.product_key, pr.product_key, 'unmapped') as pk,
      ((coalesce(o.delivered_at, case when o.status in ('DELIVERED', 'COMPLETED') then o.updated_at end, o.paid_at, o.created_at, r.first_seen_at)) at time zone 'Asia/Kuala_Lumpur')::date::text as day
    from tt_sample_requests r
    left join tt_orders o on o.order_id = r.order_id
    left join tt_skus k on k.sku_id = r.sku_id
    left join product_map pk on pk.product_id = k.product_id
    left join product_map pr on pr.product_id = r.product_id
    where r.creator is not null and r.order_id is not null and r.order_id !~ '^0*$'
      and coalesce(upper(r.status), '') !~ '(REJECT|EXPIRE)' and (coalesce(upper(r.status), '') !~ 'CANCEL' or upper(r.status) like '%UNFULFILL%')
      and coalesce(upper(o.status), '') <> 'CANCELLED'`;
  const inP = (s: { day?: string }) => !!s.day && s.day >= period.start && s.day <= period.end;
  const mine = new Map<string, number>();
  for (const s of samples) if (s.pk === key && inP(s)) mine.set(s.creator, (mine.get(s.creator) ?? 0) + 1);
  const wrong = d.creators.filter((c) => c.samples !== (mine.get(c.creator) ?? 0));
  ok(wrong.length === 0, `sample counts match the raw sample records of this product for every creator (${[...mine.values()].reduce((a, b) => a + b, 0)} samples)`);
  const otherOnly = samples.filter((s) => s.pk !== key && inP(s) && !mine.has(s.creator));
  const leaked = otherOnly.filter((s) => (d.creators.find((c) => c.creator === s.creator)?.samples ?? 0) > 0);
  ok(otherOnly.length > 0 && leaked.length === 0, `a sample of another product never counts here (${otherOnly.length} other-product samples checked, e.g. @${otherOnly[0]?.creator} · ${otherOnly[0]?.pk})`);

  console.log(`\n${pass} passed, ${fail} failed`);
  await db.end();
  process.exit(fail ? 1 : 0);
}
main().catch(async (e) => { console.error(e); await db.end(); process.exit(1); });
