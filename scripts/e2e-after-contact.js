/* eslint-disable @typescript-eslint/no-require-imports */
// Step 7: "After contact" on Products and Creators. Needs the app on :3100, the demo data (seed:demo) and DATABASE_URL.
// FIXTURE: the demo data has no real logged contacts, so this inserts one (request key fixture-step7) for @aina.corner / bs_nwp_set,
// at 28 Nov 2026 15:00 Malaysia time, then compares both screens with figures recomputed from the raw TikTok tables.
const { chromium } = require("playwright");
const postgres = require("postgres");
const BASE = "http://localhost:3100";
const db = postgres(process.env.DATABASE_URL, { prepare: false, max: 1 });
let pass = 0, fail = 0;
const ok = (c, n) => { c ? pass++ : fail++; console.log((c ? "PASS  " : "FAIL  ") + n); };
const C = "aina.corner", PK = "bs_nwp_set", OTHER_PK = "mp_nwp";
const CONTACT = "2026-11-28T07:00:00Z"; // 15:00 on 28 Nov in Malaysia
const kl = (d) => new Date(new Date(d).getTime() + 8 * 3600e3).toISOString().slice(0, 10);
const rm = (n) => `RM ${Number(n).toLocaleString("en-MY", { minimumFractionDigits: 0, maximumFractionDigits: 0 })}`;

(async () => {
  const [own] = await db`select id::text from users where email = 'owner@test.local'`;
  await db`delete from follow_ups where closed_contact_id in (select id from follow_up_contacts where request_key like 'fixture-step7%')`;
  await db`delete from follow_up_contacts where request_key like 'fixture-step7%'`;
  const [k] = await db`insert into follow_up_contacts (request_key, username, channel, contacted_at, contacted_by) values ('fixture-step7-a', ${C}, 'whatsapp', ${CONTACT}::timestamptz, ${own.id}::uuid) returning id`;
  await db`insert into follow_ups (kind, username, product_key, same_key, ask, owner_id, due_on, status, closed_at, closed_by, closed_contact_id, created_by)
    values ('fresh_video', ${C}, ${PK}, ${"fresh_video|" + C + "|" + PK + "|"}, 'Fixture: ask for a new video', ${own.id}::uuid, '2026-11-28', 'completed', ${CONTACT}::timestamptz, ${own.id}::uuid, ${k.id}, ${own.id}::uuid)`;

  // ── Expected, from the raw tables (written independently of the app's loader) ──
  const tagged = await db`select v.video_id as id, v.posted_at from tt_videos v where v.creator = ${C} and v.posted_at is not null
    and exists (select 1 from jsonb_array_elements(coalesce(v.products,'[]'::jsonb)) q join product_map pm on pm.product_id = q->>'id' and pm.product_key = ${PK})`;
  const cT = new Date(CONTACT).getTime();
  const certain = tagged.filter((v) => new Date(v.posted_at).getTime() > cT).map((v) => v.id).sort();
  const unsure = tagged.filter((v) => new Date(v.posted_at).getTime() <= cT && kl(v.posted_at) === kl(CONTACT)).map((v) => v.id).sort();
  const sold = async (ids) => ids.length ? (await db`select count(distinct a.order_id)::int as n, coalesce(sum(coalesce(a.price,0)*coalesce(a.quantity,1)),0)::float8 as s,
      (select json_object_agg(x.cid, x.n) from (select a2.content_id as cid, count(distinct a2.order_id)::int as n from tt_affiliate_order_lines a2 join product_map p2 on p2.product_id = a2.product_id and p2.product_key = ${PK}
        where a2.content_id in ${db(ids)} and upper(coalesce(a2.content_type,'')) like '%VIDEO%' and not coalesce(a2.fully_return,false) and not exists (select 1 from tt_cancellations c where c.order_id = a2.order_id and c.status ~* '(success|complete|done)') group by 1) x) as per
    from tt_affiliate_order_lines a join product_map pm on pm.product_id = a.product_id and pm.product_key = ${PK}
    where a.content_id in ${db(ids)} and upper(coalesce(a.content_type,'')) like '%VIDEO%' and not coalesce(a.fully_return,false)
      and not exists (select 1 from tt_cancellations c where c.order_id = a.order_id and c.status ~* '(success|complete|done)')`)[0] : { n: 0, s: 0, per: {} };
  const exp = await sold(certain), expU = await sold(unsure);
  // The older video that keeps selling (posted before the contact), and a post-contact video of ANOTHER product.
  const older = await db`select a.content_id as id, count(distinct a.order_id)::int as n from tt_affiliate_order_lines a join product_map pm on pm.product_id = a.product_id and pm.product_key = ${PK}
    join tt_videos v on v.video_id = a.content_id where a.creator = ${C} and v.posted_at < ${CONTACT}::timestamptz - interval '1 day' and not coalesce(a.fully_return,false) and a.created_at >= ${CONTACT}::timestamptz group by 1 order by 2 desc limit 1`;
  const inclOlder = older[0] ? await sold([...certain, older[0].id]) : null;
  const otherProd = await db`select v.video_id as id from tt_videos v where v.creator = ${C} and v.posted_at > ${CONTACT}::timestamptz
    and not exists (select 1 from jsonb_array_elements(coalesce(v.products,'[]'::jsonb)) q join product_map pm on pm.product_id = q->>'id' and pm.product_key = ${PK}) limit 1`;
  console.log(`\nExample: @${C} · ${PK} · contact ${CONTACT} (28 Nov 15:00 MYT)\n  counted videos ${certain.join(", ")} → ${exp.n} orders, RM ${exp.s.toFixed(2)}\n  uncertain (same day, earlier) ${unsure.join(", ") || "none"}\n  older video still selling: ${older[0] ? `${older[0].id} (${older[0].n} orders since the contact)` : "none"}; another product's later video: ${otherProd[0]?.id ?? "none"}\n`);
  ok(certain.length >= 2 && unsure.length >= 1 && !!older[0] && !!inclOlder && inclOlder.n > exp.n, "the example has what we need: new videos after the contact, a same-day video, and an older video that still sells");

  const b = await chromium.launch(); const errs = [];
  const p = await (await b.newContext({ viewport: { width: 1440, height: 1200 } })).newPage(); p.on("pageerror", (e) => errs.push(e.message));
  await p.goto(BASE + "/login"); await p.fill("input[name=email]", "owner@test.local"); await p.fill("input[name=password]", "Passw0rd!test");
  await Promise.all([p.waitForURL((u) => !/login/.test(u.pathname)), p.click("button[type=submit]")]);
  const read = async (scope) => {
    const box = scope.getByTestId("ac");
    await box.waitFor({ timeout: 60000 });
    return {
      contact: (await box.getByTestId("ac-contact").innerText()).replace(/\s+/g, " "),
      t: { videos: Number(await box.getByTestId("ac-totals").getAttribute("data-videos")), orders: Number(await box.getByTestId("ac-totals").getAttribute("data-orders")), sales: Number(await box.getByTestId("ac-totals").getAttribute("data-sales")) },
      vids: await box.getByTestId("ac-video").evaluateAll((els) => els.map((e) => ({ id: e.getAttribute("data-video"), orders: Number(e.getAttribute("data-orders")), u: e.getAttribute("data-uncertain") === "1", href: e.querySelector("a")?.href ?? "", text: e.innerText.replace(/\s+/g, " ") }))),
    };
  };
  // Product screen
  await p.goto(BASE + `/affiliate/products/${PK}?q=${encodeURIComponent(C)}`, { waitUntil: "networkidle" });
  await p.evaluate(() => document.querySelectorAll("[data-testid=pd-row] details").forEach((d) => { d.open = true; }));
  const prod = await read(p.locator(`[data-testid=pd-row][data-creator="${C}"]`));
  // Creators screen (the product's own line for the same creator)
  await p.goto(BASE + `/creators?q=${encodeURIComponent(C)}&product=${PK}`, { waitUntil: "networkidle" });
  const cre = await read(p.locator(`[data-testid="dir-${C}"] [data-testid=dir-line][data-product=${PK}], [data-testid="dir-${C}"] [data-testid=dir-linked][data-product=${PK}]`).first());

  ok(/28 Nov 15:00/.test(prod.contact) && /WhatsApp/.test(prod.contact) && /Test Owner/.test(prod.contact), `Products: latest contact shown (${prod.contact})`);
  ok(/Contacted 28 Nov/.test(cre.contact) && /WhatsApp/.test(cre.contact), `Creators: the same latest contact (${cre.contact})`);
  const ids = (x) => x.vids.filter((v) => !v.u).map((v) => v.id).sort();
  ok(JSON.stringify(ids(prod)) === JSON.stringify(certain) && JSON.stringify(ids(cre)) === JSON.stringify(certain), `both screens list the same new videos after the contact: ${certain.join(", ")}`);
  ok(prod.t.orders === exp.n && Math.abs(prod.t.sales - exp.s) < 0.01 && cre.t.orders === exp.n && Math.abs(cre.t.sales - exp.s) < 0.01, `both screens show ${exp.n} orders and RM ${exp.s.toFixed(2)} under After contact, equal to the raw order lines (Products ${prod.t.orders}/${prod.t.sales.toFixed(2)}, Creators ${cre.t.orders}/${cre.t.sales.toFixed(2)})`);
  ok(prod.vids.filter((v) => !v.u).every((v) => v.orders === (exp.per?.[v.id] ?? 0)), "each new video's orders equal its own raw order lines for this product");
  ok(!prod.vids.some((v) => v.id === older[0].id) && !cre.vids.some((v) => v.id === older[0].id) && prod.t.orders !== inclOlder.n, `the older video ${older[0].id} (${older[0].n} orders since the contact) is not under After contact; its sales since the contact are left out; counting all of its orders would have raised the figure from ${exp.n} to ${inclOlder.n}`);
  ok(otherProd[0] ? !prod.vids.some((v) => v.id === otherProd[0].id) && !cre.vids.some((v) => v.id === otherProd[0].id) : true, `a later video tagged with another product (${otherProd[0]?.id ?? "none"}) is not listed`);
  const uP = prod.vids.filter((v) => v.u), uC = cre.vids.filter((v) => v.u);
  ok(JSON.stringify(uP.map((v) => v.id).sort()) === JSON.stringify(unsure) && JSON.stringify(uC.map((v) => v.id).sort()) === JSON.stringify(unsure) && uP.every((v) => /Uncertain: same day/.test(v.text)), `same-day video(s) ${unsure.join(", ")} are labelled "Uncertain: same day" on both screens`);
  ok(Math.abs(prod.t.sales - exp.s) < 0.01 && expU.n > 0 && prod.t.orders === exp.n, `uncertain video orders (${expU.n}) are kept out of the After contact totals`);
  ok(prod.vids.every((v) => v.href === `https://www.tiktok.com/@${C}/video/${v.id}`) && cre.vids.every((v) => v.href === `https://www.tiktok.com/@${C}/video/${v.id}`), "every video is a link to its TikTok page");
  // Another product for the same creator: no contact about it, so nothing is shown
  await p.goto(BASE + `/affiliate/products/${OTHER_PK}?q=${encodeURIComponent(C)}`, { waitUntil: "networkidle" });
  ok((await p.locator(`[data-testid=pd-row][data-creator="${C}"] [data-testid=ac]`).count()) === 0, `${OTHER_PK}: no contact about that product, so no After contact block`);
  await p.goto(BASE + `/affiliate/products/${PK}?q=${encodeURIComponent(C)}`, { waitUntil: "networkidle" });
  await p.evaluate(() => document.querySelectorAll("[data-testid=pd-row] details").forEach((d) => { d.open = true; }));
  await p.locator(`[data-testid=pd-row][data-creator="${C}"] [data-testid=ac]`).screenshot({ path: process.env.SHOT || "/tmp/claude-0/after-contact.png" });
  ok(errs.length === 0, `no page errors (${errs.slice(0, 2).join(" | ")})`);
  await b.close(); await db.end();
  console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
})().catch(async (e) => { console.error(e); await db.end(); process.exit(1); });
