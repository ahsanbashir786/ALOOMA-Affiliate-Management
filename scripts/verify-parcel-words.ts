import { wordsOf, wordList } from "../src/lib/parcel-words";
let p = 0, f = 0; const ok = (c: boolean, n: string) => { c ? p++ : f++; console.log((c ? "PASS  " : "FAIL  ") + n); };
const w = wordList(wordsOf({ orders: [{ id: "1", status: "CANCELLED", buyer_name: "Ali", recipient_address: { name: "X", full: "Y" }, line_items: [{ display_status: "CANCELLED", package_status: "RETURNED", seller_sku: "A" }, { display_status: "CANCELLED", package_status: "RETURNED" }], tracking_number: "T1" }], return_status: "COMPLETE" }));
const m = Object.fromEntries(w.map((x) => [x.key, x.values.join("|")]));
ok(m.status === "CANCELLED" && m.package_status === "RETURNED (2)" && m.return_status === "COMPLETE", "status words are collected and counted");
ok(!("buyer_name" in m) && !("tracking_number" in m) && !JSON.stringify(m).includes("Ali"), "names, addresses and tracking numbers are never shown");
console.log(`\n${p} passed, ${f} failed`); process.exit(f ? 1 : 0);
