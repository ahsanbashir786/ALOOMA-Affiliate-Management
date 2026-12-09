/* eslint-disable @typescript-eslint/no-require-imports */
// Stock Analysis & PNL › Stock Audit. Needs the app on :3100, migrated test DB, DATABASE_URL, and XLSX=path to the purchase file.
// Fixture orders for one real SKU from the file are checked against a separate, simple lot-by-lot calculation written here.
const { chromium } = require("playwright");
const postgres = require("postgres");
const BASE = "http://localhost:3100", URL0 = `${BASE}/inventory/stock-movement`;
const db = postgres(process.env.DATABASE_URL, { prepare: false, max: 1 });
let pass = 0, fail = 0;
const ok = (c, n) => { c ? pass++ : fail++; console.log((c ? "PASS  " : "FAIL  ") + n); };
const add = (d, n) => new Date(Date.parse(d + "T00:00:00Z") + n * 864e5).toISOString().slice(0, 10);
const num = (s) => Number(String(s).replace(/[^0-9.\-]/g, ""));

(async () => {
  await db`delete from tt_orders where order_id like 'FX%'`; await db`delete from shopee_orders where order_sn like 'FX%'`; await db`delete from shopee_returns where return_sn like 'FX%'`;
  await db`delete from inv_inbound`; await db`delete from inv_order_format`;
  const b = await chromium.launch(); const errs = [];
  const p = await (await b.newContext({ viewport: { width: 1500, height: 1000 } })).newPage(); p.on("pageerror", (e) => errs.push(e.message));
  await p.goto(BASE + "/login"); await p.fill("input[name=email]", "owner@test.local"); await p.fill("input[name=password]", "Passw0rd!test");
  await Promise.all([p.waitForURL((u) => !/login/.test(u.pathname)), p.click("button[type=submit]")]);

  // 1. Menu + upload
  await p.goto(BASE + "/affiliate", { waitUntil: "networkidle" });
  ok((await p.locator("nav a[href='/inventory/stock-movement']").count()) > 0, "menu: Stock Analysis & PNL › Stock Audit exists");
  await p.goto(URL0, { waitUntil: "networkidle" });
  const up = async () => { await p.setInputFiles("[data-testid=inv-file]", process.env.XLSX); await p.getByTestId("inv-go").click(); await p.getByTestId("inv-result").waitFor({ timeout: 60000 }); return p.getByTestId("inv-result").innerText(); };
  await p.setInputFiles("[data-testid=inv-file]", process.env.XLSX);
  await p.waitForTimeout(1500);
  const [pre] = await db`select count(*)::int c from inv_inbound`;
  ok((await p.getByTestId("inv-name").count()) === 1 && (await p.getByTestId("inv-go").count()) === 1 && (await p.getByTestId("inv-b-choose").isEnabled()), "choosing a file only shows its name and an Upload button; the Bundles button is untouched");
  ok(pre.c === 0, "nothing is uploaded until Upload is pressed");
  const boxes = await p.evaluate(() => { const a = document.querySelector("[data-testid=inv-go]").getBoundingClientRect(), b = document.querySelector("[data-testid=inv-b-choose]").getBoundingClientRect(); return Math.abs(a.top - b.top) < 12; });
  ok(boxes, "Upload Purchases and Upload Bundles sit side by side");
  const r1 = await up();
  const [c1] = await db`select count(*)::int c, coalesce(sum(qty),0)::int q, count(distinct order_no)::int o from inv_inbound`;
  ok(/Saved 779 rows/.test(r1) && c1.c === 779 && c1.o === 31, `upload: 779 rows from 31 orders saved (${r1.split("\n")[0]})`);
  ok(/Skipped 2/.test(r1) && /no inbound date|date/i.test(r1), "upload: the 2 undated rows are reported, not silently dropped");
  await up(); const [c2] = await db`select count(*)::int c, coalesce(sum(qty),0)::int q from inv_inbound`;
  ok(c2.c === c1.c && c2.q === c1.q, "upload again: same file replaces, no doubling");

  // 2. Fixtures on one SKU with two inbound layers
  const lay = await db`select sku from inv_inbound group by sku having count(distinct inbound_date) >= 2 and sum(qty) >= 60 order by sku`;
  let X = null, L = null;
  for (const { sku } of lay) {
    const [u] = await db`select (select count(*) from tt_orders where lines::text ilike ${"%" + sku + "%"})::int a, (select count(*) from shopee_orders where items::text ilike ${"%" + sku + "%"})::int s`;
    if (u.a + u.s === 0) { X = sku; break; }
  }
  L = await db`select to_char(inbound_date,'YYYY-MM-DD') d, qty::int q, unit_cost::float8 u, product, variation from inv_inbound where sku = ${X} order by inbound_date, order_no, id`;
  const d2 = L[L.length - 1].d, D = add(d2, 1);
  const [{ today }] = await db`select to_char(now() at time zone 'Asia/Kuala_Lumpur','YYYY-MM-DD') today`;
  ok(!!X && add(D, 10) <= today, `fixture SKU ${X}: ${L.length} inbound rows, last inbound ${d2}`);
  const ts = (d) => `${d}T12:00:00+08`;
  const tt = (id, st, c, u, n, trk) => db`insert into tt_orders (order_id, status, created_at, updated_at, tracking_number, lines) values (${id}, ${st}, ${ts(c)}::text::timestamptz, ${ts(u)}::text::timestamptz, ${trk}, ${JSON.stringify(Array.from({ length: n }, () => ({ seller_sku: " " + X.toLowerCase() })))}::jsonb)`;
  await tt("FX-T1", "COMPLETED", D, add(D, 3), 3, "TRK1");
  await tt("FX-T2", "CANCELLED", add(D, 1), add(D, 2), 2, null);
  await tt("FX-T3", "CANCELLED", add(D, 1), add(D, 4), 4, "TRK3");
  await tt("FX-T4", "UNPAID", add(D, 3), add(D, 3), 7, null);
  const sp = (id, st, c, u, n) => db`insert into shopee_orders (order_sn, status, created_at, remote_updated_at, items) values (${id}, ${st}, ${ts(c)}::text::timestamptz, ${ts(u)}::text::timestamptz, ${JSON.stringify([{ sku: X, qty: n }])}::jsonb)`;
  await sp("FX-S1", "COMPLETED", add(D, 2), add(D, 5), 5);
  await sp("FX-S2", "COMPLETED", add(D, 2), add(D, 5), 1);
  await db`delete from inv_parcels where order_id like 'FX%'`;
  await db`insert into inv_parcels (platform, order_id, ref, kind, outcome, back_at, last_step) values ('tiktok','FX-T3','','failed','returned', ${ts(add(D, 4))}::text::timestamptz, 'Your package has been returned to the seller in Subang Jaya.'), ('shopee','FX-S2','FX-R1','return','returned', ${ts(add(D, 6))}::text::timestamptz, 'LOGISTICS_DELIVERY_DONE')`;
  await db`insert into shopee_returns (return_sn, order_sn, status, created_at, remote_updated_at, items) values ('FX-R1','FX-S2','ACCEPTED', ${ts(add(D, 5))}::text::timestamptz, ${ts(add(D, 6))}::text::timestamptz, ${JSON.stringify([{ sku: X, qty: 1 }])}::jsonb)`;

  // independent calculation: lots sorted by date, oldest first
  const calc = (asOf) => {
    const lots = L.filter((x) => x.d <= asOf).map((x) => ({ d: x.d, q: x.q, u: x.u, k: "stock" }));
    const ev = [
      { d: D, r: 2, t: "sale", n: 3, id: "T1" }, { d: add(D, 1), r: 2, t: "sale", n: 2, id: "T2" }, { d: add(D, 2), r: 1, t: "back", n: 2, id: "T2", k: "stock" },
      { d: add(D, 1), r: 2, t: "sale", n: 4, id: "T3" }, { d: add(D, 4), r: 1, t: "back", n: 4, id: "T3", k: "fd" },
      { d: add(D, 2), r: 2, t: "sale", n: 5, id: "S1" }, { d: add(D, 2), r: 2, t: "sale", n: 1, id: "S2" }, { d: add(D, 6), r: 1, t: "back", n: 1, id: "S2", k: "cr" },
    ].filter((e) => e.d <= asOf).sort((a, b) => (a.d < b.d ? -1 : a.d > b.d ? 1 : a.r - b.r));
    const cost = {};
    for (const e of ev) {
      if (e.t === "sale") { lots.sort((a, b) => (a.d < b.d ? -1 : a.d > b.d ? 1 : 0)); let need = e.n; cost[e.id] ??= { q: 0, c: 0 }; for (const l of lots) { const t = Math.min(l.q, need); l.q -= t; need -= t; cost[e.id].q += t; cost[e.id].c += t * l.u; } }
      else lots.push({ d: e.d, q: e.n, u: cost[e.id].c / cost[e.id].q, k: e.k });
    }
    const s = (k) => lots.filter((l) => l.k === k).reduce((a, l) => ({ q: a.q + l.q, v: a.v + l.q * l.u }), { q: 0, v: 0 });
    return { stock: s("stock").q, fd: s("fd").q, cr: s("cr").q, value: s("stock").v + s("fd").v + s("cr").v, fdV: s("fd").v, crV: s("cr").v };
  };
  const rowAt = async (asOf, extra = "") => {
    await p.goto(`${URL0}?from=${add(asOf, -29)}&to=${asOf}&q=${encodeURIComponent(X)}${extra}`, { waitUntil: "networkidle" });
    const r = p.locator(`[data-testid=sm-row][data-sku="${X}"]`); if (!(await r.count())) return null;
    const g = async (k) => (await r.locator(`[data-k=${k}]`).innerText()).trim();
    return { stock: num(await g("stock")), fd: num(await g("fd")), cr: num(await g("cr")), sellable: num(await g("sellable")), value: num(await g("value")), perday: num(await g("perday")), cover: await g("cover"), order: await g("order") };
  };
  for (const [label, asOf] of [["same day as the first order (counts that day)", D], ["day after (cancel not yet back)", add(D, 1)], ["cancelled-before-ship back, FD not yet", add(D, 3)], ["failed delivery back", add(D, 4)], ["customer return back", add(D, 6)], ["well after", add(D, 10)]]) {
    const r = await rowAt(asOf), e = calc(asOf);
    ok(r && r.stock === e.stock && r.fd === e.fd && r.cr === e.cr && r.sellable === e.stock + e.fd + e.cr && Math.abs(r.value - e.value) < 0.011, `as at ${label}: stock ${r?.stock}/${e.stock}, FD ${r?.fd}/${e.fd}, CR ${r?.cr}/${e.cr}, value ${r?.value}/${e.value.toFixed(2)}`);
  }
  // 3. Sales/Day, coverage, stock order
  const r = await rowAt(add(D, 10)), e = calc(add(D, 10));
  ok(Math.abs(r.perday - 8 / 30) < 0.06, `Sales/Day = ${r.perday} (8 net pieces in 30 days; cancelled, failed and returned ones do not count)`);
  const cov = (e.stock + e.fd + e.cr) / (8 / 30);
  ok(r.cover === "–" || Math.abs(num(r.cover) - cov) <= 1, `Coverage Days ${r.cover} ≈ ${cov.toFixed(1)}`);
  ok(r.order === (cov < 60 ? "Yes" : "No"), `Stock Order is ${r.order} for ${cov.toFixed(0)} days (rule: Yes under 60)`);
  // 3a. The three real bundle files, one by one
  await p.goto(URL0, { waitUntil: "networkidle" });
  for (const f of (process.env.BUNDLES || "").split(",").filter(Boolean)) { await p.setInputFiles("[data-testid=inv-b-file]", f); await p.getByTestId("inv-b-go").click(); await p.waitForFunction(() => /Saved \d+ bundles/.test(document.querySelector("[data-testid=inv-b-result]")?.textContent ?? "") , null, { timeout: 30000 }).catch(() => {}); await p.waitForTimeout(800); }
  const [bs] = await db`select count(distinct set_sku)::int n from inv_bundles where set_sku not like 'FX-%'`;
  ok(!process.env.BUNDLES || bs.n === 146, `three real bundle files uploaded one by one: ${bs.n} sets saved (72 + 72 + 2)`);
  // 3b. Alternate SKU (FBS-, SH-) and bundles
  const ExcelJS = require("exceljs"); const wb = new ExcelJS.Workbook(); const ws = wb.addWorksheet("T");
  ws.addRow(["Banner"]); ws.addRow(["Set Name", "Variation Name", "Set SKU", "Parent SKU (BOM)"]);
  ws.addRow(["x", "y", "FX-" + X + "-2PCS", X]); ws.addRow(["x", "y", "FX-" + X + "-2PCS", X]);
  const bf = "/tmp/claude-0/fx-bundle.xlsx"; await wb.xlsx.writeFile(bf);
  await p.goto(URL0, { waitUntil: "networkidle" });
  await p.setInputFiles("[data-testid=inv-b-file]", bf); await p.getByTestId("inv-b-go").click(); await p.getByTestId("inv-b-result").waitFor({ timeout: 30000 });
  ok(/Saved 1 bundles/.test(await p.getByTestId("inv-b-result").innerText()), "bundle upload: header on row 2 is found; repeated part rows count as 2");
  const [bq] = await db`select qty from inv_bundles where set_sku = ${"FX-" + X + "-2PCS"} and part_sku = ${X}`;
  ok(bq && bq.qty === 2, "bundle saved as 2 x " + X);
  const before = (await rowAt(add(D, 10))).stock;
  await sp("FX-S3", "COMPLETED", add(D, 8), add(D, 8), 0).catch(() => {});
  await db`update shopee_orders set items = ${JSON.stringify([{ sku: "fbs-FX-" + X + "-2pcs", qty: 3 }])}::jsonb where order_sn = 'FX-S3'`;
  await db`insert into tt_orders (order_id, status, created_at, updated_at, tracking_number, lines) values ('FX-T6', 'COMPLETED', ${ts(add(D, 8))}::text::timestamptz, ${ts(add(D, 8))}::text::timestamptz, 'TRK6', ${JSON.stringify([{ seller_sku: "SH-" + X }])}::jsonb)`;
  const after = (await rowAt(add(D, 10))).stock;
  ok(before - after === 7, `FBS-bundle x3 (= 6 pcs) + SH- alternate x1 take 7 pcs from ${X}: ${before} → ${after}`);
  await p.goto(`${URL0}?size=all&to=${add(D, 10)}`, { waitUntil: "networkidle" });
  ok(/Bundles: \d+ bundle SKUs saved/.test(await p.getByTestId("sm-bundles").textContent()), "Data Check line counts the saved bundles");
  // 3c. Alternate SKU upload (an alternate of a product, and of a bundle), also with FBS-/SH- in front
  const wa = new ExcelJS.Workbook(); const sa = wa.addWorksheet("Alt");
  sa.addRow(["Name", "Parent SKU", "Alternate SKU"]); sa.addRow(["x", X, "FX-ALT-X"]); sa.addRow(["x", "FX-" + X + "-2PCS", "FX-ALT-SET"]); sa.addRow(["x", X, ""]); sa.addRow(["x", X, X]);
  const af = "/tmp/claude-0/fx-alt.xlsx"; await wa.xlsx.writeFile(af);
  await p.goto(URL0, { waitUntil: "networkidle" });
  await p.setInputFiles("[data-testid=inv-a-file]", af); await p.getByTestId("inv-a-go").click(); await p.getByTestId("inv-a-result").waitFor({ timeout: 30000 });
  const rt = await p.getByTestId("inv-a-result").innerText();
  ok(/Saved 2 alternate SKUs/.test(rt) && /Skipped 1/.test(rt), "alternate upload: 2 saved, blank row ignored, 'same as parent' row reported (" + rt.replace(/\n/g, " ") + ")");
  const b2 = (await rowAt(add(D, 10))).stock;
  await sp("FX-S4", "COMPLETED", add(D, 8), add(D, 8), 0).catch(() => {});
  await db`update shopee_orders set items = ${JSON.stringify([{ sku: "FBS-fx-alt-x", qty: 1 }, { sku: "SH-FX-ALT-SET", qty: 2 }])}::jsonb where order_sn = 'FX-S4'`;
  const a2 = (await rowAt(add(D, 10))).stock;
  ok(b2 - a2 === 5, `alternate of a product (x1) and alternate of a bundle (2 sets = 4 pcs), both with FBS-/SH- in front, take 5 pcs: ${b2} → ${a2}`);
  // 3d. Many alternates per parent (extra columns), and the real alternate file
  const wm = new ExcelJS.Workbook(); const sm = wm.addWorksheet("Alt");
  sm.addRow(["Product Name", "Variation Name", "Parent SKU", "Alternate SKU", "Alternate SKU", "Alternate SKU"]); sm.addRow(["x", "y", X, "FX-ALT-Y1", "", "FX-ALT-Y2"]);
  const mf = "/tmp/claude-0/fx-alt2.xlsx"; await wm.xlsx.writeFile(mf);
  await p.goto(URL0, { waitUntil: "networkidle" });
  await p.setInputFiles("[data-testid=inv-a-file]", mf); await p.getByTestId("inv-a-go").click(); await p.getByTestId("inv-a-result").waitFor({ timeout: 30000 });
  ok(/Saved 2 alternate SKUs/.test(await p.getByTestId("inv-a-result").innerText()), "one parent with several Alternate SKU columns: both saved (empty cell ignored)");
  const b3 = (await rowAt(add(D, 10))).stock;
  await sp("FX-S5", "COMPLETED", add(D, 8), add(D, 8), 0).catch(() => {});
  await db`update shopee_orders set items = ${JSON.stringify([{ sku: "FX-ALT-Y1", qty: 1 }, { sku: "FX-ALT-Y2", qty: 1 }])}::jsonb where order_sn = 'FX-S5'`;
  ok(b3 - (await rowAt(add(D, 10))).stock === 2, "both alternates of the same parent deduct from the parent");
  if (process.env.ALTFILE) {
    const wr = new ExcelJS.Workbook(); await wr.xlsx.readFile(process.env.ALTFILE); const pairs = new Set();
    wr.worksheets[0].eachRow((r, i) => { if (i > 1) { const v = r.values.slice(1).map((c) => String(c ?? "").trim().toUpperCase()); const par = v[2]; for (const a of v.slice(3)) { const t = a.replace(/^(FBS-|SH-)+/, ""); if (a && t !== par) pairs.add(t); } } });
    await p.goto(URL0, { waitUntil: "networkidle" });
    await p.setInputFiles("[data-testid=inv-a-file]", process.env.ALTFILE); await p.getByTestId("inv-a-go").click(); await p.getByTestId("inv-a-result").waitFor({ timeout: 30000 });
    const [al] = await db`select count(*)::int n from inv_alternates where alt_sku not like 'FX-%'`;
    ok(al.n === pairs.size, `real alternate file: ${pairs.size} alternate SKUs read from its columns, ${al.n} saved (${(await p.getByTestId("inv-a-result").innerText()).replace(/\n/g, " ")})`);
    const [thr] = await db`select parent_sku from inv_alternates where alt_sku = 'NWP-Q-WH-ST'`; const [typo] = await db`select parent_sku from inv_alternates where alt_sku = 'LUMB-PLW-STORM-GRAY'`;
    ok(thr?.parent_sku === "NMP-Q-WH-ST" && typo?.parent_sku === "LUMB-PLW-STORM-GREY", "NWP-Q-WH-ST → NMP-Q-WH-ST and the GRAY spelling → GREY are saved");
    ok(/already covered/.test(await p.getByTestId("inv-a-result").innerText()), "FBS-/SH- alternates in the file are reported as already covered, not as errors");
  }
  await p.goto(`${URL0}?size=all`, { waitUntil: "networkidle" });
  const main = await p.locator("main").innerText();
  ok(/Non-Waterproof/.test(main) && !/Non-waterproof/.test(main), "Non-Waterproof is written with a capital W");
  ok((await p.getByTestId("inv-choose").count()) === 1 && (await p.locator("main svg.lucide-info").count()) === 0, "no info signs next to the upload buttons");
  // 3e. Parcel status decides what comes back: waiting, never picked up, lost
  const pb = (await rowAt(add(D, 10))).stock;
  await tt("FX-W", "CANCELLED", add(D, 9), add(D, 9), 2, "TRKW"); await tt("FX-N", "CANCELLED", add(D, 9), add(D, 9), 3, "TRKN"); await tt("FX-L", "CANCELLED", add(D, 9), add(D, 9), 4, "TRKL");
  await db`insert into inv_parcels (platform, order_id, ref, kind, outcome, last_step) values ('tiktok','FX-N','','failed','not_picked','Your package delivery was canceled.'), ('tiktok','FX-L','','failed','lost','Your package was lost.')`;
  const pa = (await rowAt(add(D, 10))).stock;
  ok(pb - pa === 6, `cancelled with a parcel: not yet checked (2) and lost (4) stay out of stock, never picked up (3) goes back: ${pb} → ${pa}`);
  await sp("FX-SL", "COMPLETED", add(D, 8), add(D, 9), 2);
  await db`insert into inv_parcels (platform, order_id, ref, kind, outcome, last_step) values ('shopee','FX-SL','','failed','lost','Parcel is reported to be lost')`;
  await p.goto(`${URL0}?size=all&to=${add(D, 10)}`, { waitUntil: "networkidle" });
  ok(/Lost/.test(await p.locator("[data-testid=sm-table] thead").innerText()) && Number(await p.locator("[data-testid=sm-row]", { hasText: "BOLS-PLW-WH" }).first().locator("[data-k=lost]").innerText()) === 6, "Lost column shows 4 (TikTok) + 2 (Shopee, order still Completed) pcs lost");
  ok((await p.getByTestId("sm-wait-note").count()) === 0 && (await p.getByTestId("sm-search-go").count()) === 1 && /Stock Audit/.test(await p.locator("h1").first().innerText()), "no yellow waiting line, search icon and the new page name are there");
  ok(/pcs of cancelled orders are waiting/.test(await p.getByTestId("sm-parcels").textContent()) && /returned to us/.test(await p.getByTestId("sm-parcels").textContent()), "Data Check says how many pcs wait for the platform and how many came back");
  ok((await p.getByTestId("sm-parcels-update").count()) === 0, "no Update Return Status button in Stock Audit (it lives in Data Sync)");
  // 4. Tiles equal the table
  await p.goto(`${URL0}?size=all&to=${add(D, 10)}&from=${add(D, -19)}`, { waitUntil: "networkidle" });
  const sums = await p.$$eval("[data-testid=sm-row]", (rs) => ({ s: rs.reduce((a, x) => a + Number(x.querySelector("[data-k=sellable]").innerText.replace(/[^0-9\-]/g, "")), 0), v: rs.reduce((a, x) => a + Number(x.querySelector("[data-k=value]").innerText.replace(/[^0-9.\-]/g, "")), 0) }));
  const tile = await p.getByTestId("sm-t-sellable").innerText(), tv = await p.getByTestId("sm-t-value").innerText();
  ok(new RegExp(sums.s.toLocaleString("en-MY")).test(tile), `tile Total Sellable Stock matches table sum ${sums.s}`);
  ok(Math.abs(num((tv.match(/RM\s?([\d,\.]+)/) || [])[1]) - sums.v) < 1, `tile Total Stock Value matches table sum ${sums.v.toFixed(2)}`);
  ok(/FD [\d,]+ · CR [\d,]+ · Lost [\d,]+/.test(tile) && /FD RM [\d,]+ · CR RM [\d,]+/.test(tv), "tiles show the Failed Delivery and Returned parts");
  const heads = (await p.locator("[data-testid=sm-table] th").allInnerTexts()).map((x) => x.trim());
  ok(heads.join("|") === "Product|Variation|SKU|Stock|Failed Delivery|Returned|Lost|Total Sellable|Unit Price|Total Price|Sales/Day|Coverage Days|Stock Order", "columns are exactly as asked: " + heads.join(" | "));
  ok((await p.getByTestId("sm-check").count()) === 1, "Data Check is on the page");
  const stx = await p.getByTestId("sm-statuses").textContent();
  ok(/TikTok orders: status/.test(stx) && /Shopee returns: status/.test(stx) && /CANCELLED \(/.test(stx), "Data Check lists the real status words (" + stx.length + " chars)");
  // 4b. Lifetime, product order, SKU choice, heading, export
  await p.goto(`${URL0}?from=2000-01-01&to=${today}`, { waitUntil: "networkidle" });
  ok(/since the very first order/.test(await p.getByTestId("sm-asof").innerText()) && (await p.locator("button", { hasText: "Lifetime" }).count()) > 0, "calendar: Lifetime is offered and works (Sales/Day since the very first order)");
  await p.locator("button", { hasText: "Lifetime" }).first().click();
  ok((await p.getByText("Lifetime", { exact: true }).count()) >= 2, "calendar list has a Lifetime choice");
  await p.keyboard.press("Escape");
  const want = (await db`select sku from inv_inbound group by sku order by min(order_no::bigint * 1000000000 + id) limit 8`).map((x) => x.sku);
  await p.goto(`${URL0}?size=all`, { waitUntil: "networkidle" });
  const got = (await p.$$eval("[data-testid=sm-row]", (r) => r.map((x) => x.getAttribute("data-sku")))).slice(0, 8);
  ok(JSON.stringify(got) === JSON.stringify(want), "products follow the order of the purchase file: " + got.slice(0, 3).join(", ") + " …");
  ok((await p.locator("h2, h3").filter({ hasText: "Stock Details" }).count()) > 0 && !/Stock By SKU/.test(await p.locator("main").innerText()), "card is called Stock Details");
  await p.getByTestId("sm-search").click();
  ok((await p.locator("[data-testid=sm-search-opt]").count()) === (await p.locator("[data-testid=sm-row]").count()), "SKU dropdown lists every SKU");
  await p.getByTestId("sm-search").fill(want[2].toLowerCase());
  ok((await p.locator("[data-testid=sm-search-opt]").count()) >= 1 && (await p.locator("[data-testid=sm-search-opt]").first().innerText()).includes(want[2]), "typing narrows the dropdown");
  await p.locator("[data-testid=sm-search-opt]", { hasText: want[2] }).first().click();
  await p.waitForTimeout(400); ok(!/q=/.test(p.url()), "picking a SKU does not load until the search icon is pressed");
  await p.getByTestId("sm-search-go").click(); await p.waitForURL(new RegExp("q=" + want[2]));
  ok((await p.locator("[data-testid=sm-row]").count()) === 1, "choosing a SKU shows just that SKU");
  const [dl] = await Promise.all([p.waitForEvent("download"), p.getByTestId("sm-export").click()]);
  const fp = "/tmp/claude-0/export.xlsx"; await dl.saveAs(fp);
  const wbx = new (require("exceljs").Workbook)(); await wbx.xlsx.readFile(fp); const wsx = wbx.worksheets[0];
  ok(wsx.rowCount === 2 && wsx.getRow(1).getCell(13).value === "Stock Order" && wsx.getRow(2).getCell(3).value === want[2], "Export: Excel with the same columns and the filtered rows (" + dl.suggestedFilename() + ")");
  const [dl2] = await Promise.all([p.waitForEvent("download"), (async () => { await p.goto(`${URL0}?size=all`, { waitUntil: "networkidle" }); await p.getByTestId("sm-export").click(); })()]);
  await dl2.saveAs(fp); const w2 = new (require("exceljs").Workbook)(); await w2.xlsx.readFile(fp);
  ok(w2.worksheets[0].rowCount === 1 + (await p.locator("[data-testid=sm-row]").count()), "Export without filter has every SKU");
  // 4b. Stock Movement section: every movement in the dates, search, export
  await p.goto(`${URL0}?from=2000-01-01&to=${add(D, 10)}&mq=FX-T3`, { waitUntil: "networkidle" });
  const mvt = await p.locator("[data-testid=mv-row]").allInnerTexts();
  ok(mvt.length >= 2 && mvt.some((t) => /Sale/.test(t)) && mvt.some((t) => /Failed Delivery/.test(t)) && mvt.every((t) => /FX-T3/.test(t)), "Stock Movement: the order's sale and its Failed Delivery are listed, nothing else");
  await db`insert into inv_alternates (alt_sku, parent_sku, name) values ('FX-ALT-S', ${X}, 'fx') on conflict do nothing`;
  await p.goto(`${URL0}?from=2000-01-01&to=${add(D, 10)}&mq=FX-ALT-S&q=FX-ALT-S`, { waitUntil: "networkidle" });
  ok((await p.locator("[data-testid=mv-row]").count()) > 0 && (await p.locator("[data-testid=sm-row]").count()) === 1, "searching an alternate SKU finds its parent SKU in both tables");
  await p.goto(`${URL0}?from=2000-01-01&to=${add(D, 10)}&mq=FX-T3`, { waitUntil: "networkidle" });
  await p.getByTestId("mv-search").click();
  ok((await p.locator("[data-testid=mv-search-opt]").count()) > 0, "Stock Movement search has the SKU dropdown too");
  await p.keyboard.press("Escape"); await p.getByTestId("mv-search").evaluate((e) => e.blur());
  const saleRow = p.locator("[data-testid=mv-row]", { hasText: "Sale" }).first();
  ok(/Purchase Order \d+/.test(await saleRow.locator("[data-k=from]").innerText()) && /^\-?[\d,]+$/.test((await saleRow.locator("[data-k=closing]").innerText()).trim()), "Stock Movement: a sale shows the inbound date and purchase order it was taken from, and the closing stock");
  const [dm] = await Promise.all([p.waitForEvent("download"), p.getByTestId("mv-export").click()]);
  await dm.saveAs(fp); const wmv = new (require("exceljs").Workbook)(); await wmv.xlsx.readFile(fp);
  {
    // Closing Stock must add up line by line (newest first) in the full, unfiltered list: each line's closing minus the older line's closing is what the line did
    await p.goto(`${URL0}?from=2000-01-01&to=${add(D, 10)}`, { waitUntil: "networkidle" });
    const [dall] = await Promise.all([p.waitForEvent("download"), p.getByTestId("mv-export").click()]);
    await dall.saveAs(fp); const wall = new (require("exceljs").Workbook)(); await wall.xlsx.readFile(fp);
    const by = new Map(), rowsAll = []; wall.worksheets[0].eachRow((r, i) => { if (i > 1) rowsAll.push(r.values); });
    for (const r of rowsAll) (by.get(r[7]) ?? by.set(r[7], []).get(r[7])).push(r);
    let bad = 0, steps = 0;
    for (const l of by.values()) for (let k = 0; k + 1 < l.length; k++) { const a = l[k], b = l[k + 1]; const eff = a[2] === "Sale" ? -a[8] : (["Purchase", "Cancelled", "Failed Delivery", "Returned"].includes(a[2]) ? a[8] : 0); steps++; if (Number(a[11]) - Number(b[11]) !== eff) bad++; }
    ok(steps > 0 && bad === 0, `Stock Movement export: Closing Stock adds up line by line (${steps} steps, ${bad} off)`);
  }
  ok(wmv.worksheets[0].rowCount === 1 + mvt.length && wmv.worksheets[0].getRow(1).getCell(2).value === "Type", "Stock Movement export has the same rows as the screen");
  // 4b2. Pre-orders: a TikTok pre-order sold with no stock; Inbound Date stays blank until an In Transit order covers it
  {
    await db`delete from tt_orders where order_id like 'FX-PRE%'`; await db`delete from inv_transit where order_no = 99`; await db`delete from inv_transit_orders where order_no = 99`;
    const pre = (id, hh, type) => db`insert into tt_orders (order_id, status, created_at, updated_at, tracking_number, lines) values (${id}, 'AWAITING_SHIPMENT', ${ts(add(D, 8)).replace(/\d\d:\d\d:\d\d/, hh)}::text::timestamptz, ${ts(add(D, 8)).replace(/\d\d:\d\d:\d\d/, hh)}::text::timestamptz, null, ${JSON.stringify([{ seller_sku: "FX-PRE-SKU", sku_type: type }])}::jsonb)`;
    await pre("FX-PRE-1", "10:00:00", "PRE_ORDER"); await pre("FX-PRE-2", "11:00:00", "NORMAL");
    await p.goto(`${URL0}?from=2000-01-01&to=${add(D, 10)}&mq=FX-PRE-SKU`, { waitUntil: "networkidle" });
    const r1 = p.locator("[data-testid=mv-row]", { hasText: "FX-PRE-1" }), r2 = p.locator("[data-testid=mv-row]", { hasText: "FX-PRE-2" });
    ok((await r1.getByTestId("mv-pre").count()) === 1 && (await r2.getByTestId("mv-pre").count()) === 0, "Stock Movement: a TikTok pre-order line shows a small Pre-Order under its status, a normal one does not");
    ok(((await r1.locator("[data-k=from]").innerText()).trim() === "") && !/Before first stock/.test(await p.locator("[data-testid=mv-table]").innerText()), "Pre-order sale with no stock and no In Transit: Inbound Date is blank");
    ok((await r1.locator("[data-k=closing]").innerText()).trim() === "-1" && (await r2.locator("[data-k=closing]").innerText()).trim() === "-2", "Closing Stock goes -1 then -2 as pre-orders keep coming (counted by order time)");
    const rowsTxt = await p.locator("[data-testid=mv-row]").allInnerTexts();
    ok(rowsTxt.findIndex((t) => /FX-PRE-2/.test(t)) < rowsTxt.findIndex((t) => /FX-PRE-1/.test(t)), "Same day: the later order is listed first (newest on top)");
    const [dx] = await Promise.all([p.waitForEvent("download"), p.getByTestId("mv-export").click()]);
    await dx.saveAs(fp); const wx = new (require("exceljs").Workbook)(); await wx.xlsx.readFile(fp);
    const hx = wx.worksheets[0].getRow(1).values, rr = []; wx.worksheets[0].eachRow((r) => rr.push(r.values));
    ok(hx[12] === "Order Status" && hx[13] === "Order Type" && rr.some((r) => /FX-PRE-1/.test(String(r[4])) && r[13] === "Pre-Order") && rr.some((r) => /FX-PRE-2/.test(String(r[4])) && r[13] === "Normal Order"), "Export: Order Type column after Order Status says Pre-Order or Normal Order");
    await db`insert into inv_transit_orders (order_no, file_name, expected_date) values (99, 'fx.xlsx', ${add(D, 20)})`;
    await db`insert into inv_transit (order_no, sku, product, variation, qty, unit_cost) values (99, 'FX-PRE-SKU', 'fx', 'fx', 5, 7.5)`;
    await p.goto(`${URL0}?from=2000-01-01&to=${add(D, 10)}&mq=FX-PRE-SKU`, { waitUntil: "networkidle" });
    const t1 = (await p.locator("[data-testid=mv-row]", { hasText: "FX-PRE-1" }).locator("[data-k=from]").innerText()).replace(/\s+/g, " ");
    ok(/Expected/.test(t1) && /Purchase Order 99/.test(t1), `With an In Transit order: Inbound Date says Expected and the Purchase Order (${t1.trim()})`);
    await db`delete from inv_transit where order_no = 99`; await db`delete from inv_transit_orders where order_no = 99`; await db`delete from tt_orders where order_id like 'FX-PRE%'`;
  }
  await p.goto(`${URL0}?from=${add(D, 9)}&to=${add(D, 10)}`, { waitUntil: "networkidle" });
  ok(((await p.locator("[data-testid=mv-row]").allInnerTexts()).length) > 0 && (await p.getByTestId("mv-search-go").count()) === 1, "Stock Movement follows the selected dates and has a search icon");
  // 4c. Inventory Order: as at today, not by the calendar; search, dropdown, export
  const io1 = await (async () => { await p.goto(`${URL0}?size=all`, { waitUntil: "networkidle" }); return (await p.locator("[data-testid=io-row]").allInnerTexts()).join("|"); })();
  const io2 = await (async () => { await p.goto(`${URL0}?size=all&from=2025-02-01&to=2025-03-01`, { waitUntil: "networkidle" }); return (await p.locator("[data-testid=io-row]").allInnerTexts()).join("|"); })();
  ok(io1 === io2, "Inventory Order does not change with the calendar");
  const ioRows = await p.locator("[data-testid=io-row]").count();
  ok((await p.getByTestId("io-search-go").count()) === 1 && (await p.getByTestId("io-export").count()) === 1 && (await p.getByTestId("io-table").locator("thead").innerText()).replace(/\s+/g, " ").trim().toLowerCase() === "product group product size color sku quantity pcs / bag total bags pcs / cbm cbm unit price (rmb) total (rmb)", "Inventory Order has the same columns as the order Excel, a search icon and Export");
  if (ioRows > 0) {
    const sk = await p.locator("[data-testid=io-row]").first().getAttribute("data-sku");
    const qty = num(await p.locator("[data-testid=io-row]").first().locator("[data-k=qty]").innerText());
    ok(qty > 0 && Number.isInteger(qty), `Inventory Order quantity is a positive whole number of pieces, not rounded to a bag (${sk}: ${qty})`);
    await p.getByTestId("io-search").click();
    ok((await p.locator("[data-testid=io-search-opt]").count()) >= 1, "Inventory Order search has the SKU dropdown");
    await p.getByTestId("io-search").fill(sk); await p.getByTestId("io-search-go").click(); await p.waitForURL(/iq=/);
    ok((await p.locator("[data-testid=io-row]").count()) === 1, "searching a SKU in Inventory Order shows just that SKU");
    const [di] = await Promise.all([p.waitForEvent("download"), p.getByTestId("io-export").click()]);
    await di.saveAs(fp); const wio = new (require("exceljs").Workbook)(); await wio.xlsx.readFile(fp);
    ok(wio.worksheets[0].getRow(2).getCell(5).value === sk, "Inventory Order export has the same SKU as the screen");
  } else ok(true, "Inventory Order: nothing to order on this test data (checked the layout only)");
  // 5. Paging, filter
  await p.goto(`${URL0}?size=10`, { waitUntil: "networkidle" });
  ok((await p.locator("[data-testid=sm-row]").count()) === 10 && (await p.getByTestId("pager").count()) > 0, "paging: 10 per page with pager");
  await tt("FX-T5", "COMPLETED", today, today, 1100, "TRK5");
  await p.goto(`${URL0}?need=yes&size=all`, { waitUntil: "networkidle" });
  const oks = await p.$$eval("[data-testid=sm-row] [data-k=order]", (x) => x.map((y) => y.innerText.trim()));
  ok(oks.length > 0 && oks.every((v) => v === "Yes") && (await p.locator(`[data-sku="${X}"]`).count()) === 1, `filter Stock Order: Yes shows only Yes rows (${oks.length}), incl. the fast-selling fixture SKU`);
  // 4d. Inventory Order export and Inventory Order Format (the fast-selling fixture SKU is on the list)
  {
    const sk = X, fp = "/tmp/claude-0/export-io.xlsx", wio = new (require("exceljs").Workbook)();
    for (let k = 1; k <= 20; k++) await tt("FX-IO" + k, "COMPLETED", add(today, -k), add(today, -k), 30, "TRKIO" + k); // 30 a day for 20 days
    await p.goto(`${URL0}?iq=${encodeURIComponent(sk)}`, { waitUntil: "networkidle" });
    ok((await p.locator("[data-testid=io-row]").count()) === 1, "the fast-selling fixture SKU is on the Inventory Order list");
    const [di] = await Promise.all([p.waitForEvent("download"), p.getByTestId("io-export").click()]);
    await di.saveAs(fp); await wio.xlsx.readFile(fp);
    const w0 = wio.worksheets[0], hd = w0.getRow(1).values.slice(1).join("|");
    ok(w0.rowCount === 3 && w0.getRow(2).getCell(5).value === sk && w0.getRow(3).getCell(1).value === "Total", "Inventory Order export has the same rows as the screen, plus a Total line");
    ok(hd === "Product group|Product|Size|Color|SKU|Quantity|Pcs / Bag|Total Bags|Pcs / CBM|CBM|Unit price (RMB)|Total (RMB)", "export columns: Product group, Product, Size, Color, SKU, Quantity, Pcs / Bag, Total Bags, Pcs / CBM, CBM, Unit price (RMB), Total (RMB)");
    ok(w0.getRow(2).getCell(7).value == null && w0.getRow(2).getCell(12).value == null, "a SKU that is not in the Inventory Order Format has the bag and cost cells empty");
    // 4d. Inventory Order Format upload: the SKU gets a bag size, so the quantity becomes whole bags and the cost columns fill
    const ExcelJS = require("exceljs"), ff = "/tmp/claude-0/fmt.xlsx", mk = async (rows) => { const wf = new ExcelJS.Workbook(), sh = wf.addWorksheet("Order 30"); sh.addRow(["Product group", "Product", "Size", "Color", "SKU", "Pcs / Bag", "Pcs / CBM", "Unit price (RMB)"]); rows.forEach((r) => sh.addRow(r)); await wf.xlsx.writeFile(ff); };
    await mk([["Group A", "Prod A", "Q", "White", "FBS-" + sk.toLowerCase(), 7, 100, 12.5], ["Group B", "Prod B", "K", "Grey", "FX-BAD", 0, 100, 5], ["Group C", "Prod C", "S", "Blue", "FX-FMT2", 10, 200, 3]]);
    await p.goto(URL0, { waitUntil: "networkidle" });
    await p.setInputFiles("[data-testid=inv-f-file]", ff); await p.getByTestId("inv-f-go").click(); await p.getByTestId("inv-f-result").waitFor({ timeout: 30000 });
    const rf = (await p.getByTestId("inv-f-result").innerText()).replace(/\n/g, " ");
    const [fr] = await db`select count(*)::int n from inv_order_format where sku in (${sk}, 'FX-FMT2', 'FX-BAD')`;
    ok(/Saved 2 SKUs/.test(rf) && /Skipped 1/.test(rf) && fr.n === 2, "Inventory Order Format upload: 2 SKUs saved (FBS- ignored), the bad row reported (" + rf + ")");
    await mk([["Group A", "Prod A", "Q", "White", sk, 7, 100, 14]]);
    await p.setInputFiles("[data-testid=inv-f-file]", ff); await p.getByTestId("inv-f-go").click(); await p.getByTestId("inv-f-result").waitFor({ timeout: 30000 });
    const [fr2] = await db`select count(*)::int n, max(unit_price)::float pr from inv_order_format where sku = ${sk}`;
    ok(fr2.n === 1 && fr2.pr === 14, "uploading the same SKU again replaces it, no doubling");
    await p.goto(`${URL0}?iq=${encodeURIComponent(sk)}`, { waitUntil: "networkidle" });
    const q2 = num(await p.locator("[data-testid=io-row]").first().locator("[data-k=qty]").innerText());
    await mk([["Group A", "Prod A", "Q", "White", sk, 9, 100, 14]]);
    await p.goto(URL0, { waitUntil: "networkidle" }); await p.setInputFiles("[data-testid=inv-f-file]", ff); await p.getByTestId("inv-f-go").click(); await p.getByTestId("inv-f-result").waitFor({ timeout: 30000 });
    await p.goto(`${URL0}?iq=${encodeURIComponent(sk)}`, { waitUntil: "networkidle" });
    const q3 = num(await p.locator("[data-testid=io-row]").first().locator("[data-k=qty]").innerText());
    ok(Number.isInteger(q2) && q2 > 0 && q2 === q3, `the quantity is exact: it does not change with the bag size (bag 7: ${q2}, bag 9: ${q3}); Total Bags shows the fraction`);
    await mk([["Group A", "Prod A", "Q", "White", sk, 7, 100, 14]]);
    await p.goto(URL0, { waitUntil: "networkidle" }); await p.setInputFiles("[data-testid=inv-f-file]", ff); await p.getByTestId("inv-f-go").click(); await p.getByTestId("inv-f-result").waitFor({ timeout: 30000 });
    await p.goto(`${URL0}?iq=${encodeURIComponent(sk)}`, { waitUntil: "networkidle" });
    ok(Math.abs(num(await p.locator("[data-testid=io-row]").first().locator("td").nth(7).innerText()) - Math.round((q2 / 7) * 100) / 100) < 0.011, "Total Bags on the screen is qty / bag with up to 2 decimals");
    const [d2] = await Promise.all([p.waitForEvent("download"), p.getByTestId("io-export").click()]);
    await d2.saveAs(fp); const w2 = new ExcelJS.Workbook(); await w2.xlsx.readFile(fp); const r2 = w2.worksheets[0].getRow(2), v = (c) => { const x = r2.getCell(c).value; return x && typeof x === "object" ? x.result : x; };
    ok(v(1) === "Group A" && v(6) === q2 && v(7) === 7 && v(8) === q2 / 7 && v(9) === 100 && Math.abs(v(10) - q2 / 100) < 1e-9 && v(11) === 14 && Math.abs(v(12) - q2 * 14) < 1e-9, `export row: bags = qty / 7 (${v(8)}), CBM = qty / 100, total = qty x 14 (${v(12)})`);
    // all SKUs of the format file, in the file's order, 0 where nothing is needed; the screen lists only what to order, with totals
    await p.goto(`${URL0}?size=all`, { waitUntil: "networkidle" });
    const shown = await p.locator("[data-testid=io-row]").evaluateAll((r) => r.map((x) => x.getAttribute("data-sku")));
    ok(shown.includes(sk) && !shown.includes("FX-FMT2"), "the screen lists only the SKUs to order");
    ok(shown[0] === sk, "the screen follows the order of the Inventory Order Format file (its SKUs first, in file order)");
    const sumQ = (await p.locator("[data-testid=io-row] [data-k=qty]").allInnerTexts()).reduce((a, t) => a + num(t), 0);
    ok(num(await p.locator("[data-testid=io-totals] [data-k=Units]").innerText()) === sumQ && /Total RMB/.test(await p.getByTestId("io-totals").innerText()), `small totals on the screen: Units ${sumQ}, Bags, CBM, Total RMB`);
    const [d3] = await Promise.all([p.waitForEvent("download"), p.getByTestId("io-export").click()]);
    await d3.saveAs(fp); const w3 = new ExcelJS.Workbook(); await w3.xlsx.readFile(fp);
    const skus = []; w3.worksheets[0].eachRow((r, n) => { if (n > 1) skus.push([r.getCell(5).value, r.getCell(6).value]); });
    const iX = skus.findIndex((x) => x[0] === sk), iF = skus.findIndex((x) => x[0] === "FX-FMT2");
    ok(iX >= 0 && iF > iX && skus[iF][1] === 0, "export lists every SKU of the format file in the file's order, with 0 for the ones that need no order");
  }
  // 4e. Inventory In Transit: the purchase file without dates; the expected date is chosen on the screen; it leaves when the same order is uploaded as inventory
  {
    await db`delete from inv_transit`; await db`delete from inv_transit_orders`; await db`delete from inv_inbound where order_no = 31`;
    await p.goto(URL0, { waitUntil: "networkidle" });
    await p.goto(`${URL0}?size=all`, { waitUntil: "networkidle" });
    const covOf = () => p.$$eval("[data-testid=sm-row]", (r) => Object.fromEntries(r.map((x) => [x.getAttribute("data-sku"), Number(x.querySelector("[data-k=cover]").innerText.replace(/[^0-9]/g, "")) || 0])));
    const covNone = await covOf();
    await p.goto(URL0, { waitUntil: "networkidle" });
    const unitsNone = num(await p.locator("[data-testid=io-totals] [data-k=Units]").innerText());
    await p.setInputFiles("[data-testid=tr-file]", "/tmp/claude-0/transit31.xlsx"); await p.getByTestId("tr-go").click(); await p.getByTestId("tr-result").waitFor({ timeout: 30000 });
    const [t1] = await db`select count(*)::int n, coalesce(sum(qty),0)::int q from inv_transit where order_no = 31`;
    ok(t1.n > 60 && /order 31/.test(await p.getByTestId("tr-result").innerText()), `Order 31 file (no dates) saved to Inventory In Transit: ${t1.n} rows, ${t1.q} pcs`);
    await p.goto(URL0, { waitUntil: "networkidle" });
    ok((await p.locator("[data-testid=tr-row]").count()) === 1 && num(await p.locator("[data-testid=tr-row] [data-k=pcs]").innerText()) === t1.q && (await p.getByTestId("tr-nodate").count()) === 1, "the section lists Order 31 with its pieces and says the date is not chosen");
    await p.getByTestId("tr-open-31").click();
    ok((await p.locator("[data-testid=tr-line]").count()) === t1.n && (await p.getByTestId("tr-detail").innerText()).includes("NMP-Q-WH-ST"), `clicking Order 31 shows its ${t1.n} lines (Product, Variation, SKU, Quantity, Unit Cost)`);
    await p.goto(`${URL0}?size=all`, { waitUntil: "networkidle" });
    const covWith = await covOf(), ks = Object.keys(covNone);
    ok(ks.some((k) => covWith[k] > covNone[k]) && ks.every((k) => covWith[k] >= covNone[k]), `Coverage Days (and so Stock Order) count stock in transit: ${ks.filter((k) => covWith[k] > covNone[k]).length} SKUs now last longer`);
    await p.goto(URL0, { waitUntil: "networkidle" });
    const unitsBefore = num(await p.locator("[data-testid=io-totals] [data-k=Units]").innerText());
    await p.getByTestId("tr-date-31").fill(add(today, 20)); await p.waitForTimeout(1500);
    const [t2] = await db`select to_char(expected_date,'YYYY-MM-DD') d from inv_transit_orders where order_no = 31`;
    ok(t2.d === add(today, 20), "choosing a date on the calendar saves it");
    await p.goto(URL0, { waitUntil: "networkidle" });
    const unitsAfter = num(await p.locator("[data-testid=io-totals] [data-k=Units]").innerText());
    ok(unitsAfter <= unitsNone && unitsBefore < unitsNone, `stock in transit counts in Inventory Order: units to order ${unitsNone} without it, ${unitsBefore} with it (date not chosen), ${unitsAfter} (arriving in 20 days)`);
    await p.setInputFiles("[data-testid=tr-file]", "/tmp/claude-0/transit31.xlsx"); await p.getByTestId("tr-go").click(); await p.getByTestId("tr-result").waitFor({ timeout: 30000 });
    const [t3] = await db`select count(*)::int n from inv_transit where order_no = 31`; const [t4] = await db`select to_char(expected_date,'YYYY-MM-DD') d from inv_transit_orders where order_no = 31`;
    ok(t3.n === t1.n && t4.d === add(today, 20), "the same file again replaces the lines (no doubling) and keeps the chosen date");
    // the order arrives: uploaded in Upload New Inventory with a date
    const ExcelJS2 = require("exceljs"), wb31 = new ExcelJS2.Workbook(), sh31 = wb31.addWorksheet("Inbound Import"); sh31.addRow(["Order No", "Inbound Date", "Product Name", "Variation", "SKU", "Inbound Qty", "Landing Cost (RM)"]);
    sh31.addRow([31, today, "Fixture", "Q", "NMP-Q-WH-ST", 10, 5]); await wb31.xlsx.writeFile("/tmp/claude-0/in31.xlsx");
    await p.setInputFiles("[data-testid=inv-file]", "/tmp/claude-0/in31.xlsx"); await p.getByTestId("inv-go").click(); await p.getByTestId("inv-result").waitFor({ timeout: 30000 });
    const [t5] = await db`select (select count(*) from inv_transit where order_no = 31)::int a, (select count(*) from inv_transit_orders where order_no = 31)::int b`;
    ok(t5.a === 0 && t5.b === 0 && /arrived/.test(await p.getByTestId("inv-result").innerText()), "uploading Order 31 as new inventory removes it from Inventory In Transit");
    await p.setInputFiles("[data-testid=tr-file]", "/tmp/claude-0/transit31.xlsx"); await p.getByTestId("tr-go").click(); await p.getByTestId("tr-result").waitFor({ timeout: 30000 });
    ok(/already/i.test(await p.getByTestId("tr-result").innerText()), "an order number that is already inbound is not taken into transit");
    await db`delete from inv_inbound where order_no = 31`;
    // one Remove control for the section: choose the order, press Remove
    await p.setInputFiles("[data-testid=tr-file]", "/tmp/claude-0/transit31.xlsx"); await p.getByTestId("tr-go").click(); await p.getByTestId("tr-result").waitFor({ timeout: 30000 });
    await p.goto(URL0, { waitUntil: "networkidle" }); p.once("dialog", (d) => d.accept());
    await p.getByTestId("tr-remove-pick").selectOption("31"); await p.getByTestId("tr-remove-go").click(); await p.waitForTimeout(1500);
    const [t6] = await db`select (select count(*) from inv_transit)::int a, (select count(*) from inv_transit_orders)::int b`;
    ok(t6.a === 0 && t6.b === 0, "Remove: choose Order 31 in the one drop down and press Remove, it leaves Inventory In Transit");
  }
  ok(errs.length === 0, "no page errors" + (errs.length ? " " + errs[0] : ""));
  await db`delete from inv_parcels where order_id like 'FX%'`; await db`delete from inv_alternates where alt_sku like 'FX-%'`; await db`delete from inv_order_format`; await db`delete from inv_bundles where set_sku like 'FX-%'`; await db`delete from tt_orders where order_id like 'FX%'`; await db`delete from shopee_orders where order_sn like 'FX%'`; await db`delete from shopee_returns where return_sn like 'FX%'`;
  console.log(`\n${pass} passed, ${fail} failed`); await b.close(); await db.end(); process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(2); });
