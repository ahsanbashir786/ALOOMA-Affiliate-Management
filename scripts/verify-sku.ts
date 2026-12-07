import { baseSku, expandSku, resolveSku, type Bundles } from "../src/lib/inventory/sku";
import { parseBundles } from "../src/lib/inventory/bundles";
import { readFileSync, readdirSync } from "fs";
let p = 0, f = 0; const ok = (c: boolean, n: string) => { c ? p++ : f++; console.log((c ? "PASS  " : "FAIL  ") + n); };
const dir = "/root/.claude/uploads/c51206ba-f697-5609-90ff-3f82d9d4d15f/";
(async () => {
  ok(baseSku("FBS-QUILT-C-WH") === "QUILT-C-WH" && baseSku("sh-quilt-c-wh") === "QUILT-C-WH" && baseSku(" QUILT-C-WH ") === "QUILT-C-WH", "FBS- and SH- are dropped, case and spaces ignored");
  ok(baseSku("SHOWER-X") === "SHOWER-X" && baseSku("FBS-") === "FBS-", "SHOWER-X (starts with SH but not SH-) is untouched");
  const b: Bundles = new Map();
  let all = 0;
  for (const n of readdirSync(dir).filter((x) => /SKU_SETS/.test(x))) {
    const r = await parseBundles(readFileSync(dir + n));
    ok(!r.error && r.rows.length > 0, `${n.slice(9, 30)}: ${r.sets} sets, ${r.rows.length} part lines, ${r.sheets} sheets, ${r.skipped.length} skipped`);
    for (const x of r.rows) (b.get(x.setSku) ?? b.set(x.setSku, []).get(x.setSku)!).push({ part: x.part, qty: x.qty }); all += r.sets;
  }
  ok(b.size === all && b.size >= 100, `all files together: ${b.size} sets`);
  const two = expandSku("FBS-WP-PP-WH-2PCS", 3, b);
  ok(two.length === 1 && two[0].sku === "WP-PP-WH" && two[0].qty === 6, "FBS-WP-PP-WH-2PCS x3 = 6 x WP-PP-WH");
  const q = expandSku("WP-BS-Q-WH-SET", 2, b).sort((a, c) => a.sku.localeCompare(c.sku)).map((e) => `${e.sku}:${e.qty}`).join(",");
  ok(q === "WP-BC-WH:2,WP-BS-Q-WH:2,WP-PC-WH:4", "Queen WP set x2 = bedsheet 2, pillowcase 4, bolster case 2 (" + q + ")");
  ok(JSON.stringify(expandSku("SH-QUILT-C-WH", 2, b)) === JSON.stringify([{ sku: "QUILT-C-WH", qty: 2, bundle: false }]), "alternate of a plain SKU keeps quantity");
  const alts = new Map([["NWP-Q-WH-ST", "NMP-Q-WH-ST"], ["NWP-2PC-1BC-STORM-GREY-SET", "NWP-2PC-1BC-STORM-GREY"], ["WP-X-SET", "WP-PP-WH-2PCS"]]);
  ok(resolveSku("fbs-nwp-q-wh-st", alts) === "NMP-Q-WH-ST", "alternate with FBS- in front resolves to its parent");
  const e2 = expandSku("SH-WP-X-SET", 2, b, alts);
  ok(e2.length === 1 && e2[0].sku === "WP-PP-WH" && e2[0].qty === 4, "alternate of a bundle SKU opens the bundle (2 x 2 = 4 pcs)");
  console.log(`\n${p} passed, ${f} failed`); process.exit(f ? 1 : 0);
})();
