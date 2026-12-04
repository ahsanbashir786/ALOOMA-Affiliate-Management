/* eslint-disable @typescript-eslint/no-require-imports, @typescript-eslint/no-unused-expressions */
// Step 6: log one contact for one or more asks and schedule the checks. Needs the app on :3100, the demo data (seed:demo) and DATABASE_URL.
// Clears follow_ups and follow-up contacts first. Needs the read-only login ro@test.local (e2e-followups-manage.js adds it; this adds it if missing).
const { chromium } = require("playwright");
const postgres = require("postgres");
const BASE = "http://localhost:3100";
const db = postgres(process.env.DATABASE_URL, { prepare: false, max: 1 });
let pass = 0, fail = 0;
const ok = (c, n) => { c ? pass++ : fail++; console.log((c ? "PASS  " : "FAIL  ") + n); };
const kl = (d = 0) => new Date(Date.now() + 8 * 3600e3 + d * 86400e3).toISOString().slice(0, 10);
const C = "nabila.finds18", OTHER = "nabila.corner";
const P1 = "bs_nwp_set", P2 = "mp_nwp", P3 = "pillow_protectors";
const key = (kind, c, pk) => `${kind}|${c}|${pk}|`;
async function login(p, email) {
  await p.goto(BASE + "/login"); await p.fill("input[name=email]", email); await p.fill("input[name=password]", "Passw0rd!test");
  await Promise.all([p.waitForURL((u) => !/login/.test(u.pathname)), p.click("button[type=submit]")]);
}
const gone = (p, id) => p.waitForFunction((i) => !document.querySelector(`[data-testid=fu-row][data-id="${i}"]`), id, { timeout: 30000 });

(async () => {
  const U = async (e) => (await db`select id::text, name from users where email = ${e}`)[0];
  const mgr = await U("manager@test.local"), own = await U("owner@test.local");
  if (!(await U("ro@test.local"))) {
    await db`insert into roles (key, name, read_only) values ('e2e-readonly', 'E2E Read Only', true) on conflict (key) do nothing`;
    await db`insert into role_permissions (role_id, permission) select (select id from roles where key = 'e2e-readonly'), permission from role_permissions where role_id = (select id from roles where key = 'viewer') on conflict do nothing`;
    await db`insert into users (name, email, password_hash, role_id, active) select 'Test Read Only', 'ro@test.local', password_hash, (select id from roles where key = 'e2e-readonly'), true from users where email = 'owner@test.local'`;
  }
  const reset = async () => {
    await db`delete from follow_ups`; await db`delete from follow_up_contacts`;
    await db`delete from staff_events where details->>'action' = 'Follow-up'`;
    const ins = async (kind, c, pk, ask, owner, due) => (await db`insert into follow_ups (kind, username, product_key, same_key, ask, owner_id, due_on, created_by)
      values (${kind}, ${c}, ${pk}, ${key(kind, c, pk)}, ${ask}, ${owner}::uuid, ${due}::date, ${own.id}::uuid) returning id`)[0].id;
    return { a: await ins("reconnect", C, P1, "Follow up on the bedsheet set.", own.id, kl(0)), b: await ins("reconnect", C, P2, "Follow up on the protector.", mgr.id, kl(0)), c: await ins("reconnect", C, P3, "Follow up on the pillow protector.", own.id, kl(0)), x: await ins("fresh_video", OTHER, P1, "Another creator's ask.", own.id, kl(0)) };
  };
  const counts = async () => ({
    contacts: (await db`select count(*)::int as n from follow_up_contacts`)[0].n,
    events: (await db`select count(*)::int as n from staff_events where kind = 'contacted' and details->>'action' = 'Follow-up'`)[0].n,
    checks: (await db`select count(*)::int as n from follow_ups where kind = 'check_progress'`)[0].n,
    all: (await db`select count(*)::int as n from follow_ups`)[0].n,
  });
  const b = await chromium.launch(); const errs = [];
  const ctx = await b.newContext({ viewport: { width: 1440, height: 1200 } });
  const p = await ctx.newPage(); p.on("pageerror", (e) => errs.push(e.message));
  const sent = []; p.on("request", (r) => { const h = r.headers()["next-action"]; if (r.method() === "POST" && h) sent.push({ id: h, body: r.postData() ?? "", url: r.url(), type: r.headers()["content-type"] }); });
  await login(p, "owner@test.local");
  const todayCount = async () => Number((await p.locator("[data-tab=today]").innerText()).split("\n").find((l) => /^\d/.test(l.trim())));
  const rowOf = (id) => p.locator(`[data-testid=fu-row][data-id="${id}"]`);
  const open = async () => { await p.goto(BASE + "/affiliate/actions", { waitUntil: "networkidle" }); await p.evaluate(() => document.querySelectorAll("[data-testid=fu-later]").forEach((d) => { d.open = true; })); };

  // ── Step 1: three open asks for one creator; one message covers two products ──
  let s = await reset();
  await open();
  const todayBefore = await todayCount();
  const rowA = rowOf(s.a);
  await rowA.getByTestId("fu-log").click();
  const form = rowA.getByTestId("fu-log-form");
  const covers = await form.getByTestId("fu-cover").evaluateAll((els) => els.map((e) => ({ id: Number(e.getAttribute("data-id")), ticked: e.querySelector("[data-testid=fu-cover-tick]").checked, locked: e.querySelector("[data-testid=fu-cover-tick]").disabled })));
  ok(covers.length === 3 && covers.find((c) => c.id === s.a).ticked && covers.find((c) => c.id === s.a).locked && !covers.find((c) => c.id === s.b).ticked && !covers.find((c) => c.id === s.c).ticked && !covers.some((c) => c.id === s.x), `form: the current ask is preselected; the creator's 2 other open asks are offered, unticked; another creator's ask is not (${covers.map((c) => `#${c.id}${c.ticked ? "✓" : ""}`).join(" ")})`);
  ok(/Open TikTok/.test(await form.getByTestId("fu-open-chat").innerText()), "form: has a chat link");
  const pre = await counts();
  const popup = ctx.waitForEvent("page", { timeout: 3000 }).catch(() => null);
  await form.getByTestId("fu-open-chat").evaluate((a) => { a.removeAttribute("target"); a.addEventListener("click", (e) => e.preventDefault(), { once: true }); a.click(); }); void popup; // click it without leaving the page
  ok(JSON.stringify(await counts()) === JSON.stringify(pre), "opening the chat link records nothing (no contact, no event, no task)");
  await form.getByTestId("fu-cover").nth(covers.findIndex((c) => c.id === s.b)).getByTestId("fu-cover-tick").check();
  const dates = await form.getByTestId("fu-check-date").evaluateAll((els) => els.map((e) => e.value));
  ok(dates.length === 2 && dates.every((d) => d === kl(3)), `form: each covered ask suggests the check ${kl(3)} (3 calendar days, Malaysia date)`);
  await form.getByTestId("fu-log-save").click();
  await gone(p, s.a); await gone(p, s.b);
  const ct = (await db`select * from follow_up_contacts`);
  const asks = await db`select id, status, closed_contact_id, closed_by::text as cb from follow_ups where id in (${s.a}, ${s.b}, ${s.c}) order by id`;
  const chk = await db`select parent_id, product_key, owner_id::text as o, to_char(due_on,'YYYY-MM-DD') as d, status, from_contact_id, username from follow_ups where kind = 'check_progress' order by parent_id`;
  ok(ct.length === 1 && ct[0].contacted_by === own.id && ct[0].username === C && ct[0].channel === "whatsapp" && Date.now() - new Date(ct[0].contacted_at).getTime() < 120000, "database: exactly one contact, by the logged-in staff member, with the time, for the creator");
  ok((await counts()).events === 1, "database: one contact event in the creator's history log");
  ok(asks.find((x) => x.id === s.a).status === "completed" && asks.find((x) => x.id === s.b).status === "completed" && asks.filter((x) => x.id !== s.c).every((x) => x.closed_contact_id === ct[0].id && x.cb === own.id), "the two covered asks are Completed and linked to that contact");
  ok(asks.find((x) => x.id === s.c).status === "open" && asks.find((x) => x.id === s.c).closed_contact_id === null, `the untouched ask #${s.c} is still open and has no contact`);
  ok(chk.length === 2 && chk.find((x) => x.parent_id === s.a)?.product_key === P1 && chk.find((x) => x.parent_id === s.a)?.o === own.id && chk.find((x) => x.parent_id === s.b)?.product_key === P2 && chk.find((x) => x.parent_id === s.b)?.o === mgr.id && chk.every((x) => x.d === kl(3) && x.status === "open" && x.from_contact_id === ct[0].id && x.username === C), "two Check progress tasks: each linked to its ask and the contact, with that ask's product and owner, due in 3 days");
  await open();
  ok((await p.locator("[data-testid=fu-row][data-kind=check_progress]").count()) === 2 && (await todayCount()) === todayBefore - 2, `Today's Work: the 2 checks are listed (Coming Up) and the Today count fell by the 2 closed asks (${todayBefore} → ${await todayCount()})`);
  const panel = await (await ctx.request.get(BASE + `/api/creators/${C}/panel`)).json();
  const entries = (panel.history ?? []).filter((h) => /Follow-up/.test(h.text));
  ok(entries.length === 1 && /Contacted – Follow-up \(Bedsheet.*\+ Mattress Protector.*\) via WhatsApp/.test(entries[0].text) && entries[0].by === "Test Owner", `creator history (panel): one contact entry for both products, via WhatsApp, by Test Owner${entries[0] ? ` — "${entries[0].text.slice(0, 110)}", ${entries[0].at}` : " [none: " + JSON.stringify(Object.keys(panel)) + "]"}`);

  // ── Step 2: change one date, No further check for the other ──
  s = await reset();
  await open();
  const rA = rowOf(s.a); await rA.getByTestId("fu-log").click();
  const f2 = rA.getByTestId("fu-log-form");
  await f2.getByTestId("fu-cover").nth((await f2.getByTestId("fu-cover").evaluateAll((els) => els.map((e) => Number(e.getAttribute("data-id"))))).indexOf(s.b)).getByTestId("fu-cover-tick").check();
  const cov = f2.getByTestId("fu-cover");
  const idx = async (id) => (await cov.evaluateAll((els) => els.map((e) => Number(e.getAttribute("data-id"))))).indexOf(id);
  await cov.nth(await idx(s.a)).getByTestId("fu-check-date").fill(kl(5));
  await cov.nth(await idx(s.b)).getByTestId("fu-check-none").check();
  ok(await cov.nth(await idx(s.b)).getByTestId("fu-check-date").isDisabled(), "form: No further check greys out that ask's date");
  await f2.getByTestId("fu-log-note").fill("They said Friday.");
  const before = sent.length;
  await f2.getByTestId("fu-log-save").click(); await gone(p, s.a); await gone(p, s.b);
  const logReq = sent.slice(before).find((x) => /requestKey/.test(x.body));
  const chk2 = await db`select parent_id, product_key, o.name as owner, to_char(due_on,'YYYY-MM-DD') as d from follow_ups f left join users o on o.id = f.owner_id where kind = 'check_progress'`;
  ok(chk2.length === 1 && chk2[0].parent_id === s.a && chk2[0].d === kl(5) && chk2[0].owner === "Test Owner" && chk2[0].product_key === P1 && (await db`select note from follow_up_contacts`)[0].note === "They said Friday.", `database: only the dated check exists (#${s.a}'s, ${kl(5)}, Test Owner); none for #${s.b}; the optional note was kept`);
  await open();
  const rows = await p.locator("[data-testid=fu-card] [data-testid=fu-row]").evaluateAll((els) => els.map((e) => ({ kind: e.getAttribute("data-kind"), owner: e.getAttribute("data-owner"), due: e.getAttribute("data-due"), product: e.getAttribute("data-product"), later: !!e.closest("[data-testid=fu-later]") })));
  const checkRows = rows.filter((r) => r.kind === "check_progress");
  ok(checkRows.length === 1 && checkRows[0].owner === "Test Owner" && checkRows[0].due === kl(5) && checkRows[0].product === P1 && checkRows[0].later, `Today's Work: only the dated check shows, under Test Owner, due ${kl(5)} (Coming Up)`);
  await p.goto(BASE + `/affiliate/actions?fo=${mgr.id}`, { waitUntil: "networkidle" });
  ok((await p.locator("[data-testid=fu-row][data-kind=check_progress]").count()) === 0, "Test Manager's list: no check (their ask got No further check)");

  // ── Step 3: retry, plain Complete, Check progress, read-only ──
  const afterSave = await counts();
  ok(!!logReq, "captured the real save request to retry");
  const retry = () => ctx.request.post(logReq.url, { headers: { "next-action": logReq.id, "content-type": logReq.type ?? "text/plain;charset=UTF-8", accept: "text/x-component" }, data: logReq.body });
  const r1 = await retry(); const t1 = await r1.text();
  await Promise.all([retry(), retry(), retry()]);
  const afterRetry = await counts();
  ok(JSON.stringify(afterRetry) === JSON.stringify(afterSave) && afterRetry.contacts === 1 && afterRetry.checks === 1 && /"existing":true/.test(t1), `retrying the same save (4 times, 3 at once): still ${afterRetry.contacts} contact, ${afterRetry.events} event, ${afterRetry.checks} check; the answer says it was already saved`);
  // a stale page: the ask was closed meanwhile, so a different form cannot record a second contact
  s = await reset();
  const stale = await ctx.newPage(); await stale.goto(BASE + "/affiliate/actions", { waitUntil: "networkidle" });
  await open();
  await rowOf(s.a).getByTestId("fu-log").click(); await rowOf(s.a).getByTestId("fu-log-save").click(); await gone(p, s.a);
  const staleRow = stale.locator(`[data-testid=fu-row][data-id="${s.a}"]`);
  await staleRow.getByTestId("fu-log").click(); await staleRow.getByTestId("fu-log-save").click();
  await staleRow.getByTestId("fu-manage-error").waitFor();
  const c3 = await counts();
  ok(c3.contacts === 1 && c3.events === 1 && /already closed/.test(await staleRow.getByTestId("fu-manage-error").innerText()), `an old tab saving again (different form) is refused: ${c3.contacts} contact, "${(await staleRow.getByTestId("fu-manage-error").innerText()).slice(0, 60)}…"`);
  await stale.close();
  // plain Complete: no outreach recorded
  const evBefore = (await db`select count(*)::int as n from staff_events where username = ${OTHER}`)[0].n, ctBefore = (await counts()).contacts;
  await open();
  await rowOf(s.x).getByTestId("fu-complete").click(); await gone(p, s.x);
  const xr = (await db`select status, closed_contact_id from follow_ups where id = ${s.x}`)[0];
  ok(xr.status === "completed" && xr.closed_contact_id === null && (await counts()).contacts === ctBefore && (await db`select count(*)::int as n from staff_events where username = ${OTHER}`)[0].n === evBefore, "plain Complete closes the ask and records no contact, no event, no check");
  // completing a Check progress task closes it and schedules nothing
  const chkRow = await db`select id from follow_ups where kind = 'check_progress'`;
  ok(chkRow.length === 1, "a check exists from the stale-page test");
  if (chkRow.length === 1) {
    const before2 = await counts(); await open();
    await rowOf(chkRow[0].id).getByTestId("fu-complete").click(); await gone(p, chkRow[0].id);
    const after2 = await counts();
    ok((await db`select status from follow_ups where id = ${chkRow[0].id}`)[0].status === "completed" && after2.all === before2.all && after2.contacts === before2.contacts && after2.checks === before2.checks, "completing a Check progress task closes it and schedules no other task");
  }
  // history shows the contact
  await open(); await p.getByTestId("fu-history").locator("summary").click();
  ok(/Contact logged via WhatsApp/.test(await p.getByTestId("fu-history").innerText()), "History: an ask closed by a contact says so; plain Complete does not");

  // read-only
  s = await reset();
  const ro = await b.newContext({ viewport: { width: 1440, height: 1100 } }); const rp = await ro.newPage();
  await login(rp, "ro@test.local"); await rp.goto(BASE + "/affiliate/actions", { waitUntil: "networkidle" });
  ok((await rp.locator("[data-testid=fu-row]").count()) >= 1 && (await rp.getByTestId("fu-log").count()) === 0 && (await rp.getByTestId("fu-manage").count()) === 0, "read-only: sees the follow-ups but has no Log Contact button");
  const snap = JSON.stringify([await counts(), await db`select id, status from follow_ups order by id`]);
  const body = logReq.body.replace(/"requestKey":"[^"]+"/, '"requestKey":"readonlyattempt0123456789abcd"').replace(/"askIds":\[[^\]]*\]/, `"askIds":[${s.a}]`);
  const rr = await ro.request.post(logReq.url, { headers: { "next-action": logReq.id, "content-type": logReq.type ?? "text/plain;charset=UTF-8", accept: "text/x-component" }, data: body, maxRedirects: 0 });
  ok(JSON.stringify([await counts(), await db`select id, status from follow_ups order by id`]) === snap && /denied|readonly/.test((rr.headers()["x-action-redirect"] ?? "") + (await rr.text())), `read-only: a replayed Log Contact request is refused (${rr.headers()["x-action-redirect"] ?? rr.status()}) and records nothing`);

  ok(errs.length === 0, `no page errors (${errs.slice(0, 2).join(" | ")})`);
  await b.close(); await db.end();
  console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
})().catch(async (e) => { console.error(e); await db.end(); process.exit(1); });
