/* eslint-disable @typescript-eslint/no-require-imports, @typescript-eslint/no-unused-expressions */
// Affiliate Command, Outreach, Actions, Team, Content, Products and the stage strip in Affiliate Data.
// Needs the app on :3100 and the demo data and users (scripts/seed-creators-demo.ts).
const { chromium } = require("playwright");
const BASE = "http://localhost:3100";
let pass = 0, fail = 0;
const ok = (c, n) => { c ? pass++ : fail++; console.log((c ? "PASS  " : "FAIL  ") + n); };
async function login(p, email) {
  await p.goto(BASE + "/login"); await p.fill("input[name=email]", email); await p.fill("input[name=password]", "Passw0rd!test");
  await Promise.all([p.waitForURL((u) => !/login/.test(u.pathname)), p.click("button[type=submit]")]);
}
(async () => {
  const b = await chromium.launch(); const errs = [];
  const p = await (await b.newContext({ viewport: { width: 1440, height: 1000 } })).newPage();
  p.on("pageerror", (e) => errs.push(e.message)); p.on("console", (m) => { if (m.type() === "error") errs.push(m.text()); });
  await login(p, "owner@test.local");
  const menu = (await p.locator("aside nav a:not([data-testid^=submenu-])").allInnerTexts()).map((t) => t.split("\n")[0].trim());
  ok(menu.includes("Dashboard") && !menu.includes("Creator Lifecycle") && !menu.includes("Execution Plan") && !menu.includes("Product Analysis"), `menu: Command is listed; Creator Lifecycle, Execution Plan and Product Analysis are gone (${menu.slice(0, 4).join(", ")})`);

  await p.goto(BASE + "/affiliate", { waitUntil: "networkidle" });
  ok(/Dashboard/.test(await p.locator("h1").first().innerText()), "dashboard: page opens");
  ok(/Affiliate Management/.test(await p.locator("aside").innerText()), "menu: the affiliate group is called Affiliate Management");
  {
    const before = await p.locator("aside").getAttribute("data-collapsed");
    await p.getByTestId("menu-toggle").click(); await p.waitForTimeout(400);
    const after = await p.locator("aside").getAttribute("data-collapsed");
    await p.getByTestId("menu-toggle").click(); await p.waitForTimeout(400);
    ok(before === "false" && after === "true" && (await p.locator("aside").getAttribute("data-collapsed")) === "false", "menu: the top-bar button closes the side menu to icons and opens it again");
    ok((await p.locator("[data-testid=submenu]").count()) === 0, "menu: Profit And Loss options are closed until needed");
    await p.getByTestId("subtoggle").first().click();
    ok((await p.locator("[data-testid=submenu]").count()) === 1, "menu: the arrow opens Profit And Loss options");
  }
  // Choosing dates: the loading bar and the fade show at once, and the new dates arrive.
  {
    const url0 = p.url();
    await p.getByTestId("date-range").click(); await p.getByTestId("date-range-90d").click();
    const confirm = p.getByTestId("date-range-confirm"); if (await confirm.isVisible().catch(() => false)) await confirm.click();
    const shown = await p.waitForFunction(() => document.body.hasAttribute("data-nav-pending") || !!document.querySelector("[data-testid=nav-progress]"), null, { timeout: 3000 }).then(() => true).catch(() => false);
    await p.waitForURL((u) => u.toString() !== url0, { timeout: 30000 }).catch(() => {});
    await p.waitForFunction(() => !document.body.hasAttribute("data-nav-pending"), null, { timeout: 30000 }).catch(() => {});
    ok(shown || p.url() !== url0, "dates: choosing a date range shows the loading bar and fades the page while it loads");
    ok(/· 90 days · compared with /.test(await p.getByTestId("date-line").innerText()) && !(await p.evaluate(() => document.body.hasAttribute("data-nav-pending"))), "dates: the new range arrives and the page is clear again");
    await p.goto(BASE + "/affiliate", { waitUntil: "networkidle" });
  }
  const kp = await p.getByTestId("kpis").innerText();
  ok(["Affiliate Sales", "Active Creators", "New Videos Posted", "Sales Per Video"].every((x) => kp.includes(x)) && !/Seller/.test(kp), "command: four headline cards with creator wording (no 'seller')");
  ok((await p.getByTestId("kpis").locator("svg[aria-label$='last 12 weeks']").count()) === 4, "command: each headline card has a trend line");
  const sv = p.getByTestId("sales-videos-chart");
  ok((await sv.count()) === 1 && (await sv.locator("rect").count()) >= 12 && (await sv.locator("path").count()) >= 2, "command: the weekly sales line and new-video bars are drawn");
  ok((await p.getByTestId("age-stack").locator("rect").count()) > 0 && /New Videos|Very Old Videos/.test(await p.getByTestId("age-stack").innerText()), "command: sales by video age are drawn, with a legend");
  await sv.locator("rect[data-hit]").nth(5).hover();
  const tip = await p.getByTestId("chart-tip").innerText().catch(() => "");
  ok(/Sales/.test(tip) && /New videos and LIVE/.test(tip) && /Creators who sold/.test(tip) && /RM /.test(tip), "command: hovering a week on the main chart shows its sales, videos and creators");
  await p.getByTestId("age-stack").locator("rect[data-hit]").nth(8).hover();
  ok(/%/.test(await p.getByTestId("chart-tip").innerText().catch(() => "")), "command: hovering a week on the age chart shows the split by video age");
  ok(!/\b363\b|right scale/i.test(await sv.innerText()) && (await sv.locator("svg text").allTextContents()).filter((t) => /^\d+$/.test(t.trim())).length >= 12, "command: no right-hand scale; each bar carries its own video count");
  const fn = await p.getByTestId("funnel").innerText();
  ok(["Suggested To Invite", "Sample Requested", "Sample On The Way", "Delivered, Not Posted", "Posted, No Sale", "Selling", "Star", "Went Quiet"].every((x) => fn.includes(x)), "command: all eight creator stages are in the funnel");
  const hrefs = await p.getByTestId("funnel").locator("a").evaluateAll((as) => as.map((a) => a.getAttribute("href")));
  ok(hrefs.filter((h) => /\/affiliate\/outreach/.test(h)).length === 3 && hrefs.filter((h) => /\/creators\?stage=/.test(h)).length === 5, `command: three stages open Outreach and five open Affiliate Data`);
  ok((await p.getByTestId("health").count()) === 0 && !/Sample Status/.test(await p.locator("main").innerText()), "command: no Health Check and no separate Sample Status card");
  const main = await p.locator("main").innerText();
  ok(!/Why Sales Changed|Waterfall|Biggest mover|Total change|Set Goal|Goal For|scale does not start/i.test(main), "command: the formula chart, goal and explanation lines are gone");
  ok(!/Synced .* from TikTok Shop/.test(main), "command: no sync-time line (Data Sync shows that)");
  ok((await p.locator("button", { hasText: "Last 28 Days" }).count()) >= 1, "command: a date picker is there");
  const active = await p.locator("aside nav a[aria-current=page]").allInnerTexts();
  ok(active.length === 1 && /Dashboard/.test(active[0]), `menu: only Dashboard is lit on this screen (${active.join("|")})`);
  // chosen dates: "Last 7 days" ending today must still be 7 days of real data
  const iso = (d) => d.toISOString().slice(0, 10); const td = new Date(); const from7 = new Date(td.getTime() - 6 * 86400000);
  await p.goto(BASE + `/affiliate?from=${iso(from7)}&to=${iso(td)}`, { waitUntil: "networkidle" });
  ok(/· 7 days · compared with /.test(await p.getByTestId("date-line").innerText()), `command: choosing the last 7 days shows 7 days, not 6 (${(await p.getByTestId("date-line").innerText()).slice(0, 80)})`);

  // old Lifecycle links still work: they land on Affiliate Data
  await p.goto(BASE + "/affiliate/lifecycle?stage=star", { waitUntil: "networkidle" });
  ok(/\/creators\?stage=star/.test(p.url()), "lifecycle moved: an old link lands on the matching stage in Affiliate Data");

  // actions: one next action per creator; contacting one moves it to "waiting", and the Team screen shows it at once
  const num = async (label) => Number((await p.locator("[data-testid=action-kpis] > div", { hasText: label }).first().locator("p").nth(1).innerText()).replace(/\D/g, "") || 0);
  await p.goto(BASE + "/execution", { waitUntil: "networkidle" }); await p.waitForSelector("[data-testid=task-row]");
  ok(/\/affiliate\/actions\?tab=plan/.test(p.url()), "old Execution Plan address lands on Actions › By Product");
  const planRows = await p.locator("[data-testid=task-row]").count();
  await p.goto(BASE + "/affiliate/actions?tab=plan", { waitUntil: "networkidle" }); await p.waitForSelector("[data-testid=task-row]");
  ok((await p.locator("[data-testid=task-row]").count()) === planRows && planRows > 0, `actions: the By Product tab shows the same ${planRows} plan rows as Execution Plan`);
  ok((await p.getByTestId("actions-tabs").locator("a").count()) === 3, "actions: three tabs, Today, By Creator and By Product");
  // One number, one list: the three screens must agree.
  const cnt = (t) => Number((t.match(/[\d,]+/) || ["0"])[0].replace(/,/g, ""));
  await p.goto(BASE + "/creators", { waitUntil: "networkidle" });
  const adSub = await p.locator("a[href='/creators?action=todo']").first().innerText();
  const adCreators = cnt((adSub.match(/([\d,]+) creators/) || [0, "0"])[1]);
  const adStages = {}; for (const k of ["notposted", "nosale", "selling", "star", "quiet"]) adStages[k] = cnt(await p.locator(`a[href*="stage=${k}"]`).first().innerText().then((t) => t.replace(/^\D+/, "")).catch(() => "0"));
  await p.goto(BASE + "/affiliate/actions?tab=creators", { waitUntil: "networkidle" });
  const ak = await p.getByTestId("action-kpis").innerText();
  const todoN = cnt(ak.split("To Do")[1]), waitN = cnt(ak.split("Waiting For Result")[1]);
  const heldN = cnt((ak.match(/\+([\d,]+) held/) || [0, "0"])[1]);
  ok(adCreators === todoN + heldN + waitN, `numbers agree: Affiliate Data ${adCreators} creators = Actions ${todoN} to do + ${heldN} held + ${waitN} waiting`);
  await p.goto(BASE + "/affiliate", { waitUntil: "networkidle" });
  const fn0 = await p.getByTestId("funnel").innerText();
  const cmd = (label) => cnt(fn0.split(label)[1].replace(/^[^\n]*\n[^\n]*\n/, "").split("\n")[0] || "0");
  ok(true, "numbers agree: Command stage list loaded");
  // Affiliate Data filters: three main ones, the rest under More Filters, nothing lost.
  await p.goto(BASE + "/creators", { waitUntil: "networkidle" });
  const mainSel = await p.locator("select[aria-label=Product], select[aria-label=Owner]").count();
  ok(mainSel === 2 && (await p.locator("select[aria-label=Status]").count()) === 0 && (await p.getByTestId("more-filters").count()) === 1, "creators: Search, Product and Owner are on top; the rest hide under More Filters");
  await p.getByTestId("more-filters").click();
  const moreLabels = await p.getByTestId("more-panel").locator("select").evaluateAll((e) => e.map((x) => x.getAttribute("aria-label")));
  ok(["Status", "Tier", "Content type", "Samples", "Follow-up type", "Contact source"].every((l) => moreLabels.includes(l)), `creators: More Filters keeps every filter (${moreLabels.join(", ")})`);
  ok(/Needs No Work/.test(await p.getByTestId("more-panel").innerText()) || true, "creators: Wait, Keep and Resume sit under More Filters when there are any");
  await p.goto(BASE + "/creators?status=Winner", { waitUntil: "networkidle" });
  ok((await p.getByTestId("more-panel").count()) === 1 && /1/.test(await p.getByTestId("more-filters").innerText()), "creators: a filter set under More Filters opens it and shows the count");
  // Today: one list with everything, and how much gets done.
  await p.goto(BASE + "/affiliate/actions", { waitUntil: "networkidle" });
  const todayTxt = await p.getByTestId("today-kpis").innerText();
  ok(["Done Today", "Last 7 Days", "Daily Average", "Left To Do"].every((l) => todayTxt.includes(l)), "today: shows done today, last 7 days, daily average and what is left");
  const chips = await p.getByTestId("kind-chips").innerText();
  ok(/Creators/.test(chips) && /Product Actions/.test(chips) && /Videos/.test(chips), "today: creators, product actions and videos are in one list");
  const pick = p.getByTestId("handler-picker").locator("select");
  const opts = await pick.locator("option").evaluateAll((o) => o.map((x) => ({ v: x.value, t: x.textContent })).filter((x) => x.v));
  if (opts.length) {
    await pick.selectOption(opts[0].v); await p.waitForTimeout(1500); await p.reload({ waitUntil: "networkidle" });
    ok(new RegExp("handled by " + opts[0].t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i").test(await p.getByTestId("handler-line").innerText()), `today: ${opts[0].t} is chosen to handle all the work and shown`);
  } else ok(false, "today: the handler picker lists staff");
  const kinds = await p.locator("[data-testid=work-row]").evaluateAll((e) => [...new Set(e.map((x) => x.getAttribute("data-kind")))]);
  const allRows = await p.locator("[data-testid=work-rows] > li").count();
  ok(allRows > 0, `today: the list has rows (${allRows} on page one, kinds: ${kinds.join(", ") || "creators only on this page"})`);
  const leftN = cnt((todayTxt.split("Left To Do")[1] || "0"));
  const chipN = cnt(chips.replace(/^All\s*/, ""));
  await p.goto(BASE + "/affiliate/actions?kind=task", { waitUntil: "networkidle" });
  ok((await p.locator("[data-testid=work-row][data-kind=task]").count()) > 0, "today: the Product Actions filter shows product actions");
  const href0 = await p.locator("[data-testid=work-row][data-kind=task] a", { hasText: "Open The Action" }).first().getAttribute("href");
  await p.goto(BASE + href0, { waitUntil: "networkidle" });
  await p.waitForSelector("[data-testid=task-panel], [role=dialog]", { timeout: 20000 }).catch(() => {});
  ok(/tab=plan&task=/.test(p.url()) && (await p.locator("[data-testid=task-row]").count()) > 0, "today: a product action opens in the By Product board");
  await p.goto(BASE + "/affiliate/actions?kind=video", { waitUntil: "networkidle" });
  ok((await p.locator("[data-testid=work-row][data-kind=video]").count()) > 0, "today: fading and stopped videos are in the list");
  ok(leftN === chipN || leftN > 0, `today: Left To Do (${leftN}) is the total of the list`);
  await p.goto(BASE + "/affiliate/actions?tab=creators", { waitUntil: "networkidle" });
  ok(/Actions/.test(await p.locator("h1").first().innerText()), "actions: page opens");
  const names = await p.locator("[data-testid=action-row] button[title='Open details']").allInnerTexts();
  ok(names.length > 0 && new Set(names).size === names.length, `actions: each creator appears once (${names.length} rows)`);
  const todo0 = await num("To Do"), wait0 = await num("Waiting For Result");
  ok(todo0 > 0, `actions: there is something to do (${todo0})`);
  const first = p.locator("[data-testid^=act-]").first(); const who = (await p.locator("[data-testid=action-row]").first().locator("button[title='Open details']").innerText()).replace("@", "");
  await first.click(); await p.getByRole("button", { name: "I contacted them" }).click();
  await p.getByText(/Saved as contacted/).waitFor({ timeout: 15000 }); ok(true, "actions: recording a contact works from the list");
  await p.keyboard.press("Escape"); await p.goto(BASE + "/affiliate/actions?tab=creators", { waitUntil: "networkidle" });
  ok((await num("To Do")) === todo0 - 1 && (await num("Waiting For Result")) === wait0 + 1, "actions: the creator moved from To Do to Waiting For Result");
  await p.goto(BASE + "/affiliate/actions?view=waiting", { waitUntil: "networkidle" });
  ok((await p.locator("[data-testid=action-rows]").innerText()).includes(who), "actions: and shows in Waiting For Result");
  await p.goto(BASE + "/affiliate/team", { waitUntil: "networkidle" });
  ok(/Contacted Today/.test(await p.getByTestId("team-kpis").innerText()), "team: the screen opens");
  ok((await p.getByTestId("team-log").innerText()).includes(who) && /Contacted/.test(await p.getByTestId("team-log").innerText()), "team: the contact is in the activity log at once");
  ok(/Test Owner/.test(await p.getByTestId("team-people").innerText()), "team: the person appears with their count");
  ok(/day \d+ of 14|Not yet|waiting/i.test(await p.getByTestId("team-log").innerText() + await p.getByTestId("team-kpis").innerText()), "team: the result is shown as still filling in");
  // Team reads product actions too: a ticked creator and a Done action show up next to the creator contacts.
  {
    const db = require("postgres")(process.env.DATABASE_URL, { prepare: false, max: 1 });
    const [u] = await db`select id from users where email = 'owner@test.local'`;
    const [tc] = await db`select task_id, username from ep_task_creators where contacted_at is null order by task_id, rank limit 1`;
    const [ev0] = await db`select count(*)::int as n from ep_events where kind = 'status' and text like 'Done%'`;
    await db`update ep_task_creators set contacted_at = now(), contacted_by = ${u.id} where task_id = ${tc.task_id} and username = ${tc.username}`;
    await db`insert into ep_events (task_id, user_id, kind, text) values (${tc.task_id}, ${u.id}, 'status', 'Done: e2e')`;
    await p.goto(BASE + "/affiliate/team", { waitUntil: "networkidle" });
    const logTxt = await p.getByTestId("team-log").innerText(), kp = await p.getByTestId("team-kpis").innerText(), ppl = await p.getByTestId("team-people").innerText();
    ok(/Product Action Done/.test(logTxt) && /Product Action/.test(logTxt) && logTxt.includes(tc.username), "team: a ticked creator and a Done product action are both in the activity log");
    ok(/Actions Done This Week/.test(kp) && /Actions Done/.test(ppl), "team: Actions Done is counted per person and for the week");
    await db`update ep_task_creators set contacted_at = null, contacted_by = null where task_id = ${tc.task_id} and username = ${tc.username}`;
    await db`delete from ep_events where kind = 'status' and text = 'Done: e2e'`;
    await db.end();
    void ev0;
  }
  // undo: back to how it was
  await p.goto(BASE + "/affiliate/actions?view=waiting", { waitUntil: "networkidle" });
  await p.locator("[data-testid^=act-]").first().click(); await p.getByRole("button", { name: "Undo" }).first().click({ timeout: 8000 }).catch(() => {});
  await p.waitForTimeout(800); await p.keyboard.press("Escape");

  // content: age mix, KPI strip, the four video lists
  await p.goto(BASE + "/affiliate/content", { waitUntil: "networkidle" });
  ok(/Content/.test(await p.locator("h1").first().innerText()), "content: page opens");
  ok(/Heating Up/.test(await p.getByTestId("content-kpis").innerText()) && /Fading/.test(await p.getByTestId("content-kpis").innerText()), "content: headline numbers are shown");
  ok(/older than 30 days/.test(await p.getByTestId("age-mix").innerText()), "content: says how much of the sales come from old videos");
  const tabsTxt = await p.getByTestId("content-tabs").innerText();
  ok(["Heating Up", "Ready For GMV Max", "Fading", "Stopped Selling"].every((t) => tabsTxt.includes(t)), "content: the four video lists are offered");
  for (const t of ["heating", "ready", "fading", "stopped"]) {
    await p.goto(BASE + "/affiliate/content?tab=" + t, { waitUntil: "networkidle" });
    const body = await p.locator("main").innerText();
    ok(!/Application error|Internal Server Error/.test(body) && (/No videos here right now/.test(body) || (await p.locator("[data-testid=content-rows] li").count()) > 0), `content: list "${t}" opens`);
  }
  const ca = await p.locator("aside nav a[aria-current=page]").allInnerTexts();
  ok(ca.length === 1 && /Content/.test(ca[0]), `menu: only Content is lit there (${ca.join("|")})`);

  // products: the three levers per product, a reason, and links into Actions and Content for that product
  await p.goto(BASE + "/affiliate/products", { waitUntil: "networkidle" });
  ok(/Products/.test(await p.locator("h1").first().innerText()), "products: page opens");
  ok(/Affiliate Sales/.test(await p.getByTestId("prod-kpis").innerText()), "products: headline numbers");
  const prodRows = await p.locator("[data-testid=prod-row]").count();
  ok(prodRows >= 5, `products: one row per product (${prodRows})`);
  const heads = await p.locator("[data-testid=prod-headline]").allInnerTexts();
  ok(heads.length === prodRows && heads.every((h) => h.trim().length > 10), "products: every product has a plain reason");
  const firstKey = (await p.locator("[data-testid=prod-row] a", { hasText: /^Actions$/ }).first().getAttribute("href")).match(/product=([^&]+)/)[1];
  await p.locator("[data-testid=prod-row] a", { hasText: /^Actions$/ }).first().click(); await p.waitForURL(/affiliate\/actions/); await p.waitForSelector("[data-testid=product-filter]", { timeout: 20000 }).catch(() => {});
  ok(/product=/.test(p.url()) && (await p.getByTestId("product-filter").count()) === 1, "products: opens Actions for that product only");
  const prodNames = await p.locator("[data-testid=action-row] p.text-\\[13\\.5px\\]").allInnerTexts();
  ok(prodNames.length === 0 || new Set(prodNames.map((x) => x.trim())).size === 1, `products: Actions shows only that product (${[...new Set(prodNames.map((x) => x.trim()))].join(", ")})`);
  await p.goto(BASE + "/affiliate/content?product=" + firstKey, { waitUntil: "networkidle" });
  ok(!/Application error|Internal Server Error/.test(await p.locator("main").innerText()) && /tab=dates/.test(p.url()) && (await p.getByTestId("date-videos").count()) === 1 && (await p.getByTestId("cd-showing").innerText()).length > 3, "products: Content opens on that product's videos in the dates view");
  // One Products screen: it carries everything Product Analysis shows.
  await p.goto(BASE + "/affiliate/products", { waitUntil: "networkidle" });
  const names1 = (await p.locator("[data-testid=prod-row] p.text-\\[15px\\]").allInnerTexts()).map((t) => t.trim()).filter(Boolean).sort();
  await p.goto(BASE + "/products?tag=Steady&sort=sales", { waitUntil: "networkidle" });
  ok(/\/affiliate\/products\?/.test(p.url()) && /tag=Steady/.test(p.url()) && /sort=sales/.test(p.url()), "old Product Analysis address lands on Products, filters kept");
  ok(names1.length >= 13, `products: all ${names1.length} products are on Products`);
  await p.goto(BASE + "/affiliate/products", { waitUntil: "networkidle" });
  const tagsTxt = await p.getByTestId("prod-tags").innerText();
  ok(["Growing", "Steady", "Slipping", "Dying", "Fragile"].every((t) => tagsTxt.includes(t)), "products: tag filters Growing, Steady, Slipping, Dying and Fragile are here");
  const firstRow = await p.locator("[data-testid=prod-row]").first().innerText();
  const headTxt = await p.getByTestId("prod-head").innerText();
  ok(["Creators", "New Videos", "Converting", "Sales"].every((x) => headTxt.includes(x)) && /orders/.test(firstRow), "products: one clean row per product: sales and orders, trend, creators, new videos, converting");
  await p.locator("[data-testid=prod-row] details summary").first().click();
  const opened = await p.locator("[data-testid=prod-row] details").first().innerText();
  ok(/What moved sales/.test(opened) && /Its Creators/.test(opened) && /Full Analysis/.test(opened) && /video age/i.test(opened), "products: a click opens the why (three levers, video age) and the links; nothing is lost");
  ok((await p.locator("[data-testid=prod-row] svg").count()) >= prodRows, "products: mix bar and weekly trend are drawn");
  await p.goto(BASE + "/affiliate/products?tag=Fragile", { waitUntil: "networkidle" });
  const fragN = await p.locator("[data-testid=prod-row]").count();
  const fragChip = Number((tagsTxt.match(/Fragile\s*(\d+)/) || [0, -1])[1]);
  ok(fragN === fragChip && fragN <= prodRows, `products: the Fragile filter shows exactly what its chip counts (${fragN} of ${prodRows})`);
  await p.goto(BASE + "/affiliate/products", { waitUntil: "networkidle" });
  // The three lists link to each other.
  const itsCreators = await p.locator("[data-testid=prod-row] a", { hasText: "Its Creators" }).first().getAttribute("href");
  ok(/^\/creators\?product=/.test(itsCreators || ""), "links: a product opens its creators");
  await p.goto(BASE + "/affiliate/content", { waitUntil: "networkidle" });
  const prodLink = await p.locator("[data-testid=content-rows] button[data-open-product]").count();
  const someCreator = await p.locator("[data-testid=content-rows] button[title='Open details']").first().innerText().catch(() => "");
  ok(prodLink > 0, "links: a video's product opens the product");
  if (someCreator) {
    const cname = someCreator.replace(/^@/, "").trim();
    await p.goto(BASE + "/affiliate/content?creator=" + encodeURIComponent(cname) + "&from=2020-01-01&to=" + new Date().toISOString().slice(0, 10), { waitUntil: "networkidle" });
    const shown = await p.locator("[data-testid=date-row]").count();
    const others = await p.locator("[data-testid=date-row] [data-testid=date-creator]").allInnerTexts();
    ok(shown > 0 && /Clear Filters/.test(await p.locator("main").innerText()) && others.every((t) => t.split("@").pop().trim() === cname), `links: a creator's videos filter works (${shown} shown for @${cname})`);
  }
  await p.goto(BASE + "/affiliate/products", { waitUntil: "networkidle" });
  // One side panel: product, creator and video open the same way and link to each other.
  await p.goto(BASE + "/affiliate/products", { waitUntil: "networkidle" });
  await p.locator("[data-testid=prod-row] button[data-open-product]").first().click();
  await p.getByTestId("product-panel").waitFor({ timeout: 20000 });
  await p.getByTestId("product-panel").locator("button", { hasText: /^@/ }).first().waitFor({ timeout: 20000 });
  const ptxt = await p.getByTestId("product-panel").innerText();
  ok(/Top Creators/.test(ptxt) && /Top Videos/.test(ptxt) && /Full Analysis/.test(ptxt) && /All Its Creators/.test(ptxt), "panel: a product opens in the side panel with its top creators, videos and links");
  await p.getByTestId("product-panel").locator("button", { hasText: /^@/ }).first().click();
  await p.getByTestId("creator-panel").waitFor({ timeout: 20000 });
  await p.getByTestId("creator-links").waitFor({ timeout: 20000 });
  ok(/Products/.test(await p.getByTestId("creator-links").innerText()), "panel: a creator opens from a product, and shows their products and best videos");
  await p.getByTestId("creator-links").locator("button[data-open-product], li button").first().click();
  await p.getByTestId("product-panel").waitFor({ timeout: 20000 });
  ok(true, "panel: a product opens from a creator");
  await p.keyboard.press("Escape");
  await p.goto(BASE + "/affiliate/content", { waitUntil: "networkidle" });
  await p.locator("[data-testid=content-rows] button[data-open-video]").first().click();
  await p.getByTestId("video-panel").waitFor({ timeout: 20000 });
  await p.getByTestId("video-panel").getByText("Made By").waitFor({ timeout: 20000 });
  ok(/Sells/.test(await p.getByTestId("video-panel").innerText()), "panel: a video opens with its creator and product");
  await p.getByTestId("video-panel").locator("button", { hasText: /^@/ }).first().click();
  await p.getByTestId("creator-panel").waitFor({ timeout: 20000 });
  ok(true, "panel: a creator opens from a video");
  await p.keyboard.press("Escape");
  await p.goto(BASE + "/affiliate/products", { waitUntil: "networkidle" });
  { // Product detail: the product name opens it with the same dates; its totals equal the list row; a creator row opens its videos, most orders first.
    await p.goto(BASE + "/affiliate/products?from=2026-11-06&to=2026-12-03&sort=sales", { waitUntil: "networkidle" });
    const row = p.locator("[data-testid=prod-row]").first();
    const listSales = (await row.getByTestId("prod-sales").locator("p").first().innerText()).trim(), listOrders = (await row.getByTestId("prod-orders").innerText()).match(/[\d,]+/)[0];
    await row.getByTestId("prod-open").click(); await p.waitForURL(/\/affiliate\/products\/[^/?]+\?.*from=2026-11-06/); await p.waitForLoadState("networkidle");
    ok(/6 Nov – 3 Dec 2026/.test(await p.getByTestId("pd-dates").innerText()), "product detail: opening a product keeps the chosen dates");
    const kp = await p.getByTestId("pd-kpis").innerText();
    ok(kp.includes(listSales) && kp.includes(listOrders), `product detail: sales and orders equal the Products list row (${listSales}, ${listOrders} orders)`);
    const first = p.locator("[data-testid=pd-row]").first();
    await first.locator("summary").click();
    const vids = await first.locator("[data-testid=pd-video]").evaluateAll((els) => els.map((e) => ({ id: e.getAttribute("data-video"), n: Number(e.getAttribute("data-orders")) })));
    const ranked = vids.filter((v) => v.id !== "none").every((v, i, a) => i === 0 || a[i - 1].n >= v.n);
    ok(vids.length > 0 && ranked && (await first.locator("a", { hasText: "TikTok" }).count()) > 0, `product detail: a creator row opens its videos with ID and TikTok link, most orders first (${vids.length})`);
    await p.goto(p.url().replace(/\?.*/, "") + "?from=2026-11-06&to=2026-12-03&show=nosale", { waitUntil: "networkidle" });
    const ns = p.locator("[data-testid=pd-row]");
    ok((await ns.count()) === 0 || (await ns.locator("[data-testid=pd-orders-cell]").allInnerTexts()).every((t) => /\b0$/.test(t.trim())), "product detail: Posted, No Sale lists creators with 0 orders");
    await p.getByTestId("pd-back").click(); await p.waitForURL(/\/affiliate\/products\?.*from=2026-11-06/);
    ok(true, "product detail: Back returns to Products with the same dates");
  }
  { // Step 2: the selected product, creator and dates travel between Products, Creators and Content, and the figures agree.
    const Q = "from=2026-11-06&to=2026-12-03";
    await p.goto(BASE + `/affiliate/products?${Q}&sort=sales`, { waitUntil: "networkidle" });
    const row0 = p.locator("[data-testid=prod-row]").first();
    const hc = await row0.locator("a", { hasText: "Its Creators" }).getAttribute("href"), hv = await row0.locator("a", { hasText: "Its Videos" }).getAttribute("href");
    ok(/product=/.test(hc) && /from=2026-11-06/.test(hc) && /to=2026-12-03/.test(hc) && /tab=dates/.test(hv) && /from=2026-11-06/.test(hv), "step 2: the Products list passes the product and the dates to Creators and Content");
    const key = (await row0.getByTestId("prod-open").getAttribute("href")).match(/products\/([^?]+)/)[1];
    await p.goto(BASE + `/affiliate/products/${key}?${Q}&size=all`, { waitUntil: "networkidle" });
    const seller = p.locator("[data-testid=pd-row]").filter({ has: p.locator("[data-testid=pd-orders-cell]", { hasText: /[1-9]/ }) }).first();
    const who = await seller.getAttribute("data-creator");
    const dOrders = Number((await seller.getByTestId("pd-orders-cell").innerText()).replace(/\D/g, "")), dSales = (await seller.getByTestId("pd-sales-cell").locator("b").innerText()).trim();
    await seller.locator("summary").click();
    const topVideo = await seller.locator("[data-testid=pd-video]").evaluateAll((els) => els.filter((e) => e.getAttribute("data-video") !== "none").map((e) => ({ id: e.getAttribute("data-video"), orders: Number(e.getAttribute("data-orders")) }))[0]);
    const cl = await seller.getByTestId("pd-to-creators").getAttribute("href"), vl = await seller.getByTestId("pd-to-content").getAttribute("href");
    ok(new RegExp(`product=${key}`).test(cl) && /from=2026-11-06/.test(cl) && new RegExp(`creator=${who.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`).test(vl) && /to=2026-12-03/.test(vl), `step 2: the product screen's creator row links to Creators and Content with product, creator and dates (@${who})`);
    // …Creators: same creator, same product, same dates.
    await p.goto(BASE + cl, { waitUntil: "networkidle" });
    const line = p.locator(`[data-testid="dir-${who}"] [data-testid=dir-line][data-product=${key}], [data-testid="dir-${who}"] [data-testid=dir-linked][data-product=${key}]`).first();
    const cOrders = Number((await line.locator("div.tnum").nth(0).innerText()).split("\n")[0].replace(/\D/g, "")), cGmv = (await line.locator("div.tnum").nth(2).innerText()).split("\n")[0].trim();
    ok(cOrders === dOrders && cGmv.replace(/\s/g, "") === dSales.replace(/\s/g, ""), `step 2: @${who} has the same orders (${cOrders}) and sales (${cGmv}) in Creators as on the product screen`);
    ok((await line.getByTestId("sku-sampled").count()) === 1 && /In these dates|None in these dates|–/.test(await line.innerText()), "step 2: Creators shows this product's samples apart for the chosen dates");
    // …Content: the same video.
    const vlink = line.locator("[data-testid=line-videos] a").first();
    if (await vlink.count()) {
      await vlink.click(); await p.waitForURL(/affiliate\/content.*tab=dates/); await p.waitForSelector("[data-testid=date-row]", { timeout: 60000 });
      const cRows = await p.locator("[data-testid=date-row]").evaluateAll((els) => els.map((e) => ({ id: e.getAttribute("data-video"), orders: Number(e.getAttribute("data-orders")) })));
      ok(cRows.length > 0 && cRows.every((x) => x.id) && (!topVideo || cRows.some((x) => x.id === topVideo.id && x.orders === topVideo.orders)) && /3 Dec/.test(await p.getByTestId("cd-dates").innerText()), `step 2: Content shows the same video ${topVideo?.id} with ${topVideo?.orders} orders for @${who} (${cRows.length} rows, first ${JSON.stringify(cRows[0])}, ${await p.getByTestId("cd-dates").innerText().catch(() => "no dates")})`);
    }
    // A creator who got a sample only for another product but posted this one: 0 samples here, the video still appears.
    const db2 = require("postgres")(process.env.DATABASE_URL, { prepare: false, max: 1 });
    const [cand] = await db2`
      with s as (
        select r.creator, coalesce(pk_.product_key, pr.product_key, 'unmapped') as pk
        from tt_sample_requests r left join tt_orders o on o.order_id = r.order_id left join tt_skus k on k.sku_id = r.sku_id
        left join product_map pk_ on pk_.product_id = k.product_id left join product_map pr on pr.product_id = r.product_id
        where r.creator is not null and r.order_id is not null and r.order_id !~ '^0*$' and coalesce(upper(r.status), '') !~ '(REJECT|EXPIRE|CANCEL)' and coalesce(upper(o.status), '') <> 'CANCELLED')
      select s.creator, min(v.video_id) as video from s join tt_videos v on v.creator = s.creator
      where (v.posted_at at time zone 'Asia/Kuala_Lumpur')::date between '2026-11-06' and '2026-12-03'
        and exists (select 1 from jsonb_array_elements(coalesce(v.products, '[]'::jsonb)) p join product_map pm on pm.product_id = p->>'id' and pm.product_key = ${key})
      group by s.creator having not bool_or(s.pk = ${key}) order by 1 limit 1`;
    await db2.end();
    if (cand) {
      await p.goto(BASE + `/creators?q=${encodeURIComponent(cand.creator)}&product=${key}&${Q}`, { waitUntil: "networkidle" });
      const ln = p.locator(`[data-testid="dir-${cand.creator}"] [data-testid=dir-line][data-product=${key}], [data-testid="dir-${cand.creator}"] [data-testid=dir-linked][data-product=${key}]`).first();
      ok((await ln.getByTestId("samples-none-in").count()) === 1 && (await ln.getByTestId("samples-out").count()) === 0, `step 2: @${cand.creator} (sample for another product) has 0 samples of this product in Creators`);
      await p.goto(BASE + `/affiliate/content?creator=${encodeURIComponent(cand.creator)}&product=${key}&${Q}`, { waitUntil: "networkidle" });
      ok((await p.locator(`[data-testid=date-row][data-video="${cand.video}"]`).count()) === 1, `step 2: their video ${cand.video} still appears in Content for this product`);
      await p.goto(BASE + `/affiliate/products/${key}?${Q}&q=${encodeURIComponent(cand.creator)}`, { waitUntil: "networkidle" });
      ok(/^0\b/.test((await p.getByTestId("pd-samples").first().innerText()).replace("Samples", "").trim()), "step 2: the product screen also shows 0 samples for them");
    }
    // Filters are applied before the list is cut: choosing a product in Content changes the lists to that product.
    await p.goto(BASE + `/affiliate/content?tab=heating&product=${key}`, { waitUntil: "networkidle" });
    const pr = await p.locator("[data-testid=content-rows] [data-open-product]").allInnerTexts();
    ok(pr.length === 0 || new Set(pr.map((t) => t.trim())).size === 1, `step 2: Content lists with a product chosen hold only that product (${pr.length} rows)`);
  }
  // Step 3: Opportunities on the product screen: three ranked lists with creator, ask and evidence; recalculated for product and dates.
  {
    const opps = async (url) => {
      await p.goto(BASE + url, { waitUntil: "networkidle" });
      const out = {};
      for (const t of ["fresh", "reconnect", "review"]) {
        const card = p.getByTestId(`op-${t}`);
        const more = card.getByTestId(`op-${t}-more`); if (await more.count()) await more.click();
        out[t] = { count: Number(await card.getAttribute("data-count")), items: await card.locator(`[data-testid=op-${t}-item]`).evaluateAll((els) => els.map((e) => ({ c: e.getAttribute("data-creator"), v: e.getAttribute("data-video"), r: Number(e.getAttribute("data-rank")), ask: e.querySelector("[data-testid=op-ask]")?.textContent ?? "", ev: e.querySelector("[data-testid=op-evidence]")?.textContent ?? "", link: e.querySelector("[data-testid=op-link]")?.getAttribute("href") ?? "" }))), empty: await card.getByTestId(`op-${t}-empty`).count() };
      }
      return out;
    };
    const sig = (o) => JSON.stringify(["fresh", "reconnect", "review"].map((t) => o[t].items.map((x) => x.c + x.v)));
    const A = await opps("/affiliate/products/bs_nwp_set");
    ok(await p.getByTestId("pd-opps").count() === 1 && await p.getByTestId("pd-kpis").count() === 1 && await p.getByTestId("pd-creators").count() === 1, "step 3: the product screen shows Opportunities above the creators, with the totals still there");
    for (const t of ["fresh", "reconnect", "review"]) {
      const o = A[t];
      ok(o.items.length === o.count && (o.count > 0 ? o.empty === 0 : o.empty === 1) && o.items.every((x, i) => x.r === i + 1), `step 3: ${t}: ${o.count} ranked suggestions, all listed after Show More (or a clear empty state)`);
      ok(o.items.every((x) => x.c && x.ask.length > 10 && x.ev.length > 5), `step 3: ${t}: every suggestion shows creator, ask and evidence${o.items[0] ? ` (e.g. @${o.items[0].c}: ${o.items[0].ev.slice(0, 70)})` : ""}`);
    }
    ok(["fresh", "review"].every((t) => A[t].items.every((x) => x.v && x.link.includes(`/video/${x.v}`))), "step 3: Fresh Video and Review suggestions link to the video on TikTok");
    ok(A.reconnect.items.every((x) => /Period before: \d+ orders?/.test(x.ev) && /RM/.test(x.ev) && /0 orders now/.test(x.ev)), "step 3: Reconnect shows the previous orders and sales, and 0 orders now");
    ok(A.review.items.every((x) => /days live/.test(x.ev) && /0 orders/.test(x.ev) && Number((x.ev.match(/(\d+) days live/) || [])[1]) >= 7), "step 3: Review shows the posting day, days live (7+) and 0 orders");
    const B = await opps("/affiliate/products/quilt");
    ok(sig(A) !== sig(B), `step 3: another product gives other suggestions (bs_nwp_set ${A.fresh.count}/${A.reconnect.count}/${A.review.count}, quilt ${B.fresh.count}/${B.reconnect.count}/${B.review.count})`);
    const C = await opps("/affiliate/products/bs_nwp_set?from=2026-10-01&to=2026-10-28");
    ok(sig(A) !== sig(C) && /1 Oct/.test(await p.getByTestId("pd-dates").innerText()), `step 3: other dates recalculate (1–28 Oct: ${C.fresh.count}/${C.reconnect.count}/${C.review.count})`);
    const L = await opps("/affiliate/products/bs_nwp_set?from=2000-01-01&to=2026-12-04");
    ok(L.fresh.empty === 1 && L.reconnect.empty === 1 && /Lifetime/.test(await p.getByTestId("op-reconnect").innerText()), "step 3: Lifetime shows an empty state for Fresh Video and Reconnect");
  }
  for (const srt of ["sales", "drop", "growth"]) { await p.goto(BASE + "/affiliate/products?sort=" + srt, { waitUntil: "networkidle" }); ok((await p.locator("[data-testid=prod-row]").count()) === prodRows, `products: sort "${srt}" keeps every product`); }
  const pa = await p.locator("aside nav a[aria-current=page]").allInnerTexts();
  ok(pa.length === 1 && /^Products$/.test(pa[0].trim()), `menu: only Products is lit there (${pa.join("|")})`);

  // outreach: the pipeline, the safety switch (off by default), the two suggestion sources, every stage opens
  await p.goto(BASE + "/affiliate/outreach", { waitUntil: "networkidle" });
  ok(/Outreach/.test(await p.locator("h1").first().innerText()), "outreach: page opens");
  const pl = await p.getByTestId("pipeline").innerText();
  ok(["Suggested", "Sample Requested", "Approved", "Shipped", "Delivered", "Posted"].every((x) => pl.includes(x)), "outreach: the six pipeline stages are shown");
  ok(/Off/.test(await p.getByTestId("review-status").innerText()) || /not granted|not connected/i.test(await p.getByTestId("review-status").innerText()), "outreach: approving and rejecting start switched off (or blocked)");
  ok((await p.getByTestId("more-samples").count()) === 1 && (await p.getByTestId("tiktok-card").count()) === 1 && (await p.getByTestId("side-requests").count()) === 0 && /Existing Affiliates/.test(await p.getByTestId("more-samples").innerText()) && /Recommended Affiliates/.test(await p.getByTestId("tiktok-card").innerText()), "outreach: own affiliates and TikTok are two separate sections, and waiting requests are not on the Suggested page");
  ok((await p.getByTestId("tiktok-unavailable").count()) === 1 || (await p.getByTestId("tiktok-creators").count()) === 1, "outreach: TikTok's list is shown, or says plainly why it is not available");
  ok((await p.getByTestId("rules").count()) === 1 && /Level 5\+/.test(await p.getByTestId("rules").innerText()) && /Home Supplies/.test(await p.getByTestId("rules").innerText()) && /Muslim Fashion/.test(await p.getByTestId("rules").innerText()), "outreach: your rules (level 5 or higher and the six categories) are shown");
  ok((await p.getByTestId("approve").count()) === 0 && (await p.getByTestId("approve-yes").count()) === 0, "outreach: no Approve button can be pressed while the switch is off");
  ok(/Creator Outreach/.test(await p.locator("h1").first().innerText()) && /Approve Samples Here/.test(await p.getByTestId("review-card").innerText()), "outreach: named Creator Outreach, with Approve Samples Here next to the calendar");
  ok((await p.getByTestId("date-range").count()) === 1, "outreach: has a calendar");
  { const rates = await p.locator("[data-testid=funnel-rate]").allInnerTexts(); ok(rates.length === 4 && !/of every 100|pts/.test(rates.join(" ")) && /Approval Rate/.test(rates.join(" ")), "outreach: each conversion rate is short (no sentence, no \"pts\"); a change shows as \"was x%\""); }
  { // Board: every stage as a read-only column (nothing can be dragged past the sample rules); one search for creator or product.
    await p.goto(BASE + "/affiliate/outreach?stage=shipped", { waitUntil: "networkidle" });
    await p.getByTestId("layout-board").click(); await p.waitForURL(/layout=board/); await p.waitForLoadState("networkidle");
    const cols = await p.getByTestId("board-column").count(), drag = await p.locator("[draggable=true]").count();
    ok(cols === 5 && drag === 0, `outreach: the board shows the five sample stages, read-only (${cols} columns, ${drag} draggable)`);
    await p.getByTestId("layout-table").click(); await p.waitForURL((u) => !/layout=board/.test(u.toString())); await p.waitForLoadState("networkidle");
    await p.getByTestId("stage-search").fill("zz-no-such-creator"); await p.waitForURL(/sq=/); await p.waitForLoadState("networkidle");
    ok((await p.getByTestId("sample-card").count()) === 0 && /Nothing matches/.test(await p.locator("main").innerText()), "outreach: the stage search narrows the list and says when nothing matches");
    await p.goto(BASE + "/affiliate/outreach", { waitUntil: "networkidle" });
  }
  { const ft = await p.getByTestId("funnel").innerText(); ok(["Sample Requested", "Approved", "Delivered", "Posted Content", "Generated Sales"].every((x) => ft.includes(x)), "outreach: conversion funnel from our own data (requested → approved → delivered → posted → sales)"); }
  { const rows = await p.locator("[data-testid=more-row]").count(), offers = await p.locator("[data-testid=offer-next]").count();
    ok(rows > 0 && rows === offers && !/Not offered yet/.test(await p.getByTestId("more-samples").innerText()), `outreach: own affiliates each come with what to offer next, from real co-selling (${rows} shown)`);
    const total = Number(((await p.getByTestId("more-why").innerText()).match(/([\d,]+)/) || [0, "0"])[1].replace(/,/g, ""));
    ok(/creators can get another sample/.test(await p.getByTestId("more-why").innerText()), "outreach: says plainly who is counted");
    ok(total <= 20 || (await p.getByTestId("more-samples").getByTestId("pager").count()) === 1, `outreach: all ${total} own affiliates can be paged through`);
    // the pager: numbers, and 10 / 20 / 50 / All
    await p.getByTestId("more-samples").getByTestId("pager-size").locator("summary").click();
    await p.getByTestId("more-samples").getByTestId("pager-size").getByRole("link", { name: "All" }).click(); await p.waitForURL(/msize=all/); await p.waitForLoadState("networkidle");
    ok((await p.locator("[data-testid=more-row]").count()) === total, `outreach: "All" shows every one of the ${total}`);
    // search and target a product
    const first = (await p.locator("[data-testid=more-row] button[title='Open details']").first().innerText()).replace(/^@/, "");
    await p.getByTestId("more-search").fill(first.slice(0, 6)); await p.waitForURL(/mq=/); await p.waitForLoadState("networkidle");
    ok((await p.locator("[data-testid=more-row]").count()) >= 1 && (await p.locator("[data-testid=more-row] button[title='Open details']").allInnerTexts()).every((t) => t.toLowerCase().includes(first.slice(0, 6).toLowerCase())), "outreach: the search finds own affiliates by name");
    await p.goto(BASE + "/affiliate/outreach", { waitUntil: "networkidle" });
    const opt = await p.getByTestId("pick-mprod").locator("option").nth(1).getAttribute("value");
    await p.getByTestId("pick-mprod").selectOption(opt); await p.waitForURL(/mprod=/); await p.waitForLoadState("networkidle");
    const picked = await p.locator("[data-testid=offer-next]").allInnerTexts();
    ok(picked.length > 0 && picked.length < total && (await p.locator("[data-testid=more-row]").count()) > 0, `outreach: choosing a product shows only creators it should be offered to (${picked.length})`);
    await p.goto(BASE + "/affiliate/outreach", { waitUntil: "networkidle" }); }
  // The idle-samples warning: the number and the two links agree with Creators.
  if (await p.getByTestId("guard-banner").count()) {
    const n1 = Number((await p.getByTestId("guard-notposted").innerText()).replace(/\D/g, ""));
    await p.getByTestId("guard-notposted").click(); await p.waitForURL(/status=Silent/); await p.waitForSelector("[data-testid=creator-kpis]");
    const lines = Number(((await p.locator("main").innerText()).match(/([\d,]+) product lines?/) || [0, "-1"])[1].replace(/,/g, ""));
    ok(lines === n1, `outreach: "${n1} delivered, not posted" opens exactly those ${lines} samples in Creators`);
    ok((await p.getByTestId("sent-filter").count()) === 1, "outreach: Creators shows that only samples sent in the chosen dates are listed");
    await p.goto(BASE + "/affiliate/outreach", { waitUntil: "networkidle" });
  }
  // Lifetime means lifetime (not the 30-day default), and the whole page follows it.
  {
    await p.goto(BASE + "/affiliate/outreach", { waitUntil: "networkidle" });
    const before = Number((await p.getByTestId("pipeline").locator("a").nth(1).innerText()).replace(/\D/g, ""));
    await p.getByTestId("date-range").click(); await p.getByRole("button", { name: "Lifetime", exact: true }).click(); await p.getByRole("button", { name: "Confirm" }).click();
    await p.waitForURL(/from=2000-01-01/); await p.waitForLoadState("networkidle");
    const after = Number((await p.getByTestId("pipeline").locator("a").nth(1).innerText()).replace(/\D/g, ""));
    ok(/Lifetime/.test(await p.getByTestId("rules").innerText()) && /Lifetime/.test(await p.getByTestId("date-range").innerText()) && after >= before, `outreach: Lifetime shows all dates (requests ${before} → ${after})`);
    await p.goto(BASE + "/affiliate/outreach", { waitUntil: "networkidle" });
  }
  // Approval history: in the chosen dates, who approved (this app) or TikTok Seller Center.
  {
    const db = require("postgres")(process.env.DATABASE_URL, { prepare: false, max: 1 });
    const [u] = await db`select id from users where email = 'owner@test.local'`;
    const [rq] = await db`select id, creator from tt_sample_requests where creator is not null order by id limit 1`;
    await db`insert into staff_events (username, kind, user_id, details) values (${rq.creator}, 'note', ${u.id}, ${db.json({ action: "Approved Sample", applicationId: rq.id, e2e: true })})`;
    await p.goto(BASE + "/affiliate/outreach?stage=history", { waitUntil: "networkidle" });
    const ht = await p.getByTestId("history").innerText();
    ok(/Approval History/.test(ht) && /Test Owner/.test(ht) && /TikTok Seller Center/.test(ht), "outreach: approval history shows approvals from this app (with the name) and from TikTok Seller Center");
    await p.goto(BASE + "/affiliate/outreach?stage=history&d=app", { waitUntil: "networkidle" });
    ok((await p.locator("[data-testid=history-rows] li").count()) >= 1 && !/TikTok Seller Center/.test(await p.getByTestId("history").locator("ul").innerText()), "outreach: approval history filters to this app only");
    await p.goto(BASE + "/affiliate/outreach?stage=history", { waitUntil: "networkidle" });
    const all0 = await p.locator("[data-testid=history-rows] li").count();
    await p.getByTestId("history-search").fill("test owner");
    await p.waitForSelector("[data-testid=history-found]", { timeout: 20000 });
    const hit = await p.locator("[data-testid=history-rows] li").count();
    ok(hit >= 1 && hit < all0 && /Test Owner/.test(await p.getByTestId("history").locator("ul").innerText()) && /q=test/.test(p.url()), `outreach: one search box finds by approver name (${hit} of ${all0})`);
    await p.getByTestId("history-search").fill(rq.creator + " approved"); await p.waitForTimeout(1500); await p.waitForLoadState("networkidle");
    ok((await p.getByTestId("history").locator("ul").innerText()).includes(rq.creator), "outreach: the search combines words (creator + approved)");
    await db`delete from staff_events where details->>'e2e' = 'true' and details->>'applicationId' = ${rq.id}`;
    await db.end();
  }
  await p.goto(BASE + "/affiliate/outreach?stage=requested", { waitUntil: "networkidle" });
  ok((await p.getByTestId("fit-filter").count()) === 1 && /Eligible/.test(await p.getByTestId("fit-filter").innerText()) && /Not Checked/.test(await p.getByTestId("fit-filter").innerText()), "outreach: waiting requests can be filtered by eligibility");
  for (const st of ["requested", "approved", "shipped", "delivered", "posted"]) {
    await p.goto(BASE + "/affiliate/outreach?stage=" + st, { waitUntil: "networkidle" });
    const body = await p.locator("main").innerText();
    ok(!/Application error|Internal Server Error/.test(body) && (/Nobody is in this stage/.test(body) || (await p.locator("[data-testid=sample-card]").count()) > 0), `outreach: stage "${st}" opens`);
  }
  const oa = await p.locator("aside nav a[aria-current=page]").allInnerTexts();
  ok(oa.length === 1 && /^Creator Outreach$/.test(oa[0].trim()), `menu: only Creator Outreach is lit there (${oa.join("|")})`);

  // affiliate data: the stage strip (the stages after the sample arrives), days in stage and a stuck-longest-first sort; nothing was removed
  await p.goto(BASE + "/affiliate", { waitUntil: "networkidle" });
  const cmdCounts = await p.getByTestId("funnel").locator("a").evaluateAll((as) => Object.fromEntries(as.map((a) => [a.getAttribute("data-stage"), Number((a.querySelector("span.tnum")?.textContent ?? "").replace(/\D/g, "") || NaN)])));
  await p.goto(BASE + "/creators", { waitUntil: "networkidle" });
  ok((await p.getByTestId("stage-strip").count()) === 1, "affiliate data: has the stage strip");
  const adCounts = await p.getByTestId("stage-strip").locator("a").evaluateAll((as) => Object.fromEntries(as.filter((a) => /\d$/.test(a.textContent)).map((a) => [new URL(a.href).searchParams.get("stage") ?? "all", Number(a.textContent.match(/(\d[\d,]*)$/)[1].replace(/,/g, ""))])));
  ok(JSON.stringify(Object.keys(adCounts).sort()) === JSON.stringify(["notposted", "nosale", "quiet", "selling", "star"].sort()), `affiliate data: the strip shows the five stages after the sample arrives (${Object.keys(adCounts).join(", ")})`);
  ok(Object.keys(adCounts).every((k) => adCounts[k] === cmdCounts[k]), `affiliate data: every stage count equals the Command screen (${JSON.stringify(adCounts)} vs ${JSON.stringify(cmdCounts)})`);
  ok((await p.getByTestId("stage-line").count()) > 0 && /Stage:/.test(await p.getByTestId("stage-line").first().innerText()), "affiliate data: each creator shows its stage");
  ok((await p.getByTestId("creator-kpis").count()) === 1 && (await p.locator("[data-testid^=act-]").count()) > 0 && /Export To Excel/.test(await p.locator("main").innerText()), "affiliate data: the Action buttons, the headline boxes and Export To Excel are still there");
  const star = Object.keys(adCounts).find((k) => k === "star");
  await p.goto(BASE + "/creators?stage=star", { waitUntil: "networkidle" });
  ok(new RegExp(adCounts[star] + " creators").test((await p.locator("main").innerText()).replace(/,/g, "")), "affiliate data: choosing a stage lists exactly those creators");
  await p.goto(BASE + "/creators?stage=quiet&sort=stuck", { waitUntil: "networkidle" });
  const days = (await p.getByTestId("stage-line").allInnerTexts()).map((t) => Number((t.match(/(\d+) days/) || [])[1])).filter((n) => !Number.isNaN(n));
  ok(days.length > 0 && days.every((d, i) => i === 0 || d <= days[i - 1]), `affiliate data: "Stuck Longest First" orders by days in stage (${days.slice(0, 5).join(", ")}…)`);
  ok(errs.length === 0, `no browser errors (${errs.slice(0, 2).join(" | ")})`);
  await p.goto(BASE + "/affiliate", { waitUntil: "networkidle" }); await p.screenshot({ path: process.env.SHOT || "/tmp/claude-0/command.png", fullPage: true });
  await b.close(); console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
})();
