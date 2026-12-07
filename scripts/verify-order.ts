// Unit checks for Inventory Order (hand-worked). Run: npx tsx scripts/verify-order.ts
import { planSku } from "../src/lib/inventory/order";
let pass = 0, fail = 0;
const ok = (c: boolean, n: string) => { c ? pass++ : fail++; console.log((c ? "PASS  " : "FAIL  ") + n); };
const flat = (n: number, v: number) => Array.from({ length: n }, () => v);

// 10 a day for 200 days (today = last index)
let p = planSku(flat(200, 10), 300);
ok(p.runOutDays !== null && Math.abs(p.runOutDays - 30) < 0.5, `300 on the shelf at 10 a day lasts 30 days (${p.runOutDays})`);
ok(p.qty === 750, `order = 105 days x 10 - 300 = 750 (${p.qty})`);
p = planSku(flat(200, 10), 700);
ok(p.qty === 0 && (p.runOutDays ?? 0) >= 60, "700 lasts 70 days: not yet");
p = planSku(flat(200, 10), 600);
ok(p.qty === 0, "exactly 60 days of stock: not under 60, no order");
p = planSku(flat(200, 10), 590);
ok(p.qty === 460, `59 days: order 105 x 10 - 590 = 460 (${p.qty})`);
p = planSku(flat(200, 0), 50);
ok(p.qty === 0, "no sales: nothing to order");
p = planSku(flat(5, 4).concat([0]), 1);
ok(p.qty === 0, "a SKU only a few days old is not judged");
p = planSku(flat(200, 10), 0);
ok(p.qty === 1050, `no stock: the whole 105 days (${p.qty})`);
// rising demand: last 28 days 20 a day, before that 10
const rising = flat(172, 10).concat(flat(28, 20));
const a = planSku(rising, 300), b = planSku(flat(200, 10), 300);
ok(a.qty > b.qty && a.qty < 20 * 105, `rising demand orders more than flat, but not as if it doubled forever (${a.qty} vs ${b.qty})`);
// falling demand
const falling = flat(172, 20).concat(flat(28, 10));
const f = planSku(falling, 300);
ok(f.qty < planSku(flat(200, 20), 300).qty, `falling demand orders less (${f.qty})`);
// season: a year of 10/day with a double-sales month exactly a year ahead of now
const yr = flat(500, 10); for (let i = 500 - 364 + 10; i < 500 - 364 + 40; i++) yr[i] = 25;
const seas = planSku(yr, 300), plain = planSku(flat(500, 10), 300);
ok(seas.qty > plain.qty, `a busy period at the same time last year raises the order (${seas.qty} vs ${plain.qty})`);
// rounding to 5
p = planSku(flat(200, 3), 100);
ok(p.qty % 5 === 0, `quantities are rounded up to 5 (${p.qty})`);
console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
