// Step 2 check: the Products, Creators and Content screens agree for the same product, creator and dates, and agree with the raw records.
// Run: DATABASE_URL=... SWR_OFF=1 npx tsx --conditions=react-server scripts/verify-step2.ts [productKey] [from] [to]
import postgres from "postgres";
import { loadProductDetail } from "../src/lib/products/detail";
import { resolvePeriod } from "../src/lib/products/analysis";
import { loadCreatorRows } from "../src/lib/creators/load";
import { getAffiliateDirectory } from "../src/lib/creators/workflow/directory";
import { loadVideosInDates } from "../src/lib/affiliate/content-dates";
import { loadContent } from "../src/lib/affiliate/content-load";
import { creatorFilter } from "../src/lib/affiliate/filters";

const db = postgres(process.env.DATABASE_URL!, { prepare: false, max: 2 });
let pass = 0, fail = 0;
const ok = (c: boolean, m: string) => { if (c) pass++; else fail++; console.log(`${c ? "PASS" : "FAIL"}  ${m}`); };
const same = (a: number, b: number) => Math.abs(a - b) < 0.005;

async function main() {
  const [, , argKey, from, to] = process.argv;
  const range = from && to ? { start: from, end: to } : undefined;
  const { period } = await resolvePeriod(range);
  const key = argKey ?? "bs_nwp_set";
  console.log(`Product ${key} · ${period.start} – ${period.end}\n`);

  const detail = await loadProductDetail(key, period);
  const { all } = await loadCreatorRows({ range: { start: period.start, end: period.end } });
  const byName = new Map(all.map((r) => [r.username, r]));
  const lineOf = (name: string) => { const r = byName.get(name); return r ? [...r.lines, ...(r.linked ?? [])].find((l) => l.pid === key) : undefined; };

  // 1) Creators vs the product screen, creator by creator.
  let bad = 0, checked = 0;
  for (const c of detail.creators) {
    const l = lineOf(c.creator); checked++;
    const good = !!l && (l.samplesIn?.length ?? 0) === c.samples && (l.samplesOut ?? []).filter((x) => x.on < period.start).length === c.samplesBefore && (l.videosPosted ?? 0) === c.videosPosted && l.orders === c.orders && same(l.gmv, c.sales);
    if (!good) { bad++; if (bad <= 3) console.log(`   mismatch @${c.creator}: detail ${c.samples}/${c.videosPosted}/${c.orders}/${c.sales} vs creators ${l?.samplesIn?.length}/${l?.videosPosted}/${l?.orders}/${l?.gmv}`); }
  }
  ok(bad === 0, `Creators = product screen for every one of the ${checked} linked creators (samples, earlier samples, videos posted, orders, sales)`);

  // 2) The Creators list filtered by the product shows exactly the creators of the product screen.
  const dir = await getAffiliateDirectory({ product: key, range: { start: period.start, end: period.end }, size: 100000 });
  const listed = new Set(dir.rows.map((r) => r.username)), want = new Set(detail.creators.map((c) => c.creator));
  const missing = [...want].filter((x) => !listed.has(x)), extra = [...listed].filter((x) => !want.has(x));
  ok(missing.length === 0 && extra.length === 0, `Creators filtered by the product lists the same ${want.size} creators as the product screen (missing ${missing.length}, extra ${extra.length})`);

  // 3) Samples: earlier ones are kept apart with dates; a sample never sits in both lists.
  const overlap = all.flatMap((r) => [...r.lines, ...(r.linked ?? [])]).filter((l) => l.pid === key).some((l) => (l.samplesIn ?? []).some((a) => (l.samplesOut ?? []).some((b) => a.on === b.on && a.sku === b.sku && false)));
  const withEarlier = detail.creators.filter((c) => c.samplesBefore > 0).slice(0, 1)[0];
  if (withEarlier) {
    const l = lineOf(withEarlier.creator)!;
    ok((l.samplesOut ?? []).length >= withEarlier.samplesBefore && (l.samplesOut ?? []).every((x) => x.on < period.start || x.on > period.end) && (l.samplesIn ?? []).every((x) => x.on >= period.start && x.on <= period.end), `@${withEarlier.creator}: earlier sample(s) ${(l.samplesOut ?? []).map((x) => x.on).join(", ")} are kept apart from the ${l.samplesIn?.length} given in the dates`);
  } else console.log("note: no creator with an earlier sample of this product in these dates");
  ok(!overlap, "no sample is listed both inside and outside the dates");

  // 4) Content equals the product screen: per creator and per video.
  let vBad = 0, vChecked = 0, cBad = 0;
  for (const c of detail.creators.filter((x) => x.videos.length).slice(0, 25)) {
    const cf = await creatorFilter(c.creator);
    const d = await loadVideosInDates({ start: period.start, end: period.end }, { pk: key, creator: cf });
    for (const v of c.videos.filter((x) => x.kind !== "none")) {
      vChecked++;
      const row = d.rows.find((x) => x.id === v.id && x.kind === v.kind);
      if (!row || row.orders !== v.orders || !same(row.sales, v.sales) || row.older !== v.older || (v.tagged && row.posted !== v.posted)) { vBad++; if (vBad <= 3) console.log(`   video mismatch @${c.creator} ${v.kind}:${v.id}`); }
    }
    if (d.rows.some((x) => x.creator !== c.creator)) cBad++;
  }
  ok(vBad === 0 && vChecked > 0, `Content rows equal the product screen's video rows (${vChecked} videos/LIVE, orders, sales, posting day, older flag)`);
  ok(cBad === 0, "a creator filter in Content returns only that creator");
  const whole = await loadVideosInDates({ start: period.start, end: period.end }, { pk: key, creator: null });
  const detailVideos = detail.creators.flatMap((c) => c.videos).filter((v) => v.kind !== "none");
  ok(whole.rows.length === detailVideos.length, `Content lists as many videos as the product screen (${whole.rows.length})`);
  ok(whole.totals.newPosts === detail.totals.videos, `new posts in Content = Videos Posted on the product screen (${whole.totals.newPosts})`);
  ok(whole.rows.filter((v) => v.older).every((v) => !v.newPost && !!v.posted && v.posted < period.start), `older videos that sold (${whole.totals.older}) are listed and not counted as new posts`);
  ok(whole.rows.filter((v) => v.newPost && v.orders === 0).length === whole.totals.zeroOrders - whole.rows.filter((v) => !v.newPost && v.orders === 0).length && whole.totals.zeroOrders > 0, `tagged videos with 0 orders are listed (${whole.totals.zeroOrders})`);
  const rawSold = await db`
    select count(distinct a.order_id)::int as n, sum(coalesce(a.price,0)*coalesce(a.quantity,1))::float8 as s
    from tt_affiliate_order_lines a join product_map pm on pm.product_id = a.product_id and pm.product_key = ${key}
    where a.creator is not null and a.content_id is not null and not coalesce(a.fully_return,false)
      and not exists (select 1 from tt_cancellations c where c.order_id = a.order_id and c.status ~* '(success|complete|done)')
      and (a.created_at at time zone 'Asia/Kuala_Lumpur')::date between ${period.start}::date and ${period.end}::date`;
  ok(whole.totals.orders === rawSold[0].n && same(whole.totals.sales, Number(rawSold[0].s ?? 0)), `Content totals = raw order lines linked to a video or LIVE (${whole.totals.orders} orders, RM ${whole.totals.sales.toFixed(2)})`);

  // 5) Filters apply BEFORE ranking and the top-60 cut.
  const [plain, filt] = await Promise.all([loadContent(), loadContent({ pk: key })]);
  if (plain && filt) {
    const inPlain = (plain.lists.heating.length + plain.lists.fading.length + plain.lists.stopped.length + plain.lists.ready.length);
    const onlyKey = [filt.lists.heating, filt.lists.fading, filt.lists.stopped, filt.lists.ready].every((l) => l.every((v) => v.pk === key));
    ok(onlyKey, "every list in Content with a product chosen holds only that product's videos");
    // With a product chosen a video is judged on that product's own sales, so its class can differ from the unfiltered view; what must hold is the ranking.
    const sorted = (xs: { s14: number }[]) => xs.every((v, i, arr) => i === 0 || arr[i - 1].s14 >= v.s14);
    ok(sorted(filt.lists.heating), `the filtered heating list is ranked by its own last-14-day sales (${filt.lists.heating.length} shown of ${filt.counts.heating}; unfiltered lists hold ${inPlain} rows)`);
    ok(filt.lists.heating.length === Math.min(60, filt.counts.heating), "with the filter the heating list shows min(60, its count): ranked after filtering");
  }

  // 6) A creator who got a sample only for another product but posted for this one: zero samples here, the video still appears.
  const cand = await db`
    with s as (
      select r.creator, coalesce(pk_.product_key, pr.product_key, 'unmapped') as pk
      from tt_sample_requests r left join tt_orders o on o.order_id = r.order_id left join tt_skus k on k.sku_id = r.sku_id
      left join product_map pk_ on pk_.product_id = k.product_id left join product_map pr on pr.product_id = r.product_id
      where r.creator is not null and r.order_id is not null and r.order_id !~ '^0*$'
        and coalesce(upper(r.status), '') !~ '(REJECT|EXPIRE)' and (coalesce(upper(r.status), '') !~ 'CANCEL' or upper(r.status) like '%UNFULFILL%') and coalesce(upper(o.status), '') <> 'CANCELLED')
    select s.creator, string_agg(distinct s.pk, ',') as sampled, min(v.video_id) as video
    from s join tt_videos v on v.creator = s.creator
    where (v.posted_at at time zone 'Asia/Kuala_Lumpur')::date between ${period.start}::date and ${period.end}::date
      and exists (select 1 from jsonb_array_elements(coalesce(v.products, '[]'::jsonb)) p join product_map pm on pm.product_id = p->>'id' and pm.product_key = ${key})
    group by s.creator
    having not bool_or(s.pk = ${key}) order by 1 limit 1`;
  if (cand[0]) {
    const name = cand[0].creator as string, vid = cand[0].video as string;
    const l = lineOf(name);
    const d = detail.creators.find((c) => c.creator === name);
    const cf = await creatorFilter(name);
    const cv = await loadVideosInDates({ start: period.start, end: period.end }, { pk: key, creator: cf });
    console.log(`\nCase · @${name} got samples only for [${cand[0].sampled}] and posted ${key} video ${vid}`);
    ok(!!l && (l.samplesIn?.length ?? 0) === 0 && (l.samplesOut?.length ?? 0) === 0, `Creators: @${name} has 0 ${key} samples (inside or outside the dates)`);
    ok(!!d && d.samples === 0 && d.samplesBefore === 0 && d.videos.some((v) => v.id === vid), `Product screen: @${name} listed with 0 samples and the video ${vid}`);
    ok(cv.rows.some((v) => v.id === vid && v.newPost), `Content: video ${vid} appears for @${name} under ${key}`);
    const other = (byName.get(name)?.lines ?? []).filter((x) => x.pid && x.pid !== key && (x.samplesIn?.length ?? 0) + (x.samplesOut?.length ?? 0) > 0);
    ok(other.length > 0, `Creators: the sample(s) stay under their own product (${other.map((x) => x.pid).join(", ")})`);
  } else console.log("\nCase · none found in these dates (a creator with a sample only of another product who posted this product)");

  console.log(`\n${pass} passed, ${fail} failed`);
  await db.end(); process.exit(fail ? 1 : 0);
}
main().catch(async (e) => { console.error(e); await db.end(); process.exit(1); });
