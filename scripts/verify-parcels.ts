import { spBeforeShip, ttBeforeShip, classifyShopee, classifyShopeeReturn, classifyTikTok, mergeVerdicts } from "../src/lib/inventory/parcel-rules";
let p = 0, f = 0; const ok = (c: boolean, n: string) => { c ? p++ : f++; console.log((c ? "PASS  " : "FAIL  ") + n); };
// The exact words your live checks returned.
const tt1 = classifyTikTok([{ description: "The seller is preparing your package, and will hand it over to our carrier for shipping.", ms: 1 }, { description: "Return package arrived at the delivery station.", ms: 2 }, { description: "Return package out for delivery.", ms: 3 }, { description: "Your package has been returned to the seller in Subang Jaya.", ms: 1783000000000 }]);
ok(tt1.outcome === "returned" && tt1.backAt === new Date(1783000000000).toISOString(), "TikTok: 'returned to the seller' = back with us, dated by that step");
const tt2 = classifyTikTok([{ description: "The seller is preparing your package, and will hand it over to our carrier for shipping.", ms: 1 }, { description: "The shipping carrier is on the way to pick up your package.", ms: 2 }, { description: "Your package delivery was canceled.", ms: 3 }]);
ok(tt2.outcome === "not_picked", "TikTok: preparing → carrier on the way → delivery canceled = never left (back to stock)");
ok(classifyTikTok([{ description: "Your package was lost. For paid orders, refunds will be issued.", ms: 5 }]).outcome === "lost", "TikTok: lost parcel does not come back");
ok(classifyTikTok([{ description: "Package reported missing by the courier", ms: 5 }]).outcome === "lost", "TikTok: missing wording is lost");
ok(ttBeforeShip({ collection_time: 0 }) && ttBeforeShip({}) && !ttBeforeShip({ collection_time: 1760000000 }), "TikTok: no collection time = cancelled before shipping");
ok(classifyShopee("LOGISTICS_INVALID", []).outcome === "not_picked" && classifyShopee("LOGISTICS_INVALID", [{ description: "Picked up", status: "PICKED_UP", sec: 5 }]).outcome === "in_progress", "Shopee voided parcel: no courier steps = never left; any pickup step = not decided as never left");
ok(spBeforeShip({ package_list: [{ logistics_status: "LOGISTICS_READY" }] }) && spBeforeShip({}) && !spBeforeShip({ package_list: [{ logistics_status: "LOGISTICS_LOST" }] }) && !spBeforeShip({ package_list: [{ logistics_status: "LOGISTICS_INVALID" }] }), "Shopee: parcel not collected = cancelled before shipping");
ok(classifyShopeeReturn({ status: "ACCEPTED", logistics_status: "LOGISTICS_LOST", update_time: 5 }).outcome === "lost", "Shopee return: lost parcel is counted lost");
ok(classifyTikTok([{ description: "Your package has arrived at the delivery hub in Kuala Lumpur.", ms: 5 }, { description: "Your package delivery was canceled.", ms: 6 }]).outcome === "in_progress", "TikTok: a parcel that was moving is not put back until it says returned");
ok(classifyTikTok([]).outcome === "in_progress", "TikTok: no steps yet = wait");
const sh1 = classifyShopee("RETURNED", [{ description: "Parcel has been returned to sender", status: "RETURNED", sec: 1783000000 }, { description: "Parcel is in transit", status: "RETURN_INITIATED", sec: 1782000000 }]);
ok(sh1.outcome === "returned" && sh1.backAt === new Date(1783000000 * 1000).toISOString(), "Shopee: RETURNED = back with us, dated by that step");
ok(classifyShopee("LOGISTICS_DELIVERY_FAILED", [{ status: "PICKED_UP", sec: 1 }, { status: "LOGISTICS_DELIVERY_FAILED", sec: 2 }]).outcome === "in_progress", "Shopee: delivery failed but not yet returned = wait");
ok(classifyShopee("ORDER_CREATED", [{ status: "ORDER_CREATED", sec: 1 }]).outcome === "not_picked", "Shopee: only ORDER_CREATED = never left");
ok(classifyShopeeReturn({ status: "ACCEPTED", logistics_status: "LOGISTICS_DELIVERY_DONE", reverse_logistics_status: "LOGISTICS_DELIVERY_DONE", update_time: 1783000000 }).outcome === "returned", "Shopee return: ACCEPTED + parcel LOGISTICS_DELIVERY_DONE = back with us");
ok(classifyShopeeReturn({ status: "ACCEPTED", logistics_status: "LOGISTICS_PICKED_UP" }).outcome === "in_progress" && classifyShopeeReturn({ status: "CANCELLED", logistics_status: "LOGISTICS_DELIVERY_DONE" }).outcome === "none", "Shopee return: on the way = wait; cancelled = nothing");
{
  const R = (o: "returned" | "lost" | "not_picked" | "in_progress" | "none", b: string | null = null) => ({ outcome: o, backAt: b, last: o });
  ok(mergeVerdicts([R("returned", "2026-12-01"), R("returned", "2026-12-03")]).backAt === "2026-12-03", "split order: both parcels back = back, on the later day");
  ok(mergeVerdicts([R("returned", "2026-12-01"), R("in_progress")]).outcome === "in_progress", "split order: one parcel still moving = wait");
  ok(mergeVerdicts([R("not_picked"), R("not_picked")]).outcome === "not_picked" && mergeVerdicts([R("not_picked"), R("returned", "2026-12-02")]).outcome === "returned", "split order: never left / back = back");
  ok(mergeVerdicts([R("returned", "2026-12-01"), R("lost", "2026-12-02")]).outcome === "lost" && mergeVerdicts([]).outcome === "in_progress", "split order: any lost = lost; no parcel listed = wait");
}
console.log(`\n${p} passed, ${f} failed`); process.exit(f ? 1 : 0);
