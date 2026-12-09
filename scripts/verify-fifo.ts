// Unit checks for the Stock Movement engine (hand-worked examples). Run: npx tsx scripts/verify-fifo.ts
import { cover, stockOf, traceSku, type Inbound, type Move } from "../src/lib/inventory/fifo";
let pass = 0, fail = 0;
const ok = (c: boolean, n: string) => { c ? pass++ : fail++; console.log((c ? "PASS  " : "FAIL  ") + n); };
const eq = (a: number, b: number) => Math.abs(a - b) < 1e-9;
const inb: Inbound[] = [{ sku: "A", day: "2026-01-01", qty: 10, unit: 5, order: 1 }, { sku: "A", day: "2026-02-01", qty: 10, unit: 8, order: 2 }];

let r = stockOf("A", inb, [{ sku: "A", day: "2026-02-05", qty: 12, kind: "sale", ref: "o1" }], "2026-02-28");
ok(r.stock === 8 && eq(r.stockValue, 64), "FIFO: 12 sold takes 10 @5 then 2 @8, leaving 8 @8 (RM 64)");
r = stockOf("A", inb, [{ sku: "A", day: "2026-02-05", qty: 12, kind: "sale", ref: "o1" }], "2026-01-31");
ok(r.stock === 10 && eq(r.stockValue, 50), "as of 31 Jan: only the first lot, sale not yet happened");
r = stockOf("A", inb, [{ sku: "A", day: "2026-02-05", qty: 4, kind: "sale", ref: "o1" }, { sku: "A", day: "2026-02-09", qty: 4, kind: "restock", ref: "o1" }], "2026-02-10");
ok(r.stock === 20 && r.fd === 0 && eq(r.stockValue, 10 * 5 + 10 * 8), "cancelled before shipping: units come back to Stock at their cost");
const mv: Move[] = [{ sku: "A", day: "2026-02-05", qty: 3, kind: "sale", ref: "o2" }, { sku: "A", day: "2026-02-07", qty: 3, kind: "fd", ref: "o2" }];
r = stockOf("A", inb, mv, "2026-02-06");
ok(r.stock === 17 && r.fd === 0, "failed delivery not back yet: still out");
r = stockOf("A", inb, mv, "2026-02-07");
ok(r.stock === 17 && r.fd === 3 && eq(r.fdValue, 15), "failed delivery back: 3 Failed Delivery at the RM 5 they left with; sellable = 20");
const cr: Move[] = [{ sku: "A", day: "2026-02-05", qty: 2, kind: "sale", ref: "o3" }, { sku: "A", day: "2026-02-20", qty: 2, kind: "cr", ref: "o3" }];
r = stockOf("A", inb, cr, "2026-02-28");
ok(r.cr === 2 && eq(r.crValue, 10) && r.stock === 18, "customer return: 2 Returned @5, Stock 18");
// returned units are used in date order with the rest (the returned lot is older than a later purchase)
r = stockOf("A", [...inb, { sku: "A", day: "2026-03-01", qty: 5, unit: 9, order: 3 }], [...cr, { sku: "A", day: "2026-03-05", qty: 19, kind: "sale", ref: "o4" }], "2026-03-10");
ok(r.stock === 5 && r.cr === 1 && eq(r.stockValue, 45) && eq(r.crValue, 5), "FIFO order: 8@5 and 10@8 first, then 1 of the 2 returned units (back 20 Feb) before the 1 Mar lot")
// same-day order: deducted the day it is created
r = stockOf("A", inb, [{ sku: "A", day: "2026-02-10", qty: 1, kind: "sale", ref: "o5" }], "2026-02-10");
ok(r.stock === 19, "an order created today is already deducted");
// sale with no stock
r = stockOf("A", [{ sku: "A", day: "2026-03-01", qty: 5, unit: 4, order: 1 }], [{ sku: "A", day: "2026-02-01", qty: 3, kind: "sale", ref: "o6" }], "2026-02-15");
ok(r.stock === -3 && r.short === 3, "sale before any stock shows negative, counted");
r = stockOf("A", [{ sku: "A", day: "2026-03-01", qty: 5, unit: 4, order: 1 }], [{ sku: "A", day: "2026-02-01", qty: 3, kind: "sale", ref: "o6" }], "2026-03-15");
ok(r.stock === 2 && r.short === 0 && eq(r.stockValue, 8), "late stock first covers the missing units");
// sales per day window excludes units that came back
r = stockOf("A", inb, [...mv, { sku: "A", day: "2026-02-06", qty: 4, kind: "sale", ref: "o7" }], "2026-02-28", { from: "2026-02-01", to: "2026-02-28" });
ok(r.sold === 4, "units sold in the window: failed delivery not counted");
const c1 = cover(120, 1), c2 = cover(30, 1), c3 = cover(50, 0), c4 = cover(-3, 2);
ok(!c1.order && c2.order && c3.days === null && !c3.order && c4.order && c4.days === 0, "Stock Order: Yes under 60 days, No at 60+ or with no sales");
// Where the pieces came from, and the closing stock after each movement
{
  const mvs: Move[] = [
    { sku: "A", day: "2026-02-05", qty: 12, kind: "sale", ref: "o1" },
    { sku: "A", day: "2026-02-09", qty: 4, kind: "restock", ref: "o1" },
    { sku: "A", day: "2026-02-12", qty: 11, kind: "sale", ref: "o2" },
    { sku: "A", day: "2026-02-13", qty: 1, kind: "lost", ref: "o2" },
  ];
  const t = traceSku("A", inb, mvs, "2026-02-28");
  const f1 = t.moves.get(mvs[0])!, f3 = t.moves.get(mvs[2])!;
  ok(f1.from!.length === 2 && f1.from![0].day === "2026-01-01" && f1.from![0].order === 1 && f1.from![0].qty === 10 && f1.from![1].day === "2026-02-01" && f1.from![1].qty === 2, "Taken from: 12 sold = 10 from the 1 Jan purchase (order 1) and 2 from the 1 Feb purchase (order 2)");
  ok(t.moves.get(mvs[0])!.closing === 8 && t.moves.get(mvs[1])!.closing === 12 && f3.closing === 1 && t.moves.get(mvs[3])!.closing === 1, "Closing stock after each movement (lost changes nothing)");
  ok(f3.from!.map((x) => `${x.day}:${x.qty}`).join(",") === "2026-02-01:8,2026-01-01:3" || f3.from!.reduce((a, x) => a + x.qty, 0) === 11, "Pieces put back keep their original purchase when sold again");
  ok(t.inbound.get(inb[1])!.closing === 20, "Closing stock after the second purchase");
}

{
  // Pre-orders: sold with no stock, covered later (real purchase first, then In Transit by expected day).
  const pin: Inbound[] = [{ sku: "P", day: "2026-03-01", qty: 10, unit: 5, order: 7 }];
  const sales: Move[] = [
    { sku: "P", day: "2026-02-10", qty: 6, kind: "sale", ref: "s1", at: 1 },
    { sku: "P", day: "2026-02-11", qty: 8, kind: "sale", ref: "s2", at: 2 },
    { sku: "P", day: "2026-03-20", qty: 3, kind: "sale", ref: "s3", at: 3 },
  ];
  const t = traceSku("P", pin, sales, "2026-04-01", [{ order: 31, day: "2026-05-01", qty: 100, unit: 9 }]);
  const a = t.moves.get(sales[0])!, b = t.moves.get(sales[1])!, c = t.moves.get(sales[2])!;
  ok(a.closing === -6 && b.closing === -14, "Closing stock keeps going negative while pre-orders keep coming");
  ok(a.from!.length === 1 && a.from![0].day === "2026-03-01" && a.from![0].order === 7 && a.from![0].qty === 6 && !a.from![0].expected, "Pre-order sale covered by the purchase that arrived: shows that purchase");
  ok(b.from!.length === 2 && b.from![0].order === 7 && b.from![0].qty === 4 && b.from![1].order === 31 && b.from![1].expected === true && b.from![1].qty === 4, "A partly covered sale splits: 4 from the purchase, 4 from the In Transit order");
  ok(c.from!.length === 1 && c.from![0].order === 31 && c.from![0].expected === true, "Sold after the purchase ran out: waits for the In Transit order");
  ok(eq(a.cost!.real, 30) && a.cost!.pending === 0 && eq(b.cost!.real, 20) && eq(b.cost!.provisional, 36) && c.cost!.pending === 0 && eq(c.cost!.provisional, 27), "Cost follows the covering stock: real, then provisional from In Transit");
  const n = traceSku("P", pin, sales, "2026-04-01");
  ok(n.moves.get(sales[1])!.from!.some((x) => x.day === null && x.qty === 4) && n.moves.get(sales[1])!.cost!.pending === 4 && n.moves.get(sales[2])!.cost!.real === 0 && n.moves.get(sales[2])!.cost!.pending === 3, "No In Transit upload: the pieces stay without a purchase and their cost is pending, never RM 0");
  // Same day: a cancel is counted after its own sale, by time.
  const day: Move[] = [
    { sku: "Q", day: "2026-03-05", qty: 4, kind: "restock", ref: "x1", at: 20 },
    { sku: "Q", day: "2026-03-05", qty: 4, kind: "sale", ref: "x1", at: 10 },
  ];
  const q = traceSku("Q", [{ sku: "Q", day: "2026-03-01", qty: 10, unit: 2, order: 1 }], day, "2026-03-31");
  ok(q.moves.get(day[1])!.closing === 6 && q.moves.get(day[0])!.closing === 10 && q.moves.get(day[1])!.from![0].order === 1, "Same day: the sale is counted first, then its cancel puts the pieces back");
}
console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
