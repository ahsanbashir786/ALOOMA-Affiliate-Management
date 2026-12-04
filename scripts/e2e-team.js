/* eslint-disable @typescript-eslint/no-require-imports */
// Prompt 8: Staff Progress on the Team screen. Needs the app on :3100, demo data and DATABASE_URL. Clears follow-ups; inserts fixtures (keys fixture-team*).
const { chromium } = require("playwright");
const postgres = require("postgres");
const BASE = "http://localhost:3100";
const db = postgres(process.env.DATABASE_URL, { prepare: false, max: 1 });
let pass = 0, fail = 0;
const ok = (c, n) => { c ? pass++ : fail++; console.log((c ? "PASS  " : "FAIL  ") + n); };
const A = "bs_nwp_set", B = "mp_nwp", CR = "aina.corner", CR2 = "amir.deals24";
const kl = (n) => new Date(Date.now() + 8 * 3600e3 + n * 86400e3).toISOString().slice(0, 10);
const TO = "2026-11-18T02:00:00Z", TM = "2026-11-25T02:00:00Z"; // owner then manager, 10:00 Malaysia

(async () => {
  await db`delete from staff_events where id in (select event_id from follow_up_contacts where request_key like 'fixture-%')`;
  await db`delete from follow_ups`; await db`delete from follow_up_contacts`;
  const U = async (e) => (await db`select id::text, name from users where email = ${e}`)[0];
  const own = await U("owner@test.local"), mgr = await U("manager@test.local"), vw = await U("viewer@test.local");
  const b = await chromium.launch(); const errs = [];
  const p = await (await b.newContext({ viewport: { width: 1440, height: 1200 } })).newPage(); p.on("pageerror", (e) => errs.push(e.message));
  await p.goto(BASE + "/login"); await p.fill("input[name=email]", "owner@test.local"); await p.fill("input[name=password]", "Passw0rd!test");
  await Promise.all([p.waitForURL((u) => !/login/.test(u.pathname)), p.click("button[type=submit]")]);
  const team = async (qs = "") => { await p.goto(BASE + "/affiliate/team" + qs, { waitUntil: "networkidle" });
    const out = {}; for (const r of await p.locator("[data-testid=tp-row]").all()) { const g = async (t) => (await r.getByTestId(t).innerText()).trim();
      out[await r.getAttribute("data-name")] = { overdue: await g("tp-overdue"), today: await g("tp-today"), completed: await g("tp-completed"), videos: await g("tp-videos"), orders: await g("tp-orders"), sales: await g("tp-sales"), el: r }; }
    return out; };
  const ins = (kind, c, pk, ask, owner, due) => db`insert into follow_ups (kind, username, product_key, same_key, ask, evidence, owner_id, due_on, created_by) values (${kind}, ${c}, ${pk}, ${kind + "|" + c + "|" + pk + "|"}, ${ask}, 'test', ${owner}::uuid, ${due}::date, ${own.id}::uuid) returning id`;

  // ── Step 1: reassign, complete, cancel ──
  const [{ id: t1 }] = await ins("reconnect", "farah.deals", A, "Task one", own.id, kl(-3));
  const [{ id: t2 }] = await ins("reconnect", "farah.deals", B, "Task two", own.id, kl(0));
  await ins("reconnect", "farah.haul61", A, "Task three (later)", own.id, kl(5));
  let t = await team();
  ok(t["Test Owner"].overdue === "1" && t["Test Owner"].today === "1" && t["Test Manager"].overdue === "0" && t["Test Manager"].completed === "0", `start: Test Owner overdue 1 / due today 1; Test Manager 0 (${t["Test Owner"].overdue}/${t["Test Owner"].today}, ${t["Test Manager"].overdue})`);
  ok((await p.getByTestId("tp-group-workload").innerText()) === "Current Workload", "the first two columns are labelled Current Workload");
  await p.goto(BASE + "/affiliate/actions", { waitUntil: "networkidle" });
  const r1 = p.locator(`[data-testid=fu-row][data-id="${t1}"]`); await r1.getByTestId("fu-edit").click(); await r1.getByTestId("fu-edit-owner").selectOption(mgr.id); await r1.getByTestId("fu-edit-save").click();
  await p.waitForFunction((id) => document.querySelector(`[data-testid=fu-row][data-id="${id}"] [data-testid=fu-row-owner]`)?.textContent?.includes("Test Manager"), t1, { timeout: 30000 });
  t = await team();
  ok(t["Test Owner"].overdue === "0" && t["Test Manager"].overdue === "1", "reassigned: the overdue task moves to Test Manager's workload");
  await p.goto(BASE + "/affiliate/actions", { waitUntil: "networkidle" });
  await p.locator(`[data-testid=fu-row][data-id="${t1}"] [data-testid=fu-complete]`).click();
  await p.waitForFunction((id) => !document.querySelector(`[data-testid=fu-row][data-id="${id}"]`), t1, { timeout: 30000 });
  t = await team();
  ok(t["Test Owner"].completed === "1" && t["Test Manager"].completed === "0" && t["Test Manager"].overdue === "0", "completed by Test Owner: the completion is Test Owner's, Test Manager's workload is empty");
  await p.goto(BASE + "/affiliate/actions", { waitUntil: "networkidle" });
  await p.locator(`[data-testid=fu-row][data-id="${t2}"] [data-testid=fu-cancel]`).click();
  await p.waitForFunction((id) => !document.querySelector(`[data-testid=fu-row][data-id="${id}"]`), t2, { timeout: 30000 });
  t = await team();
  ok(t["Test Owner"].completed === "1" && t["Test Owner"].today === "0", "cancelled task: leaves the workload and adds no completion (Completed stays 1)");
  await p.goto(BASE + "/affiliate/team"); await p.evaluate(() => document.querySelectorAll("[data-testid=tp-row]").forEach((d) => { d.open = true; }));
  const ownRow = p.locator("[data-testid=tp-row][data-name='Test Owner']");
  ok((await ownRow.locator(`[data-testid=tp-task][data-task="${t1}"]`).count()) === 1 && (await ownRow.locator(`[data-testid=tp-task][data-task="${t2}"]`).count()) === 0, "evidence: the completed task is listed under Test Owner, the cancelled one is not");

  // ── Step 2: two staff contact the same creator about the same product ──
  await db`delete from follow_ups`;
  const mk = async (key, who, user, pk, at) => { const [ev] = await db`insert into staff_events (username, kind, user_id, details) values (${user}, 'contacted', ${who}::uuid, ${JSON.stringify({ action: "Follow-up", product: pk, channel: "whatsapp" })}::jsonb) returning id`;
    const [k] = await db`insert into follow_up_contacts (request_key, event_id, username, channel, contacted_at, contacted_by) values (${key}, ${ev.id}, ${user}, 'whatsapp', ${at}::timestamptz, ${who}::uuid) returning id`;
    await db`insert into follow_ups (kind, username, product_key, same_key, ask, owner_id, due_on, status, closed_at, closed_by, closed_contact_id, created_by) values ('fresh_video', ${user}, ${pk}, ${"fresh_video|" + user + "|" + pk + "|"}, 'fixture ask', ${who}::uuid, '2026-12-20', 'completed', ${at}::timestamptz, ${who}::uuid, ${k.id}, ${who}::uuid)`; return k.id; };
  const ko = await mk("fixture-team-o", own.id, CR, A, TO), km = await mk("fixture-team-m", mgr.id, CR, A, TM);
  // Expected, from the raw tables
  const tagged = await db`select v.video_id as id, v.posted_at from tt_videos v where v.creator = ${CR} and v.posted_at > ${TO}::timestamptz
    and exists (select 1 from jsonb_array_elements(coalesce(v.products,'[]'::jsonb)) q join product_map pm on pm.product_id = q->>'id' and pm.product_key = ${A}) order by 2`;
  const raw = {};
  for (const v of tagged) { const [x] = await db`select count(distinct a.order_id)::int as n, coalesce(sum(coalesce(a.price,0)*coalesce(a.quantity,1)),0)::float8 as s from tt_affiliate_order_lines a join product_map pm on pm.product_id = a.product_id and pm.product_key = ${A}
      where a.content_id = ${v.id} and upper(coalesce(a.content_type,'')) like '%VIDEO%' and not coalesce(a.fully_return,false) and not exists (select 1 from tt_cancellations c where c.order_id = a.order_id and c.status ~* '(success|complete|done)')`; raw[v.id] = x; }
  const tm = new Date(TM).getTime();
  const mine = (who) => tagged.filter((v) => (new Date(v.posted_at).getTime() > tm) === (who === "m")).map((v) => v.id);
  const sum = (ids) => ({ n: ids.length, o: ids.reduce((s, i) => s + raw[i].n, 0), s: ids.reduce((s, i) => s + raw[i].s, 0) });
  const eo = sum(mine("o")), em = sum(mine("m"));
  console.log(`expected: owner's contact → ${mine("o").join(",")} (${eo.o} orders, RM ${eo.s}); manager's contact → ${mine("m").join(",")} (${em.o} orders, RM ${em.s})`);
  ok(eo.n >= 1 && em.n >= 2 && em.o > 0, "the example has a video between the two contacts and several after the later one, all selling");
  const rm = (n) => "RM " + Math.round(n).toLocaleString("en-MY");
  const check = async (qs, who, label) => { const t2 = await team(qs); const r = t2[who.name]; return { r, t2 }; };
  const wide = "?from=2026-11-01&to=2026-12-04";
  let w = await team(wide);
  ok(w["Test Owner"].videos === String(eo.n) && w["Test Owner"].orders === String(eo.o) && w["Test Owner"].sales === rm(eo.s), `both contacts in range: Test Owner ${w["Test Owner"].videos} video / ${w["Test Owner"].orders} orders / ${w["Test Owner"].sales}`);
  ok(w["Test Manager"].videos === String(em.n) && w["Test Manager"].orders === String(em.o) && w["Test Manager"].sales === rm(em.s), `Test Manager ${w["Test Manager"].videos} videos / ${w["Test Manager"].orders} orders / ${w["Test Manager"].sales}`);
  ok(Number(w["Test Owner"].videos) + Number(w["Test Manager"].videos) === tagged.length && Number(w["Test Owner"].orders) + Number(w["Test Manager"].orders) === eo.o + em.o, `each video counted once across staff (${tagged.length} videos, ${eo.o + em.o} orders in total)`);
  const n = (await team("?from=2026-11-24&to=2026-12-04"));
  ok(n["Test Owner"].videos === "0" && n["Test Manager"].videos === String(em.n) && n["Test Manager"].orders === String(em.o), "date filter that keeps only the later contact: Test Manager's figures are unchanged, and the earlier video is NOT given to them");
  const e = (await team("?from=2026-12-01&to=2026-12-04"));
  ok(e["Test Owner"].videos === "0" && e["Test Manager"].videos === "0", "date filter with no contact inside it: no After contact figures for anyone");
  // Evidence reconciliation
  w = await team(wide); await p.evaluate(() => document.querySelectorAll("[data-testid=tp-row]").forEach((d) => { d.open = true; }));
  const vids = await p.locator("[data-testid=tp-video]").evaluateAll((els) => els.map((e) => ({ id: e.getAttribute("data-video"), orders: Number(e.getAttribute("data-orders")), sales: Number(e.getAttribute("data-sales")), who: e.closest("[data-testid=tp-row]").getAttribute("data-name"), href: e.querySelector("a").href })));
  ok(vids.length === tagged.length && new Set(vids.map((v) => v.id)).size === vids.length, `evidence lists each video once (${vids.map((v) => v.id).join(", ")})`);
  ok(vids.every((v) => v.orders === raw[v.id].n && Math.abs(v.sales - raw[v.id].s) < 0.01 && v.href === `https://www.tiktok.com/@${CR}/video/${v.id}`), "every video's orders and sales equal the raw order lines of this product on that video; each links to its TikTok page");
  ok(vids.filter((v) => v.who === "Test Owner").every((v) => mine("o").includes(v.id)) && vids.filter((v) => v.who === "Test Manager").every((v) => mine("m").includes(v.id)), "each video sits under the most recent contact before it was posted");
  const links = await p.locator("[data-testid=tp-row][data-name='Test Manager'] [data-testid=tp-contact]").first().evaluate((el) => ({ c: el.querySelector("[data-testid=tp-creator]").getAttribute("href"), p: el.querySelector("[data-testid=tp-product]").getAttribute("href"), t: el.textContent }));
  ok(links.c === `/creators/${CR}` && links.p === `/affiliate/products/${A}` && /25 Nov/.test(links.t), `creator and product links reuse the existing pages; contact date shown (${links.t.slice(0, 70)})`);
  await p.locator("[data-testid=tp-row][data-name='Test Manager']").screenshot({ path: process.env.SHOT || "/tmp/claude-0/team-row.png" });

  // ── Awaiting sync ──
  await mk("fixture-team-v", vw.id, CR2, A, "2026-12-04T03:00:00Z");
  const moved = await db`select order_id as o, sku_id as s from tt_affiliate_order_lines where created_at >= '2026-12-03T00:00:00+08'`;
  const mv = (d) => db`update tt_affiliate_order_lines a set created_at = a.created_at + ${d}::interval from jsonb_to_recordset(${db.json(moved)}::jsonb) as x(o text, s text) where a.order_id = x.o and a.sku_id = x.s`;
  await mv("-3 days"); let lag;
  try { lag = await team(wide); } finally { await mv("3 days"); }
  const vwRow = Object.keys(lag).find((k) => k === vw.name);
  ok(vwRow && lag[vwRow].videos === "Awaiting sync" && lag[vwRow].orders === "–", `coverage short of the contact day: that person's row says Awaiting sync (${vwRow})`);
  const back = await team(wide);
  ok(back[vw.name].videos === "0", "once the data reaches the contact day it shows figures again (0 videos so far)");
  ok(errs.length === 0, `no page errors (${errs.slice(0, 2).join(" | ")})`);
  await db`delete from staff_events where id in (select event_id from follow_up_contacts where request_key like 'fixture-team%')`; await db`delete from follow_ups`; await db`delete from follow_up_contacts where request_key like 'fixture-team%'`;
  await b.close(); await db.end();
  console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
})().catch(async (e) => { console.error(e); await db.end(); process.exit(1); });
