/* eslint-disable @typescript-eslint/no-require-imports, @typescript-eslint/no-unused-expressions */
// Step 4: product opportunity → follow-up → Today's Work. Needs the app on :3100, the demo data (seed:demo) and DATABASE_URL.
// Clears follow_ups and the owners of the creators it uses before it starts.
const { chromium } = require("playwright");
const postgres = require("postgres");
const BASE = "http://localhost:3100";
const db = postgres(process.env.DATABASE_URL, { prepare: false, max: 1 });
let pass = 0, fail = 0;
const ok = (c, n) => { c ? pass++ : fail++; console.log((c ? "PASS  " : "FAIL  ") + n); };
const kl = (d = 0) => new Date(Date.now() + 8 * 3600e3 + d * 86400e3).toISOString().slice(0, 10);
const A = "bs_nwp_set", B = "mp_nwp", C1 = "nabila.corner", C2 = "nabila.finds18";

(async () => {
  await db`delete from follow_ups`;
  const [mgr] = await db`select id::text from users where email = 'manager@test.local'`;
  const [own] = await db`select id::text, name from users where email = 'owner@test.local'`;
  await db`delete from creator_owners where username in (${C1}, ${C2})`;
  await db`insert into creator_owners (username, user_id) values (${C1}, ${mgr.id}::uuid)`;

  const b = await chromium.launch(); const errs = [];
  const ctx = await b.newContext({ viewport: { width: 1440, height: 1000 } });
  const p = await ctx.newPage();
  p.on("pageerror", (e) => errs.push(e.message));
  await p.goto(BASE + "/login"); await p.fill("input[name=email]", "owner@test.local"); await p.fill("input[name=password]", "Passw0rd!test");
  await Promise.all([p.waitForURL((u) => !/login/.test(u.pathname)), p.click("button[type=submit]")]);
  const openAll = (pg) => pg.evaluate(() => document.querySelectorAll("[data-testid=pd-opps] details").forEach((d) => { d.open = true; }));

  // 1) The form carries over the creator, product, ask and video.
  await p.goto(BASE + `/affiliate/products/${A}`, { waitUntil: "networkidle" });
  const stale = await ctx.newPage(); await stale.goto(BASE + `/affiliate/products/${A}`, { waitUntil: "networkidle" }); // a second tab, opened before saving
  const item = p.locator(`[data-testid=op-fresh-item][data-creator="${C1}"]`);
  const vid = await item.getAttribute("data-video");
  await item.getByTestId("fu-create").click();
  const form = item.getByTestId("fu-form");
  ok((await form.getByTestId("fu-creator").innerText()) === `@${C1}` && (await form.getByTestId("fu-product").getAttribute("data-key")) === A && /Bedsheet/i.test(await form.getByTestId("fu-product").innerText()), `form: creator @${C1} and product ${await form.getByTestId("fu-product").innerText()}`);
  ok((await form.getByTestId("fu-video").innerText()).includes(vid) && (await form.locator("[data-testid=fu-video] a").getAttribute("href")).endsWith(`/video/${vid}`), `form: the older video ${vid} is carried over with its link`);
  const ask0 = await form.getByTestId("fu-ask").inputValue();
  ok(/new video/.test(ask0) && /older video/.test(ask0) && ask0.includes(C1), `form: the recommended ask is filled in ("${ask0.slice(0, 80)}…")`);
  ok((await form.getByTestId("fu-owner").inputValue()) === mgr.id && /creator's owner/i.test(await form.getByTestId("fu-owner-why").innerText()), "form: the owner defaults to the creator's assigned owner (Test Manager)");
  ok((await form.getByTestId("fu-due").inputValue()) === kl(2), `form: the due date defaults to ${kl(2)} and can be changed`);

  // 2) Edit the ask, choose the due date, save; it appears in Today's Work under that owner and day.
  const ask = ask0 + " Mention the year-end promo.";
  await form.getByTestId("fu-ask").fill(ask); await form.getByTestId("fu-due").fill(kl(0));
  await form.getByTestId("fu-save").click();
  await item.getByTestId("fu-assigned").waitFor();
  ok(/Follow-Up Saved/.test(await item.getByTestId("fu-assigned").innerText()) && /Test Manager/.test(await item.getByTestId("fu-assigned").innerText()), `saved: ${await item.getByTestId("fu-assigned").innerText()}`);
  const rows1 = await db`select id, owner_id::text as o, to_char(due_on,'YYYY-MM-DD') as d, ask, video_id, product_key, username, kind, status from follow_ups`;
  ok(rows1.length === 1 && rows1[0].o === mgr.id && rows1[0].d === kl(0) && rows1[0].ask === ask && rows1[0].video_id === vid && rows1[0].product_key === A && rows1[0].username === C1 && rows1[0].kind === "fresh_video", "database: one open follow-up with the edited ask, owner, due date, product and video");
  const id = rows1[0].id;

  await p.reload({ waitUntil: "networkidle" });
  const again = p.locator(`[data-testid=op-fresh-item][data-creator="${C1}"]`);
  ok(/Already Assigned/.test(await again.getByTestId("fu-assigned").innerText()) && (await again.getByTestId("fu-create").count()) === 0, "product screen: the opportunity now shows Already Assigned and no Create button");
  await again.getByTestId("fu-open").click(); await p.waitForURL(/affiliate\/actions/); await p.waitForSelector("[data-testid=fu-card]");
  const row = p.locator(`[data-testid=fu-row][data-id="${id}"]`);
  ok((await p.locator("[data-testid=fu-today] [data-testid=fu-row]").count()) === 1 && (await row.count()) === 1 && /ring-2/.test(await row.getAttribute("class")), "Today's Work: Already Assigned opens it, under Due Today, highlighted");
  ok((await row.getByTestId("fu-row-owner").innerText()).includes("Test Manager") && /Due today/.test(await row.getByTestId("fu-row-due").innerText()) && (await row.getByTestId("fu-row-ask").innerText()).includes("year-end promo"), "Today's Work: shows the owner Test Manager, Due today and the edited ask");
  await p.goto(BASE + `/affiliate/actions?fo=${mgr.id}`, { waitUntil: "networkidle" });
  ok((await p.locator(`[data-testid=fu-row][data-id="${id}"]`).count()) === 1, "Today's Work: filtering by owner Test Manager keeps it");
  await p.goto(BASE + `/affiliate/actions?fo=${own.id}`, { waitUntil: "networkidle" });
  ok((await p.locator(`[data-testid=fu-row][data-id="${id}"]`).count()) === 0, "Today's Work: filtering by another owner hides it");

  // The links lead back to the right records.
  await p.goto(BASE + "/affiliate/actions", { waitUntil: "networkidle" });
  const r2 = p.locator(`[data-testid=fu-row][data-id="${id}"]`);
  ok((await r2.getByTestId("fu-link-video").getAttribute("href")) === `https://www.tiktok.com/@${C1}/video/${vid}`, "link: the video opens that TikTok video");
  await r2.getByTestId("fu-link-product").click(); await p.waitForURL(new RegExp(`/affiliate/products/${A}`)); await p.waitForLoadState("networkidle");
  ok(/Bedsheet/i.test(await p.locator("h1").first().innerText()) && (await p.locator(`[data-testid=op-fresh-item][data-creator="${C1}"] [data-testid=fu-assigned]`).count()) === 1, `link: the product opens ${await p.locator("h1").first().innerText()} at the same dates (${await p.getByTestId("pd-dates").innerText()}), the opportunity still Already Assigned`);
  await p.goto(BASE + "/affiliate/actions", { waitUntil: "networkidle" });
  await p.locator(`[data-testid=fu-row][data-id="${id}"] [data-testid=fu-link-creator]`).click(); await p.waitForURL(new RegExp(`/creators/${C1.replace(".", "\\.")}`)); await p.waitForLoadState("networkidle");
  const seen = await p.waitForFunction((c) => (document.querySelector("main")?.innerText ?? "").includes(`@${c}`) && /Total sales/i.test(document.querySelector("main")?.innerText ?? ""), C1, { timeout: 60000 }).then(() => true, (e) => { console.log("  creator page:", p.url(), e.message.slice(0, 80)); return false; });
  ok(seen && p.url().endsWith(`/creators/${C1}`), `link: the creator opens @${C1}'s page`);

  // 3) Saving the same opportunity again (a tab opened before the save) keeps one open follow-up.
  const si = stale.locator(`[data-testid=op-fresh-item][data-creator="${C1}"]`);
  await si.getByTestId("fu-create").click(); await si.getByTestId("fu-save").click(); await si.getByTestId("fu-assigned").waitFor();
  const n1 = (await db`select count(*)::int as n from follow_ups where status = 'open' and username = ${C1} and product_key = ${A}`)[0].n;
  ok(/Already Assigned/.test(await si.getByTestId("fu-assigned").innerText()) && (await si.getByTestId("fu-assigned").getAttribute("data-id")) === String(id) && n1 === 1, `retry: the second save says Already Assigned and links to the same follow-up #${id}; open follow-ups: ${n1}`);
  // Many saves at the same moment still make one.
  await db`delete from follow_ups`; // make the opportunity free again, then save it from three tabs at once
  await Promise.all([0, 1, 2].map(async () => { const t = await ctx.newPage(); await t.goto(BASE + `/affiliate/products/${A}`, { waitUntil: "networkidle" }); return t; })).then(async (tabs) => {
    await Promise.all(tabs.map(async (t) => { const it = t.locator(`[data-testid=op-fresh-item][data-creator="${C1}"]`); await it.getByTestId("fu-create").click(); }));
    await Promise.all(tabs.map((t) => t.locator(`[data-testid=op-fresh-item][data-creator="${C1}"] [data-testid=fu-save]`).click()));
    await Promise.all(tabs.map((t) => t.locator(`[data-testid=op-fresh-item][data-creator="${C1}"] [data-testid=fu-assigned]`).waitFor()));
    const n = (await db`select count(*)::int as n from follow_ups where status = 'open'`)[0].n;
    ok(n === 1, `retry: three saves at the same moment leave ${n} open follow-up`);
    for (const t of tabs) await t.close();
  });

  // A different product (and a different ask) for the same creator gets its own follow-up; overdue goes first.
  for (const [pk, kind, due] of [[A, "reconnect", kl(-3)], [B, "reconnect", kl(0)], [B, "review", kl(5)]]) {
    await p.goto(BASE + `/affiliate/products/${pk}`, { waitUntil: "networkidle" }); await openAll(p);
    const it = p.locator(`[data-testid=op-${kind}-item][data-creator="${C2}"]`).first();
    await it.getByTestId("fu-create").click();
    if (kind === "reconnect") ok((await it.getByTestId("fu-video").innerText()) === "None for this ask" && /sold this product before/.test(await it.getByTestId("fu-ask").inputValue()), `${pk} reconnect: no video, the ask says what they sold before`);
    ok(/choose one|handler|you/i.test(await it.getByTestId("fu-owner-why").innerText()), `${pk} ${kind}: @${C2} has no creator owner, so the form says where the default comes from (${await it.getByTestId("fu-owner-why").innerText()})`);
    await it.getByTestId("fu-owner").selectOption(own.id); await it.getByTestId("fu-due").fill(due);
    await it.getByTestId("fu-save").click(); await it.getByTestId("fu-assigned").waitFor();
  }
  const mine = await db`select product_key, kind from follow_ups where status = 'open' and username = ${C2} order by product_key, kind`;
  ok(mine.length === 3 && new Set(mine.map((x) => x.product_key)).size === 2, `same creator @${C2}: ${mine.map((x) => `${x.product_key}/${x.kind}`).join(", ")} are separate open follow-ups`);
  await p.goto(BASE + "/affiliate/actions", { waitUntil: "networkidle" });
  const order = await p.locator("[data-testid=fu-card] [data-testid=fu-row]").count();
  const groups = await p.locator("[data-testid=fu-card] > div[data-testid], [data-testid=fu-card] > details[data-testid]").evaluateAll((els) => els.map((e) => e.getAttribute("data-testid")));
  ok(groups.join(",") === "fu-overdue,fu-today,fu-later", `Today's Work order: ${groups.join(" → ")} (${order} items)`);
  ok(/Overdue 3 days/.test(await p.locator("[data-testid=fu-overdue] [data-testid=fu-row-due]").first().innerText()), "overdue item shows how late it is");
  // Due today now: only the mp_nwp reconnect (the @nabila.corner one was saved again above with the default due date, 2 days ahead).
  const dueToday = await p.getByTestId("fu-today").locator("[data-testid=fu-row]").evaluateAll((els) => els.map((e) => `${e.getAttribute("data-creator")}/${e.getAttribute("data-product")}`));
  const later = await p.getByTestId("fu-later").locator("[data-testid=fu-row]").evaluateAll((els) => els.map((e) => e.getAttribute("data-due")));
  ok(dueToday.join() === `${C2}/${B}` && later.length === 2 && later.every((d, i, a) => d > kl(0) && (i === 0 || a[i - 1] <= d)), `Due Today: ${dueToday.join()}; Coming Up (soonest first): ${later.join(", ")}`);

  ok(errs.length === 0, `no page errors (${errs.slice(0, 2).join(" | ")})`);
  await b.close(); await db.end();
  console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
})().catch(async (e) => { console.error(e); await db.end(); process.exit(1); });
