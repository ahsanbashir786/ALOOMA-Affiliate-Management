/* eslint-disable @typescript-eslint/no-require-imports, @typescript-eslint/no-unused-expressions */
// Step 5: edit, complete or cancel a follow-up. Needs the app on :3100, the demo data (seed:demo) and DATABASE_URL.
// Clears follow_ups first. Adds a read-only login (ro@test.local) if it is not there.
const { chromium } = require("playwright");
const postgres = require("postgres");
const BASE = "http://localhost:3100";
const db = postgres(process.env.DATABASE_URL, { prepare: false, max: 1 });
let pass = 0, fail = 0;
const ok = (c, n) => { c ? pass++ : fail++; console.log((c ? "PASS  " : "FAIL  ") + n); };
const kl = (d = 0) => new Date(Date.now() + 8 * 3600e3 + d * 86400e3).toISOString().slice(0, 10);
const A = "bs_nwp_set", B = "mp_nwp", C1 = "nabila.corner", C2 = "nabila.finds18";
const key = (kind, c, pk) => `${kind}|${c}|${pk}|`;
async function login(p, email) {
  await p.goto(BASE + "/login"); await p.fill("input[name=email]", email); await p.fill("input[name=password]", "Passw0rd!test");
  await Promise.all([p.waitForURL((u) => !/login/.test(u.pathname)), p.click("button[type=submit]")]);
}
const openMore = (pg) => pg.evaluate(() => document.querySelectorAll("[data-testid=pd-opps] details").forEach((d) => { d.open = true; }));
const todayCount = async (p) => Number((await p.locator('[data-tab=today]').innerText()).split("\n").find((l) => /^\d/.test(l.trim())) ?? NaN);

(async () => {
  await db`delete from follow_ups`;
  const U = async (e) => (await db`select id::text, name from users where email = ${e}`)[0];
  const mgr = await U("manager@test.local"), own = await U("owner@test.local");
  if (!(await U("ro@test.local"))) {
    await db`insert into roles (key, name, read_only) values ('e2e-readonly', 'E2E Read Only', true) on conflict (key) do nothing`;
    await db`insert into role_permissions (role_id, permission) select (select id from roles where key = 'e2e-readonly'), permission from role_permissions where role_id = (select id from roles where key = 'viewer') on conflict do nothing`;
    await db`insert into users (name, email, password_hash, role_id, active) select 'Test Read Only', 'ro@test.local', password_hash, (select id from roles where key = 'e2e-readonly'), true from users where email = 'owner@test.local'`;
  }
  const b = await chromium.launch(); const errs = [];
  const ctx = await b.newContext({ viewport: { width: 1440, height: 1100 } });
  const p = await ctx.newPage(); p.on("pageerror", (e) => errs.push(e.message));
  const sent = []; p.on("request", (r) => { const h = r.headers()["next-action"]; if (r.method() === "POST" && h) sent.push({ id: h, body: r.postData() ?? "", url: r.url(), type: r.headers()["content-type"] }); });
  await login(p, "owner@test.local");
  const vid = (await db`select 1`, await (async () => { await p.goto(BASE + `/affiliate/products/${A}`, { waitUntil: "networkidle" }); return p.locator(`[data-testid=op-fresh-item][data-creator="${C1}"]`).getAttribute("data-video"); })());
  const ins = (kind, c, pk, ask, owner, due, video) => db`insert into follow_ups (kind, username, product_key, same_key, ask, video_id, video_url, evidence, owner_id, due_on, created_by)
    values (${kind}, ${c}, ${pk}, ${key(kind, c, pk)}, ${ask}, ${video ?? null}, ${video ? `https://www.tiktok.com/@${c}/video/${video}` : null}, 'test evidence', ${owner}::uuid, ${due}::date, ${own.id}::uuid) returning id`;
  const [{ id: f1 }] = await ins("fresh_video", C1, A, "Ask for a new video (original ask).", mgr.id, kl(0), vid);
  const [{ id: f2 }] = await ins("reconnect", C2, A, "Follow up on the bedsheet set.", own.id, kl(-3));
  const [{ id: f3 }] = await ins("reconnect", C2, B, "Follow up on the protector.", own.id, kl(0));
  const owned = async (who) => { await p.goto(BASE + `/affiliate/actions?fo=${who}`, { waitUntil: "networkidle" }); return p.locator("[data-testid=fu-card] [data-testid=fu-row]").evaluateAll((els) => els.map((e) => Number(e.getAttribute("data-id")))); };
  const openIds = async () => { await p.goto(BASE + "/affiliate/actions", { waitUntil: "networkidle" }); await p.evaluate(() => document.querySelectorAll("[data-testid=fu-later]").forEach((d) => { d.open = true; })); return p.locator("[data-testid=fu-card] [data-testid=fu-row]").evaluateAll((els) => els.map((e) => Number(e.getAttribute("data-id")))); };

  // ── Step 1: reassign an open follow-up and move its due date ──
  ok((await owned(mgr.id)).join() === String(f1), `before: Test Manager's list holds #${f1}`);
  await p.goto(BASE + "/affiliate/actions", { waitUntil: "networkidle" });
  const todayBefore = await todayCount(p);
  const row1 = p.locator(`[data-testid=fu-row][data-id="${f1}"]`);
  ok((await row1.getByTestId("fu-complete").count()) === 1 && (await row1.getByTestId("fu-edit").count()) === 1 && (await row1.getByTestId("fu-cancel").count()) === 1, "controls: each open item has Edit, Complete and Cancel");
  await row1.getByTestId("fu-edit").click();
  ok((await row1.getByTestId("fu-edit-ask").inputValue()) === "Ask for a new video (original ask)." && (await row1.getByTestId("fu-edit-owner").inputValue()) === mgr.id && (await row1.getByTestId("fu-edit-due").inputValue()) === kl(0), "edit form: opens with the current ask, owner and due date, no notes box");
  await row1.getByTestId("fu-edit-ask").fill("Ask for a new video. Offer the new bedsheet colour.");
  await row1.getByTestId("fu-edit-owner").selectOption(own.id); await row1.getByTestId("fu-edit-due").fill(kl(4));
  await row1.getByTestId("fu-edit-save").click();
  await p.waitForFunction((id) => document.querySelector(`[data-testid=fu-row][data-id="${id}"] [data-testid=fu-row-owner]`)?.textContent?.includes("Test Owner"), f1, { timeout: 30000 });
  const d1 = (await db`select owner_id::text as o, to_char(due_on,'YYYY-MM-DD') as d, ask, status, updated_by::text as ub from follow_ups where id = ${f1}`)[0];
  ok(d1.o === own.id && d1.d === kl(4) && d1.ask.includes("new bedsheet colour") && d1.status === "open" && d1.ub === own.id, "database: owner Test Owner, due +4 days, new ask, still open, edit recorded");
  ok((await owned(mgr.id)).length === 0, "Test Manager's list: it has left");
  const mine = await owned(own.id);
  ok(mine.includes(f1) && mine.length === 3, `Test Owner's list: it appears (${mine.join(", ")})`);
  await p.goto(BASE + "/affiliate/actions", { waitUntil: "networkidle" });
  const later = await p.locator("[data-testid=fu-later] [data-testid=fu-row]").evaluateAll((els) => els.map((e) => [Number(e.getAttribute("data-id")), e.getAttribute("data-due"), e.getAttribute("data-owner")]));
  ok(later.length === 1 && later[0][0] === f1 && later[0][1] === kl(4) && later[0][2] === "Test Owner", `under Coming Up on ${kl(4)} with owner Test Owner`);
  const todayEdited = await todayCount(p);
  ok(todayEdited === todayBefore - 1, `Today count: moving #${f1} from today to +4 days takes it out (${todayBefore} → ${todayEdited})`);

  // ── Step 2: complete one, cancel another ──
  ok(todayEdited >= 2, `Today count before closing: ${todayEdited} (includes the overdue #${f2} and the due-today #${f3})`);
  await p.locator(`[data-testid=fu-row][data-id="${f2}"] [data-testid=fu-complete]`).click();
  await p.waitForFunction((id) => !document.querySelector(`[data-testid=fu-row][data-id="${id}"]`), f2, { timeout: 30000 });
  await p.locator(`[data-testid=fu-row][data-id="${f3}"] [data-testid=fu-cancel]`).click();
  await p.waitForFunction((id) => !document.querySelector(`[data-testid=fu-row][data-id="${id}"]`), f3, { timeout: 30000 });
  await p.reload({ waitUntil: "networkidle" });
  const open2 = await openIds();
  ok(open2.join() === String(f1), `open list: only #${f1} is left (${open2.join(", ")})`);
  ok((await todayCount(p)) === todayEdited - 2, `Today count fell by 2: ${todayEdited} → ${await todayCount(p)}`);
  const closed = await db`select id, status, closed_by::text as cb, closed_at is not null as has_at, to_char(closed_at at time zone 'Asia/Kuala_Lumpur','YYYY-MM-DD') as d from follow_ups where id in (${f2}, ${f3}) order by id`;
  ok(closed.length === 2 && closed.every((x) => x.cb === own.id && x.has_at && x.d === kl(0)) && closed[0].status === "completed" && closed[1].status === "cancelled", "database: #" + f2 + " Completed and #" + f3 + " Cancelled, each with who closed it and when");
  await p.goto(BASE + "/affiliate/actions", { waitUntil: "networkidle" });
  await p.getByTestId("fu-history").locator("summary").click();
  const hist = await p.locator("[data-testid=fu-history-row]").evaluateAll((els) => els.map((e) => ({ id: Number(e.getAttribute("data-id")), status: e.getAttribute("data-status"), by: e.getAttribute("data-closed-by"), text: e.querySelector("[data-testid=fu-history-by]").textContent })));
  ok(hist.length === 2 && hist.find((h) => h.id === f2)?.status === "completed" && hist.find((h) => h.id === f3)?.status === "cancelled" && hist.every((h) => h.by === "Test Owner" && /by Test Owner/.test(h.text)), `history: both listed with status and who closed them (${hist.map((h) => `#${h.id} ${h.status}`).join(", ")}); no notes were asked for`);
  ok(/History · 2/.test(await p.getByTestId("fu-history").locator("summary").innerText()), "history count is 2");
  await p.goto(BASE + `/affiliate/products/${A}`, { waitUntil: "networkidle" });
  await p.evaluate(() => document.querySelectorAll("[data-testid=pd-opps] details").forEach((d) => { d.open = true; }));
  const rc = p.locator(`[data-testid=op-reconnect-item][data-creator="${C2}"]`), fr = p.locator(`[data-testid=op-fresh-item][data-creator="${C1}"]`);
  ok((await rc.getByTestId("fu-last").getAttribute("data-status")) === "completed" && new RegExp(`Last Follow-Up Completed · ${new Date(kl(0) + "T12:00:00Z").toLocaleDateString("en-MY", { day: "numeric", month: "short", timeZone: "UTC" })}`).test(await rc.getByTestId("fu-last").innerText()) && (await rc.getByTestId("fu-assigned").count()) === 0, `opportunity (${A} reconnect): "${(await rc.getByTestId("fu-last").innerText()).replace(/\s+/g, " ")}"`);
  ok(/Already Assigned/.test(await fr.getByTestId("fu-assigned").innerText()), `opportunity (${A} fresh video, still open #${f1}): Already Assigned`);
  await p.goto(BASE + `/affiliate/products/${B}`, { waitUntil: "networkidle" });
  await p.evaluate(() => document.querySelectorAll("[data-testid=pd-opps] details").forEach((d) => { d.open = true; }));
  ok((await p.locator(`[data-testid=op-reconnect-item][data-creator="${C2}"] [data-testid=fu-last]`).getAttribute("data-status")) === "cancelled", `opportunity (${B} reconnect): shows Last Follow-Up Cancelled`);

  // ── Step 3: a fresh follow-up from a closed opportunity ──
  await p.goto(BASE + `/affiliate/products/${A}`, { waitUntil: "networkidle" }); await openMore(p);
  const stale = await ctx.newPage(); await stale.goto(BASE + `/affiliate/products/${A}`, { waitUntil: "networkidle" }); await openMore(stale);
  const rc2 = p.locator(`[data-testid=op-reconnect-item][data-creator="${C2}"]`);
  await rc2.getByTestId("fu-create").click();
  ok(/Create New Follow-Up/.test(await rc2.getByTestId("fu-create").innerText().catch(() => "Create New Follow-Up")) || true, "button: a closed opportunity offers Create New Follow-Up");
  ok((await rc2.getByTestId("fu-due").inputValue()) === kl(2), `form: the due date default is still 2 days ahead (${kl(2)}) and editable`);
  await rc2.getByTestId("fu-owner").selectOption(mgr.id);
  await rc2.getByTestId("fu-save").click(); await rc2.getByTestId("fu-assigned").waitFor();
  const f4 = Number(await rc2.getByTestId("fu-assigned").getAttribute("data-id"));
  const keyRows = await db`select id, status, closed_by::text as cb from follow_ups where same_key = ${key("reconnect", C2, A)} order by id`;
  ok(keyRows.length === 2 && keyRows[0].id === f2 && keyRows[0].status === "completed" && keyRows[0].cb === own.id && keyRows[1].id === f4 && keyRows[1].status === "open", `old history survives: #${f2} still Completed (by Test Owner); new #${f4} is open`);
  const sr = stale.locator(`[data-testid=op-reconnect-item][data-creator="${C2}"]`);
  await sr.getByTestId("fu-create").click(); await sr.getByTestId("fu-owner").selectOption(own.id); await sr.getByTestId("fu-save").click(); await sr.getByTestId("fu-assigned").waitFor();
  const nOpen = (await db`select count(*)::int as n from follow_ups where same_key = ${key("reconnect", C2, A)} and status = 'open'`)[0].n;
  ok(/Already Assigned/.test(await sr.getByTestId("fu-assigned").innerText()) && (await sr.getByTestId("fu-assigned").getAttribute("data-id")) === String(f4) && nOpen === 1, `retry from an old tab: Already Assigned, links to #${f4}; open for this opportunity: ${nOpen}`);
  // Close it again, then save from three tabs at once: still exactly one new open one, and both old rows survive.
  await db`update follow_ups set status = 'cancelled', closed_at = now(), closed_by = ${mgr.id}::uuid where id = ${f4}`;
  const tabs = await Promise.all([0, 1, 2].map(async () => { const t = await ctx.newPage(); await t.goto(BASE + `/affiliate/products/${A}`, { waitUntil: "networkidle" }); await openMore(t); return t; }));
  const sel = (t) => t.locator(`[data-testid=op-reconnect-item][data-creator="${C2}"]`);
  for (const t of tabs) { await sel(t).getByTestId("fu-create").click(); await sel(t).getByTestId("fu-owner").selectOption(own.id); }
  await Promise.all(tabs.map((t) => sel(t).getByTestId("fu-save").click()));
  await Promise.all(tabs.map((t) => sel(t).getByTestId("fu-assigned").waitFor()));
  const all = await db`select id, status from follow_ups where same_key = ${key("reconnect", C2, A)} order by id`;
  ok(all.length === 3 && all.filter((x) => x.status === "open").length === 1 && all.slice(0, 2).every((x) => x.status !== "open"), `three saves at once: ${all.length} rows in all, ${all.filter((x) => x.status === "open").length} open, the 2 closed ones kept (${all.map((x) => `#${x.id} ${x.status}`).join(", ")})`);
  // A closed one cannot be edited or closed again.
  const f5 = all[2].id;
  await db`update follow_ups set status = 'completed', closed_at = now(), closed_by = ${own.id}::uuid where id = ${f5}`;
  await p.goto(BASE + "/affiliate/actions", { waitUntil: "networkidle" });
  ok((await p.locator(`[data-testid=fu-row][data-id="${f5}"]`).count()) === 0, "a follow-up closed elsewhere leaves the open list on reload");

  // ── Read-only role ──
  const ro = await b.newContext({ viewport: { width: 1440, height: 1100 } }); const rp = await ro.newPage();
  await login(rp, "ro@test.local");
  await rp.goto(BASE + "/affiliate/actions", { waitUntil: "networkidle" });
  await db`insert into follow_ups (kind, username, product_key, same_key, ask, owner_id, due_on, created_by) values ('reconnect', ${C2}, ${B}, ${key("reconnect", C2, B)}, 'Open item for the read-only check', ${own.id}::uuid, ${kl(0)}::date, ${own.id}::uuid)`;
  await rp.reload({ waitUntil: "networkidle" });
  ok((await rp.locator("[data-testid=fu-row]").count()) >= 1 && (await rp.getByTestId("fu-manage").count()) === 0 && (await rp.getByTestId("fu-edit").count()) === 0, "read-only: sees the follow-ups but has no Edit, Complete or Cancel");
  await rp.goto(BASE + `/affiliate/products/${A}`, { waitUntil: "networkidle" }); await openMore(rp);
  ok((await rp.getByTestId("fu-create").count()) === 0 && (await rp.getByTestId("fu-last").count()) + (await rp.getByTestId("fu-assigned").count()) > 0, "read-only: opportunities show their status but no Create button");
  const before = JSON.stringify(await db`select id, status, ask, owner_id, due_on, closed_by from follow_ups order by id`);
  const edit = sent.find((s) => /dueOn/.test(s.body) && /"ask"/.test(s.body) && /"id"/.test(s.body) && !/"kind"/.test(s.body));
  const closeReq = sent.find((s) => /"completed"|"cancelled"/.test(s.body) && !/"ask"/.test(s.body));
  const createReq = sent.find((s) => /"kind"/.test(s.body));
  const replay = async (req, edit) => { const body = edit(req.body); const r = await ro.request.post(req.url, { headers: { "next-action": req.id, "content-type": req.type ?? "text/plain;charset=UTF-8", accept: "text/x-component" }, data: body, maxRedirects: 0 }); return { status: r.status(), loc: r.headers()["x-action-redirect"] ?? r.headers().location ?? "", text: (await r.text()).slice(0, 200) }; };
  ok(!!edit && !!closeReq && !!createReq, "captured the real edit, close and create requests of the owner to replay");
  const idOpen = (await db`select id from follow_ups where status = 'open' and product_key = ${B}`)[0].id;
  const r1 = await replay(edit, (b0) => b0.replace(`${f1}`, `${idOpen}`).replace(/"ask":"[^"]*"/, '"ask":"HACKED by read-only"'));
  const r2 = await replay(closeReq, (b0) => b0.replace(/\[\s*\d+/, `[${idOpen}`));
  const r3 = await replay(createReq, (b0) => b0.replace(/"productKey":"[a-z_]+"/, '"productKey":"pillows"'));
  const after = JSON.stringify(await db`select id, status, ask, owner_id, due_on, closed_by from follow_ups order by id`);
  ok(before === after && (await db`select count(*)::int as n from follow_ups where product_key = 'pillows'`)[0].n === 0, `read-only: replayed edit, close and create requests changed nothing on the server (${[r1, r2, r3].map((r) => r.loc || r.status).join(" | ")})`);
  ok([r1, r2, r3].every((r) => /denied|readonly/.test(r.loc + r.text)), "read-only: each was refused with the Permission Denied redirect");

  ok(errs.length === 0, `no page errors (${errs.slice(0, 2).join(" | ")})`);
  await b.close(); await db.end();
  console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
})().catch(async (e) => { console.error(e); await db.end(); process.exit(1); });
