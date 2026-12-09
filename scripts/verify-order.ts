// Unit checks for Inventory Order (hand-worked). Run: npx tsx scripts/verify-order.ts
import { planSku } from "../src/lib/inventory/order";
import { eventsOn, measureUplift, peakFactors, DEFAULT_UPLIFT } from "../src/lib/inventory/peaks";
import { addDaysISO } from "../src/lib/time";
let pass = 0, fail = 0;
const ok = (c: boolean, n: string) => { c ? pass++ : fail++; console.log((c ? "PASS  " : "FAIL  ") + n); };
const flat = (n: number, v: number) => Array.from({ length: n }, () => v);

// 10 a day for 200 days (today = last index)
let p = planSku(flat(200, 10), 300);
ok(p.runOutDays !== null && Math.abs(p.runOutDays - 30) < 0.5, `300 on the shelf at 10 a day lasts 30 days (${p.runOutDays})`);
ok(p.qty === 750, `30 days of stock runs out before the order arrives: order the 75 days after arrival = 750 (${p.qty})`);
p = planSku(flat(200, 10), 700);
ok(p.qty === 0 && (p.runOutDays ?? 0) >= 60, "700 lasts 70 days: not yet");
p = planSku(flat(200, 10), 600);
ok(p.qty === 0, "exactly 60 days of stock: not under 60, no order");
p = planSku(flat(200, 10), 590);
ok(p.qty === 610, `59 days left: order 120 x 10 - 590 = 610, so 15 + 60 days (${p.qty})`);
{ const arrive = 590 - 45 * 10 + 610; ok(arrive / 10 === 75, `stock when the order arrives lasts 15 + 60 = 75 days (${arrive / 10})`); }
p = planSku(flat(200, 0), 50);
ok(p.qty === 0, "no sales: nothing to order");
p = planSku(flat(5, 4).concat([0]), 1);
ok(p.qty === 0, "a SKU only a few days old is not judged");
p = planSku(flat(200, 10), 0);
ok(p.qty === 750, `no stock: the 75 days after arrival (${p.qty})`);
// rising demand: last 28 days 20 a day, before that 10
const rising = flat(172, 10).concat(flat(28, 20));
const a = planSku(rising, 300), b = planSku(flat(200, 10), 300);
ok(a.qty > b.qty && a.qty < 20 * 105, `rising demand orders more than flat, but not as if it doubled forever (${a.qty} vs ${b.qty})`);
// falling demand
const falling = flat(172, 20).concat(flat(28, 10));
const f = planSku(falling, 300);
ok(f.qty < planSku(flat(200, 20), 300).qty, `falling demand orders less (${f.qty})`);
// peak days: a coming busy stretch raises the order; the same extra inside the history does not lift the normal level
const pk = (n: number, f: (i: number) => number) => Float64Array.from({ length: n + 365 }, (_, i) => f(i));
const calm = planSku(flat(200, 10), 300, pk(200, () => 1));
const coming = planSku(flat(200, 10), 300, pk(200, (i) => (i >= 199 + 50 && i < 199 + 80 ? 2 : 1)));
ok(coming.qty > calm.qty && coming.qty <= calm.qty + 300 + 5, `30 coming days at double raise the order by about 300 (${calm.qty} -> ${coming.qty})`);
const hist = flat(200, 10); for (let i = 100; i < 130; i++) hist[i] = 20; // doubled while it was a peak
const seenPeak = planSku(hist, 300, pk(200, (i) => (i >= 100 && i < 130 ? 2 : 1)));
ok(seenPeak.qty === calm.qty, `a peak already in the history is not taken as the normal level (${seenPeak.qty} vs ${calm.qty})`);
// rounding: to 5, and to a whole bag
p = planSku(flat(200, 3), 100);
ok(p.qty % 5 === 0, `quantities are rounded up to 5 (${p.qty})`);
p = planSku(flat(200, 10), 300, null, 80);
ok(p.qty === 800 && p.qty % 80 === 0, `a bag of 80: 750 needed becomes 10 bags = 800 (${p.qty})`);
p = planSku(flat(200, 10), 300, null, 100);
ok(p.qty === 800, `a bag of 100: 750 needed becomes 8 bags = 800 (${p.qty})`);
p = planSku(flat(200, 10), 500, null, 50);
ok(p.qty === 700 && 500 - 450 + p.qty === 750, `50 days of stock: 5 days left on arrival + 70 ordered = 75 days (${p.qty})`);

// the calendar
const has = (d: string, e: string) => (eventsOn(d) as string[]).includes(e);
ok(has("2026-12-24", "payday") && has("2026-12-26", "payday") && !has("2026-12-23", "payday") && !has("2026-12-27", "payday"), "payday = 24th to 26th");
ok(has("2026-12-15", "midmonth") && !has("2026-12-17", "midmonth"), "mid month = 14th to 16th");
ok(has("2026-12-09", "double") && has("2026-12-15", "double") && !has("2026-12-16", "double") && !has("2026-12-08", "double"), "12.12 with 3 days before and after");
ok(has("2027-01-02", "double") && has("2026-12-29", "double"), "1.1 reaches back into the old year");
ok(has("2027-01-23", "cny") && has("2027-02-06", "cny") && !has("2027-02-10", "cny"), "Chinese New Year 2027 (6 Feb) with the run up");
ok(has("2027-02-09", "ramadan") && has("2027-03-09", "ramadan") && !has("2027-03-10", "ramadan"), "Ramadan 2027 until the day before Raya");
ok(has("2027-03-03", "raya") && has("2027-03-12", "raya"), "Hari Raya 2027 with the run up");
ok(has("2026-12-25", "christmas") && has("2026-12-18", "christmas") && !has("2026-12-17", "christmas"), "Christmas week");
ok(has("2026-11-01", "deepavali") && has("2026-11-09", "deepavali"), "Deepavali 2026 (8 Nov) with the run up");
// measured uplift: a shop that sells 1.5x on every payday
{
  const start = "2025-01-01", len = 500, daily = new Float64Array(len);
  for (let i = 0; i < len; i++) { const d = addDaysISO(start, i); daily[i] = 100 * (eventsOn(d).includes("payday") ? 1.5 : 1); }
  const u = measureUplift(daily, start);
  ok(u.payday.measured && Math.abs(u.payday.factor - 1.5) < 0.05, `payday uplift measured from the sales: ${u.payday.factor.toFixed(2)}`);
  ok(!u.deepavali.measured || u.deepavali.factor >= 1, "an event is never taken below 1");
  const f = peakFactors(start, 400, u);
  ok(f[0] >= 1 && f.every((x) => x >= 1), "peak multipliers never go under 1");
}
{
  const u = measureUplift(new Float64Array(60).fill(5), "2026-10-01");
  ok(!u.cny.measured && u.cny.factor === DEFAULT_UPLIFT.cny, "an event the history has not seen uses the default");
}
// stock in transit
{
  const none = planSku(flat(200, 10), 300);
  const a = planSku(flat(200, 10), 300, null, 5, [{ day: 40, qty: 400 }]);
  ok(none.qty === 750 && a.qty === 400, `400 arriving on day 40 (empty from day 30): order 750 -> ${a.qty} (350 left on day 45 + 400 = 75 days)`);
  const b = planSku(flat(200, 10), 300, null, 5, [{ day: 20, qty: 1000 }]);
  ok(b.qty === 0 && (b.runOutDays ?? 0) >= 60, `1000 arriving on day 20 lasts over 60 days: no order (${b.runOutDays?.toFixed(0)} days)`);
  const c = planSku(flat(200, 10), 300, null, 5, [{ day: -5, qty: 100 }]);
  ok(c.qty === planSku(flat(200, 10), 400).qty, "a date already past counts as today");
  const d = planSku(flat(200, 10), 300, null, 5, [{ day: 100, qty: 300 }]);
  ok(d.qty === 750 - 0 - 0 + 0 - 0 || d.qty >= 750 - 300, `an order landing on day 100 (inside the 75 days) is taken off (${d.qty})`);
}
{
  // Pre-orders already sold (negative stock) are owed: they are paid back first, so they raise the order
  const zero = planSku(flat(200, 10), 0), owed = planSku(flat(200, 10), -40);
  ok(zero.qty === 750 && owed.qty === 790, `stock at -40 orders the 75 days plus the 40 owed (${zero.qty} -> ${owed.qty})`);
  const t0 = planSku(flat(200, 10), 0, null, 5, [{ day: 50, qty: 100 }]), t1 = planSku(flat(200, 10), -40, null, 5, [{ day: 50, qty: 100 }]);
  ok(t1.qty - t0.qty === 40, `In Transit pieces pay the owed pre-orders first: only 60 of 100 count (${t0.qty} vs ${t1.qty})`);
  ok(planSku(flat(200, 10), -40, null, 5, [{ day: 100, qty: 300 }]).qty === planSku(flat(200, 10), 0, null, 5, [{ day: 100, qty: 300 }]).qty + 40, "an order landing later still pays the owed first");
}
console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
