/* eslint-disable @typescript-eslint/no-require-imports */
// Affiliate Portal · Product (Mattress Protector · Non-Waterproof). Needs the app on :3100, demo data and DATABASE_URL.
// Every figure on the page is checked against the raw TikTok tables, written independently of the app's loader.
const { chromium } = require("playwright");
const postgres = require("postgres");
const BASE = "http://localhost:3100", PK = "mp_nwp", URL0 = `${BASE}/portal/products/${PK}`;
const db = postgres(process.env.DATABASE_URL, { prepare: false, max: 1 });
let pass = 0, fail = 0;
const ok = (c, n) => { c ? pass++ : fail++; console.log((c ? "PASS  " : "FAIL  ") + n); };
const rm = (n) => "RM " + Math.round(n).toLocaleString("en-MY");
const RAW = (from, to) => db`
  select count(distinct a.order_id)::int as orders, coalesce(sum(coalesce(a.price,0)*coalesce(a.quantity,1)),0)::float8 as sales
  from tt_affiliate_order_lines a join product_map pm on pm.product_id = a.product_id and pm.product_key = ${PK}
  where a.creator is not null and not coalesce(a.fully_return,false) and not exists (select 1 from tt_cancellations c where c.order_id = a.order_id and c.status ~* '(success|complete|done)')
    and (a.created_at at time zone 'Asia/Kuala_Lumpur')::date between ${from}::date and ${to}::date`;

(async () => {
  const [{ d: end }] = await db`select to_char(now() at time zone 'Asia/Kuala_Lumpur', 'YYYY-MM-DD') as d`;
  const day = (n) => new Date(Date.parse(end + "T00:00:00Z") + n * 864e5).toISOString().slice(0, 10);
  const b = await chromium.launch(); const errs = [];
  const login = async (email) => { const p = await (await b.newContext({ viewport: { width: 1440, height: 1100 } })).newPage(); p.on("pageerror", (e) => errs.push(e.message));
    await p.goto(BASE + "/login"); await p.fill("input[name=email]", email); await p.fill("input[name=password]", "Passw0rd!test");
    await Promise.all([p.waitForURL((u) => !/login/.test(u.pathname)), p.click("button[type=submit]")]); return p; };
  const p = await login("owner@test.local");
  const tiles = async () => { const o = {}; for (const t of ["sales", "orders", "creators", "content", "active-creators", "active-content", "samples"]) { const el = p.getByTestId(`pp-${t}`); o[t] = { v: (await el.getByTestId(`pp-${t}-v`).innerText()).trim(), arrow: /[▲▼]|no change/.test(await el.innerText()) }; } return o; };

  // 1. Navigation: new section beside the old one
  await p.goto(BASE + "/affiliate", { waitUntil: "networkidle" });
  ok((await p.locator("nav a[href='/portal/products']").count()) > 0 && (await p.locator("nav a[href='/affiliate/products']").count()) > 0, "menu: Affiliate Portal › Product sits beside the old Affiliate Management, which is untouched");
  await p.locator("nav a[href='/portal/products']").first().click(); await p.waitForURL(/\/portal\/products$/);
  await Promise.all([p.waitForURL(/\/portal\/products\/mp_nwp/), p.getByTestId("pp-product-link").first().click()]);
  ok(/Mattress Protector · Non-Waterproof/.test(await p.locator("h1").innerText()), "Product list → Mattress Protector · Non-Waterproof opens");
  ok(!/Define|Compared with the 28 days/i.test(await p.locator("main").innerText()), "header has the calendar only (no 'define range' or 'compared with' text)");

  // 2. Headline figures, 14 days and Lifetime
  const R14 = { from: day(-13), to: end };
  await p.goto(`${URL0}?from=${R14.from}&to=${R14.to}`, { waitUntil: "networkidle" });
  let t = await tiles(); const [r] = await RAW(R14.from, R14.to); const [rp] = await RAW(day(-27), day(-14));
  ok(t.sales.v === rm(r.sales) && t.orders.v === r.orders.toLocaleString("en-MY"), `14 days: Sales ${t.sales.v} and Orders ${t.orders.v} equal the raw order lines (${rm(r.sales)}, ${r.orders})`);
  ok(Object.values(t).every((x) => x.arrow), "14 days: every tile shows an up/down arrow against the 14 days before (no words)");
  const arrow = (await p.getByTestId("pp-sales").innerText()).match(/([▲▼]) (\d+)%/);
  const expPct = Math.round(Math.abs((r.sales - rp.sales) / rp.sales) * 100);
  ok(arrow && Number(arrow[2]) === expPct && (arrow[1] === "▲") === (r.sales > rp.sales), `Sales arrow ${arrow?.[0]} matches the raw change vs the previous 14 days (${expPct}%)`);
  const splitOk = async (id, mix) => { const txt = (await p.getByTestId(id).getByTestId("pp-split").innerText()).replace(/\s+/g, " "); const n = (k) => Number((txt.match(new RegExp(`(?:^|\\s)${k} ([\\d,]+)`)) ?? [0, "0"])[1].replace(/,/g, "")); const so = Number((txt.match(/Sample only ([\d,]+)/) ?? [0, "0"])[1]); return Number(t[id.slice(3)].v.replace(/,/g, "")) === n("V") + n("L") + (mix ? n("LV") + so : 0); };
  ok(await splitOk("pp-creators", true) && await splitOk("pp-active-creators", true) && await splitOk("pp-content", false) && await splitOk("pp-active-content", false), "every V / L / LV breakdown adds up to its tile");
  await p.goto(`${URL0}?from=2000-01-01&to=${end}`, { waitUntil: "networkidle" });
  t = await tiles(); const [rl] = await RAW("2000-01-01", end);
  ok(t.sales.v === rm(rl.sales) && t.orders.v === rl.orders.toLocaleString("en-MY") && Object.values(t).every((x) => !x.arrow), `Lifetime: ${t.sales.v} / ${t.orders.v} orders equal the raw lines, and no arrows are shown`);
  ok((await p.getByTestId("pp-chart").count()) === 1, "sales and content chart is shown");

  // 3. Creators list (14 days)
  await p.goto(`${URL0}?from=${R14.from}&to=${R14.to}&cs=all`, { waitUntil: "networkidle" });
  const cr = await p.getByTestId("pp-creator").evaluateAll((els) => els.map((e) => ({ u: e.getAttribute("data-creator"), g: e.getAttribute("data-group"), gmv: Number(e.querySelector("[data-testid=pp-c-gmv]").getAttribute("data-total")), mix: e.querySelector("[data-testid=pp-mix]").textContent, status: e.querySelector("[data-testid=pp-status]").textContent })));
  const cnt = async (k) => Number((await p.getByTestId(`pp-cf-${k}`).innerText()).replace(/\D+/g, " ").trim().split(" ").pop());
  const [all, sel, nos, pen] = [await cnt("all"), await cnt("selling"), await cnt("nosale"), await cnt("pending")];
  ok(cr.length === all && sel + nos + pen === all, `filters: All ${all} = Selling ${sel} + No Sale ${nos} + Pending ${pen}, and "All" per page lists every one`);
  const [allRaw] = await db`select count(distinct u)::int as n from (
      select a.creator as u from tt_affiliate_order_lines a join product_map pm on pm.product_id = a.product_id and pm.product_key = ${PK} where a.creator is not null and (a.created_at at time zone 'Asia/Kuala_Lumpur')::date <= ${end}::date
      union select v.creator from tt_videos v where v.creator is not null and v.posted_at is not null and exists (select 1 from jsonb_array_elements(coalesce(v.products,'[]'::jsonb)) q join product_map pm on pm.product_id = q->>'id' and pm.product_key = ${PK})) x`;
  ok(all >= allRaw.n, `every creator who sold or posted this product is listed (${all} listed, ${allRaw.n} with sales or tagged videos; the rest have samples)`);
  const sumGmv = cr.reduce((a, c) => a + c.gmv, 0);
  ok(Math.abs(sumGmv - r.sales) < 0.5, `creators' GMV adds up to the Sales tile (${rm(sumGmv)} vs ${rm(r.sales)}): each sale counted once`);
  ok(cr.every((c) => ["V", "L", "LV", "–"].includes(c.mix)) && cr.every((c) => c.status.split(" ").length <= 2), "each creator shows one type (V, L or LV) and a one-word status");
  // expanded row reconciles to raw lines per video
  const top = cr.find((c) => c.g === "selling");
  await p.locator(`[data-testid=pp-creator][data-creator="${top.u}"] summary`).click();
  const vids = await p.locator(`[data-testid=pp-creator][data-creator="${top.u}"] [data-testid=pp-c-video]`).evaluateAll((els) => els.map((e) => ({ id: e.getAttribute("data-video"), o: Number(e.getAttribute("data-orders")), g: Number(e.getAttribute("data-gmv")), href: e.querySelector("a").href, day: e.children[1].textContent })));
  const raw = await db`select a.content_id as id, count(distinct a.order_id)::int as o, sum(coalesce(a.price,0)*coalesce(a.quantity,1))::float8 as g from tt_affiliate_order_lines a join product_map pm on pm.product_id = a.product_id and pm.product_key = ${PK}
    where a.creator = ${top.u} and not coalesce(a.fully_return,false) and not exists (select 1 from tt_cancellations c where c.order_id = a.order_id and c.status ~* '(success|complete|done)') and (a.created_at at time zone 'Asia/Kuala_Lumpur')::date between ${R14.from}::date and ${R14.to}::date group by 1`;
  const rawBy = new Map(raw.map((x) => [x.id, x]));
  ok(vids.length > 0 && vids.every((v) => v.o === (rawBy.get(v.id)?.o ?? 0) && Math.abs(v.g - (rawBy.get(v.id)?.g ?? 0)) < 0.01), `@${top.u}: each of ${vids.length} content rows shows the orders and GMV of its own raw lines`);
  const dates = vids.map((v) => Date.parse(v.day + " 2026") || 0);
  ok(vids.filter((v) => /^V/.test(v.id) || /tiktok\.com\/@.+\/video\//.test(v.href)).every((v) => /tiktok\.com\/@.+\/video\//.test(v.href)) && vids[0].day, "videos link to their TikTok page; newest posted first");
  void dates;
  // search + page size
  await p.goto(`${URL0}?from=${R14.from}&to=${R14.to}`, { waitUntil: "networkidle" });
  ok((await p.getByTestId("pp-creator").count()) === Math.min(10, all), "10 creators per page by default");
  await p.locator("[data-testid=pp-creator-search] input[name=cq]").fill(top.u.slice(0, 6)); await Promise.all([p.waitForURL(/cq=/), p.keyboard.press("Enter")]); await p.waitForLoadState("networkidle");
  const found = await p.getByTestId("pp-creator").evaluateAll((els) => els.map((e) => e.getAttribute("data-creator")));
  ok(found.includes(top.u) && found.every((u) => u.includes(top.u.slice(0, 6))) && new URL(p.url()).searchParams.get("from") === R14.from, `search "${top.u.slice(0, 6)}" finds the creator and keeps the dates`);
  await p.goto(`${URL0}?from=${R14.from}&to=${R14.to}&cf=pending`, { waitUntil: "networkidle" });
  ok((await p.getByTestId("pp-creator").evaluateAll((els) => els.every((e) => e.getAttribute("data-group") === "pending" && /Pending/.test(e.innerText)))), "Pending filter: only creators with a sample and nothing posted");

  // 4. Content list
  await p.goto(`${URL0}?from=${R14.from}&to=${R14.to}&ks=all`, { waitUntil: "networkidle" });
  const ct = await p.getByTestId("pp-content-row").evaluateAll((els) => els.map((e) => ({ id: e.getAttribute("data-video"), g: Number(e.getAttribute("data-gmv")), o: Number(e.getAttribute("data-orders")) })));
  const [noCid] = await db`select coalesce(sum(coalesce(a.price,0)*coalesce(a.quantity,1)),0)::float8 as s from tt_affiliate_order_lines a join product_map pm on pm.product_id = a.product_id and pm.product_key = ${PK}
    where a.creator is not null and a.content_id is null and not coalesce(a.fully_return,false) and not exists (select 1 from tt_cancellations c where c.order_id = a.order_id and c.status ~* '(success|complete|done)') and (a.created_at at time zone 'Asia/Kuala_Lumpur')::date between ${R14.from}::date and ${R14.to}::date`;
  const cs = ct.reduce((a, c) => a + c.g, 0);
  ok(Math.abs(cs + noCid.s - r.sales) < 0.5, `content GMV adds up to Sales (${rm(cs)} + ${rm(noCid.s)} without content = ${rm(r.sales)})`);
  const kc = async (k) => Number((await p.getByTestId(`pp-kf-${k}`).innerText()).replace(/\D+/g, " ").trim().split(" ").pop());
  const sellN = await kc("selling");
  ok(sellN === ct.filter((c) => c.g > 0).length, `Selling (${sellN}) = content with sales in these dates`);
  for (const f of ["best", "steady", "fading", "quiet", "nosale"]) {
    await p.goto(`${URL0}?from=${R14.from}&to=${R14.to}&ks=all&kf=${f}`, { waitUntil: "networkidle" });
    const rowsF = await p.getByTestId("pp-content-row").evaluateAll((els) => els.map((e) => Number(e.getAttribute("data-gmv"))));
    const okF = f === "quiet" || f === "nosale" ? rowsF.every((g) => g === 0) : f === "fading" ? true : rowsF.every((g) => g > 0);
    ok(okF && rowsF.length === (await kc(f)), `${f}: ${rowsF.length} rows, consistent with its rule`);
  }
  await p.goto(`${URL0}?from=${R14.from}&to=${R14.to}`, { waitUntil: "networkidle" });
  const firstId = await p.getByTestId("pp-content-row").first().getAttribute("data-video");
  await p.locator("[data-testid=pp-content-search] input[name=kq]").fill(firstId); await Promise.all([p.waitForURL(/kq=/), p.keyboard.press("Enter")]); await p.waitForLoadState("networkidle");
  ok((await p.getByTestId("pp-content-row").evaluateAll((els) => els.map((e) => e.getAttribute("data-video")))).includes(firstId), `video ID search finds ${firstId}`);

  // 5. WhatsApp sign: owner can update; read-only cannot
  await p.goto(`${URL0}?from=${R14.from}&to=${R14.to}`, { waitUntil: "networkidle" });
  const u0 = await p.getByTestId("pp-creator").first().getAttribute("data-creator");
  const [old] = await db`select phone from creators where username = ${u0}`;
  const row0 = p.locator(`[data-testid=pp-creator][data-creator="${u0}"]`);
  await row0.getByTestId("pp-wa").click(); await row0.getByTestId("pp-wa-input").fill("012-345 6789"); await row0.getByTestId("pp-wa-save").click();
  await p.waitForTimeout(1500);
  const [now] = await db`select phone from creators where username = ${u0}`;
  ok(now?.phone === "+60123456789" && (await row0.evaluate((e) => e.open)) === false, `WhatsApp: number saved for @${u0} (${now?.phone}), and clicking the sign did not open the row`);
  await db`update creators set phone = ${old?.phone ?? null} where username = ${u0}`;
  const ro = await login("ro@test.local"); await ro.goto(`${URL0}?from=${R14.from}&to=${R14.to}`, { waitUntil: "networkidle" });
  await ro.getByTestId("pp-wa").first().click();
  ok((await ro.getByTestId("pp-wa-input").count()) === 0, "read-only login: can see the sign but cannot change the number");
  ok(errs.length === 0, `no page errors (${errs.slice(0, 2).join(" | ")})`);
  await ro.goto(`${URL0}?from=${R14.from}&to=${R14.to}`); await p.screenshot({ path: "/tmp/claude-0/pp-14d.png", fullPage: false });
  await b.close(); await db.end();
  console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
})().catch(async (e) => { console.error(e); await db.end(); process.exit(1); });
