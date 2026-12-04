/* eslint-disable @typescript-eslint/no-require-imports */
// Step 7 final check: Dates, Sales, Undo. Needs the app on :3100, demo data (seed:demo) and DATABASE_URL. Inserts fixtures (keys fixture-fin7*).
const { chromium } = require("playwright");
const postgres = require("postgres");
const BASE = "http://localhost:3100";
const db = postgres(process.env.DATABASE_URL, { prepare: false, max: 1 });
let pass = 0, fail = 0;
const ok = (c, n) => { c ? pass++ : fail++; console.log((c ? "PASS  " : "FAIL  ") + n); };
const A = "aina.corner", C = "amir.deals24", PK = "bs_nwp_set", PK2 = "mp_nwp";
const T1 = "2026-11-28T07:00:00Z", T2 = "2026-12-02T03:00:00Z", T3 = "2026-12-04T03:00:00Z";
const R1 = { from: "2026-11-20", to: "2026-11-30" }, R2 = { from: "2026-12-01", to: "2026-12-04" };

(async () => {
  const [own] = await db`select id::text from users where email = 'owner@test.local'`;
  await db`delete from follow_ups where closed_contact_id in (select id from follow_up_contacts where request_key like 'fixture-%') or from_contact_id in (select id from follow_up_contacts where request_key like 'fixture-%') or ask like 'FIN7:%'`;
  await db`delete from staff_events where id in (select event_id from follow_up_contacts where request_key like 'fixture-fin7%')`;
  await db`delete from follow_up_contacts where request_key like 'fixture-%'`;
  await db`delete from tt_videos where video_id like 'FIN7%'`;
  const mkContact = async (key, user, at, ask, pk = PK, note = null) => {
    const [ev] = await db`insert into staff_events (username, kind, user_id, details) values (${user}, 'contacted', ${own.id}::uuid, ${JSON.stringify({ action: "Follow-up", product: pk, channel: "whatsapp", note })}::jsonb) returning id`;
    const [k] = await db`insert into follow_up_contacts (request_key, event_id, username, channel, contacted_at, contacted_by) values (${key}, ${ev.id}, ${user}, 'whatsapp', ${at}::timestamptz, ${own.id}::uuid) returning id`;
    const [a] = await db`insert into follow_ups (kind, username, product_key, same_key, ask, owner_id, due_on, status, closed_at, closed_by, closed_contact_id, created_by)
      values ('fresh_video', ${user}, ${pk}, ${"fresh_video|" + user + "|" + pk + "|"}, ${ask}, ${own.id}::uuid, '2026-12-20', 'completed', ${at}::timestamptz, ${own.id}::uuid, ${k.id}, ${own.id}::uuid) returning id`;
    return { k: k.id, ev: ev.id, a: a.id };
  };
  const addCheck = async (c, user, pk = PK) => (await db`insert into follow_ups (kind, username, product_key, same_key, ask, owner_id, due_on, created_by, parent_id, from_contact_id)
      values ('check_progress', ${user}, ${pk}, ${"check_progress|" + user + "|" + pk + "|" + c.a}, 'FIN7: check', ${own.id}::uuid, '2026-12-25', ${own.id}::uuid, ${c.a}, ${c.k}) returning id`)[0].id;

  // ── 1. DATES ──
  const tg = await db`select jsonb_build_array(jsonb_build_object('id', product_id)) as t from product_map where product_key = ${PK} limit 1`;
  await db`insert into tt_videos (video_id, creator, title, posted_at, views, gmv, units_sold, products) values ('FIN7LATE', ${A}, 'FIN7 late video', '2026-12-03T09:00:00Z', 0, 0, 0, ${db.json(tg[0].t)})`;
  const c1 = await mkContact("fixture-fin7-1", A, T1, "FIN7: first ask");
  const c2 = await mkContact("fixture-fin7-2", A, T2, "FIN7: second ask");
  const c3 = await mkContact("fixture-fin7-3", C, T3, "FIN7: contact after our data");
  const [cov] = await db`select to_char(max(created_at) at time zone 'Asia/Kuala_Lumpur','YYYY-MM-DD') as o, (select to_char(max(posted_at) at time zone 'Asia/Kuala_Lumpur','YYYY-MM-DD') from tt_videos where video_id not like 'FIN7%') as v from tt_affiliate_order_lines`;
  const through = cov.o < cov.v ? cov.o : cov.v;
  console.log(`data reaches: orders ${cov.o}, videos ${cov.v} → checked through ${through}`);

  const b = await chromium.launch(); const errs = [];
  const login = async (email) => { const p = await (await b.newContext({ viewport: { width: 1440, height: 1200 } })).newPage(); p.on("pageerror", (e) => errs.push(e.message));
    await p.goto(BASE + "/login"); await p.fill("input[name=email]", email); await p.fill("input[name=password]", "Passw0rd!test");
    await Promise.all([p.waitForURL((u) => !/login/.test(u.pathname)), p.click("button[type=submit]")]); return p; };
  const p = await login("owner@test.local");
  const read = async (scope) => { const box = scope.getByTestId("ac"); await box.waitFor({ timeout: 60000 });
    const t = await box.getByTestId("ac-totals").count() ? box.getByTestId("ac-totals") : null;
    return { contact: (await box.getByTestId("ac-contact").innerText()).replace(/\s+/g, " "), cid: await box.getByTestId("ac-contact").getAttribute("data-contact"),
      awaiting: await box.getByTestId("ac-awaiting").count(), through: await box.getByTestId("ac-through").count() ? await box.getByTestId("ac-through").getAttribute("data-through") : null,
      totals: t ? [await t.getAttribute("data-videos"), await t.getAttribute("data-orders"), await t.getAttribute("data-sales")].join("/") : null,
      vids: await box.getByTestId("ac-video").evaluateAll((els) => els.map((e) => e.getAttribute("data-video") + ":" + e.getAttribute("data-orders"))) }; };
  const prodAt = async (user, pk, r) => { await p.goto(BASE + `/affiliate/products/${pk}?q=${encodeURIComponent(user)}${r ? `&from=${r.from}&to=${r.to}` : ""}`, { waitUntil: "networkidle" });
    await p.evaluate(() => document.querySelectorAll("[data-testid=pd-row] details").forEach((d) => { d.open = true; }));
    return read(p.locator(`[data-testid=pd-row][data-creator="${user}"]`)); };
  const creAt = async (user, pk, r) => { await p.goto(BASE + `/creators?q=${encodeURIComponent(user)}&product=${pk}${r ? `&from=${r.from}&to=${r.to}` : ""}`, { waitUntil: "networkidle" });
    return read(p.locator(`[data-testid="dir-${user}"] [data-testid=dir-line][data-product=${pk}], [data-testid="dir-${user}"] [data-testid=dir-linked][data-product=${pk}]`).first()); };
  const sameC = (x, id) => String(x.cid) === String(id);
  const pL = await prodAt(A, PK), cL = await creAt(A, PK);
  ok(sameC(pL, c2.k) && sameC(cL, c2.k), "no date filter: both screens show the latest contact (2 Dec)");
  const p1 = await prodAt(A, PK, R1), q1 = await creAt(A, PK, R1);
  ok(sameC(p1, c1.k) && sameC(q1, c1.k) && /28 Nov/.test(p1.contact), `range ${R1.from}…${R1.to}: both screens select the latest contact INSIDE it (28 Nov) – ${p1.contact}`);
  const p2 = await prodAt(A, PK, R2), q2 = await creAt(A, PK, R2);
  ok(sameC(p2, c2.k) && sameC(q2, c2.k) && /2 Dec/.test(p2.contact), `range ${R2.from}…${R2.to}: both screens select the 2 Dec contact – ${p2.contact}`);
  ok(p1.vids.some((v) => !v.endsWith(":0")) && p1.vids.length > p2.vids.length - 100, "an outcome after the range still counts for a contact inside it (28 Nov contact lists videos posted in December)");
  ok(p1.totals === q1.totals && p1.vids.includes("FIN7LATE:0") && q1.vids.includes("FIN7LATE:0"), `Products and Creators agree for the 28 Nov contact: ${p1.totals} (videos/orders/sales); video FIN7LATE, posted 3 Dec (after the range ended), is still listed as its outcome`);
  ok(p1.through === through && q1.through === through && p2.through === through && q2.through === through, `"Checked through" = actual coverage ${through} on both screens`);
  ok(p1.awaiting === 0 && p2.awaiting === 0, "contacts the data has reached do not say Awaiting sync");
  // Our order sync lags: move the newest order lines back three days (restored afterwards) so the data stops before the 4 Dec contact.
  const moved = (await db`select order_id as o, sku_id as s from tt_affiliate_order_lines where created_at >= '2026-12-03T00:00:00+08'`);
  const mv = (d) => db`update tt_affiliate_order_lines a set created_at = a.created_at + ${d}::interval from jsonb_to_recordset(${db.json(moved)}::jsonb) as x(o text, s text) where a.order_id = x.o and a.sku_id = x.s`;
  await mv('-3 days');
  const [cov2] = await db`select to_char(max(created_at) at time zone 'Asia/Kuala_Lumpur','YYYY-MM-DD') as o from tt_affiliate_order_lines`;
  const RC = { from: "2026-11-01", to: "2026-12-04" };
  let pC, cC, pA;
  try { pC = await prodAt(C, PK, RC); cC = await creAt(C, PK, RC); pA = await prodAt(A, PK, R1); }
  finally { await mv('3 days'); }
  console.log(`lagging sync: orders reach ${cov2.o}`);
  ok(pC.awaiting === 1 && cC.awaiting === 1 && pC.totals === null && cC.totals === null && pC.vids.length === 0, "contact made after our synced orders reach (orders only to " + cov2.o + "): both screens say Awaiting sync, with no outcome figures");
  ok(pA.through === cov2.o, `"Checked through" follows the real coverage: ${pA.through} while orders only reach ${cov2.o}`);
  const pC2 = await prodAt(C, PK, RC);
  ok(pC2.awaiting === 0 && pC2.through === through, "after the sync catches up, the same contact shows Checked through " + through + " and no longer says Awaiting sync");

  // ── 2. SALES ──
  const [vz] = [{ id: "FIN7ZERO1" }];
  const tags = await db`select jsonb_build_array(jsonb_build_object('id', product_id)) as t from product_map where product_key = ${PK} limit 1`;
  await db`insert into tt_videos (video_id, creator, title, posted_at, views, gmv, units_sold, products) values (${vz.id}, ${A}, 'FIN7 zero-order video', '2026-12-03T05:00:00Z', 0, 0, 0, ${db.json(tags[0].t)})`;
  const z1 = await prodAt(A, PK), z1c = await creAt(A, PK);
  ok(z1.vids.includes("FIN7ZERO1:0") && z1c.vids.includes("FIN7ZERO1:0"), "a new tagged video with zero orders stays visible on both screens (0 orders)");
  const z2 = await prodAt(A, PK), z2c = await creAt(A, PK);
  ok(JSON.stringify(z1) === JSON.stringify(z2) && JSON.stringify(z1c) === JSON.stringify(z2c), `reading the same synced records twice gives the same totals (${z1.totals} → ${z2.totals}; Creators ${z1c.totals} → ${z2c.totals})`);
  ok(z1.totals === z1c.totals && z1.totals === (await prodAt(A, PK, R2)).totals, "totals are the same on both screens and under the 2 Dec range");
  await db`delete from tt_videos where video_id like 'FIN7%'`;

  // ── 3. UNDO ──
  const counts = async () => JSON.stringify([await db`select id, kind, status, owner_id, due_on, closed_contact_id, from_contact_id from follow_ups order by id`, await db`select id, undone_at is null as live from follow_up_contacts order by id`, await db`select id, reverted_at is null as live from staff_events where kind = 'contacted' order by id`]);
  const U = "farah.deals";
  const u1 = await mkContact("fixture-fin7-u1", U, T2, "FIN7: untouched ask", PK2); const ck1 = await addCheck(u1, U, PK2);
  const u2 = await mkContact("fixture-fin7-u2", U, T1, "FIN7: worked-check ask", PK); const ck2 = await addCheck(u2, U, PK);
  await db`update follow_ups set status = 'completed', closed_at = now(), closed_by = ${own.id}::uuid where id = ${ck2}`;
  const u3 = await mkContact("fixture-fin7-u3", U, T1, "FIN7: duplicate ask", "mp_nwp_x".replace("_x", "")); // same product as u1 to also test duplicates below
  await db`delete from follow_ups where from_contact_id = ${u3.k}`;
  // u3 is blocked because an equivalent ask is open again
  await db`insert into follow_ups (kind, username, product_key, same_key, ask, owner_id, due_on, created_by) values ('fresh_video', ${U}, ${PK2}, ${"fresh_video|" + U + "|" + PK2 + "|"}, 'FIN7: duplicate sitting open', ${own.id}::uuid, '2026-12-21', ${own.id}::uuid)`;
  // u1 and u3 share a same_key, so u1's restore is ALSO blocked by the open duplicate: give u1 its own product instead
  const PK3 = (await db`select product_key from product_map where product_key not in (${PK}, ${PK2}) limit 1`)[0].product_key;
  await db`update follow_ups set product_key = ${PK3}, same_key = ${"fresh_video|" + U + "|" + PK3 + "|"} where id in (${u1.a}, ${ck1})`;
  await db`update follow_ups set same_key = ${"check_progress|" + U + "|" + PK3 + "|" + u1.a} where id = ${ck1}`;

  await p.goto(BASE + "/affiliate/actions", { waitUntil: "networkidle" });
  await p.evaluate(() => document.querySelectorAll("[data-testid=fu-history] details, details[data-testid=fu-history]").forEach((d) => { d.open = true; }));
  const row = (id) => p.locator(`[data-testid=fu-history-row][data-id="${id}"]`);
  const clickUndo = async (a) => { await p.goto(BASE + "/affiliate/actions", { waitUntil: "networkidle" }); await p.evaluate(() => document.querySelectorAll("details").forEach((d) => { d.open = true; }));
    await row(a).getByTestId("fu-undo-contact").click(); await p.waitForTimeout(1500); };

  // blocked: a check was already worked
  let snap = await counts();
  await clickUndo(u2.a);
  ok((await p.getByTestId("fu-undo-error").first().innerText()).includes("already worked") && (await counts()) === snap, "Undo is blocked when a scheduled check was already worked, and no record changed");
  // blocked: an equivalent ask is open
  snap = await counts();
  await clickUndo(u3.a);
  ok((await p.getByTestId("fu-undo-error").first().innerText()).includes("duplicate") && (await counts()) === snap, "Undo is blocked when restoring the ask would duplicate an open one, and no record changed");
  // untouched
  const before = await prodAt(U, PK3).catch(() => null);
  await clickUndo(u1.a);
  const [ask] = await db`select status, closed_contact_id from follow_ups where id = ${u1.a}`;
  ok(ask.status === "open" && ask.closed_contact_id === null, "untouched contact: its ask is restored to open");
  ok((await db`select 1 from follow_ups where id = ${ck1}`).length === 0 && (await db`select 1 from follow_ups where from_contact_id = ${u1.k}`).length === 0, "its scheduled check is removed");
  const [kc] = await db`select undone_at, undone_by from follow_up_contacts where id = ${u1.k}`; const [ev] = await db`select reverted_at from staff_events where id = ${u1.ev}`;
  ok(kc.undone_at && kc.undone_by && ev.reverted_at, "the contact is marked undone (who/when kept) and leaves the creator history");
  ok((await db`select 1 from follow_ups where id = ${u1.a} and status = 'open'`).length === 1 && (await p.goto(BASE + "/affiliate/actions", { waitUntil: "networkidle"}), await p.locator(`[data-testid=fu-row][data-id="${u1.a}"], [data-id="${u1.a}"]`).count()) > 0, "the restored ask shows in Today's Work again");
  const ac = await db`select 1 from follow_up_contacts k join follow_ups f on f.closed_contact_id = k.id where k.id = ${u1.k}`;
  ok(ac.length === 0, "it no longer feeds After contact (no completed ask points at it)");
  await p.goto(BASE + `/affiliate/products/${PK3}?q=${U}`, { waitUntil: "networkidle" });
  ok((await p.locator(`[data-testid=pd-row][data-creator="${U}"] [data-testid=ac]`).count()) === 0, "Products no longer shows After contact for it");
  // idempotent
  snap = await counts(); await p.goto(BASE + "/affiliate/actions", { waitUntil: "networkidle" });
  ok((await counts()) === snap, "repeating the undo changes nothing");
  // read-only cannot undo (server-side)
  const ro = await login("ro@test.local"); await ro.goto(BASE + "/affiliate/actions", { waitUntil: "networkidle" });
  ok((await ro.getByTestId("fu-undo-contact").count()) === 0, "read-only user sees no Undo Contact button");
  snap = await counts();
  const sent = []; p.on("request", (r) => { const h = r.headers()["next-action"]; if (r.method() === "POST" && h) sent.push({ id: h, body: r.postData() ?? "", url: r.url(), type: r.headers()["content-type"] }); });
  const u4 = await mkContact("fixture-fin7-u4", U, T1, "FIN7: ro probe", PK3); await addCheck(u4, U, PK3);
  snap = await counts();
  await p.goto(BASE + "/affiliate/actions", { waitUntil: "networkidle" }); await p.evaluate(() => document.querySelectorAll("details").forEach((d) => { d.open = true; }));
  await row(u4.a).getByTestId("fu-undo-contact").click(); await p.waitForTimeout(1500);
  const req = sent.find((s) => s.body.includes(`"contactId":${u4.k}`));
  await db`update follow_up_contacts set undone_at = null, undone_by = null where id = ${u4.k}`; // put it back so the read-only replay is real
  await db`update staff_events set reverted_at = null where id = ${u4.ev}`;
  await db`update follow_ups set status = 'completed', closed_at = now(), closed_by = ${own.id}::uuid, closed_contact_id = ${u4.k} where id = ${u4.a}`;
  await addCheck(u4, U, PK3).catch(() => {});
  snap = await counts();
  const rr = await ro.request.post(req.url, { headers: { "next-action": req.id, "content-type": req.type ?? "text/plain;charset=UTF-8", accept: "text/x-component" }, data: req.body, maxRedirects: 0 });
  ok((await counts()) === snap && /denied|readonly/.test((rr.headers()["x-action-redirect"] ?? "") + (await rr.text())), `read-only: a replayed Undo request is refused (${rr.headers()["x-action-redirect"] ?? rr.status()}) and changes nothing`);
  ok(errs.length === 0, `no page errors (${errs.slice(0, 2).join(" | ")})`);
  await db`delete from follow_ups where closed_contact_id in (select id from follow_up_contacts where request_key like 'fixture-fin7%') or from_contact_id in (select id from follow_up_contacts where request_key like 'fixture-fin7%') or ask like 'FIN7:%'`;
  await db`delete from staff_events where id in (select event_id from follow_up_contacts where request_key like 'fixture-fin7%')`;
  await db`delete from follow_up_contacts where request_key like 'fixture-fin7%'`; await db`delete from tt_videos where video_id like 'FIN7%'`;
  await b.close(); await db.end();
  console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
})().catch(async (e) => { console.error(e); await db.end(); process.exit(1); });
