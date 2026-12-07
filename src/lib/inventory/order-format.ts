// Reads the Inventory Order Format file: Product group, Product, Size, Color, SKU, Pcs / Bag, Pcs / CBM, Unit price (RMB). One row per SKU. Pure.
import ExcelJS from "exceljs";
import { baseSku } from "./sku";

export type FormatRow = { sku: string; group: string; product: string; size: string; color: string; bag: number; cbm: number; price: number };
export type ParsedFormat = { rows: FormatRow[]; skipped: { sheet: string; row: number; why: string }[]; error?: string };

const val = (v: ExcelJS.CellValue): string => {
  if (v == null) return "";
  if (typeof v === "object") { const o = v as unknown as Record<string, unknown>; if (v instanceof Date) return v.toISOString(); if ("result" in o) return val(o.result as ExcelJS.CellValue); if ("richText" in o) return (o.richText as { text: string }[]).map((t) => t.text).join(""); if ("text" in o) return String(o.text); return ""; }
  return String(v).trim();
};
const key = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
const num = (s: string) => { const x = Number(s.replace(/,/g, "")); return Number.isFinite(x) ? x : NaN; };

export async function parseOrderFormat(buf: ArrayBuffer | Buffer): Promise<ParsedFormat> {
  const wb = new ExcelJS.Workbook();
  try { await wb.xlsx.load(buf as ArrayBuffer); } catch { return { rows: [], skipped: [], error: "This is not an Excel (.xlsx) file." }; }
  const out = new Map<string, FormatRow>(), skipped: ParsedFormat["skipped"] = [];
  let found = false;
  for (const ws of wb.worksheets) {
    let head = 0; const col: Record<string, number> = {};
    for (let i = 1; i <= Math.min(6, ws.rowCount) && !head; i++) {
      const h = (ws.getRow(i).values as ExcelJS.CellValue[]).slice(1).map((v) => key(val(v)));
      const find = (...names: string[]) => h.findIndex((x) => names.some((n) => x === n || x.startsWith(n))) + 1;
      const c = { sku: find("sku"), bag: find("pcsbag", "pcsperbag", "standardpcsbag", "standardpcsperbag"), cbm: find("pcscbm", "pcspercbm", "standardpcscbm", "standardpcspercbm"), price: find("unitprice", "price") };
      if (c.sku && c.bag && c.cbm && c.price) { head = i; Object.assign(col, c, { group: find("productgroup", "group"), product: h.findIndex((x) => x === "product" || x === "products") + 1, size: find("size"), color: find("color", "colour") }); }
    }
    if (!head) continue;
    found = true;
    ws.eachRow({ includeEmpty: false }, (r, n) => {
      if (n <= head) return;
      const g = (c: number) => (c ? val(r.getCell(c).value) : "");
      const sku = baseSku(g(col.sku));
      if (!sku) return; // an empty line
      const bag = num(g(col.bag)), cbm = num(g(col.cbm)), price = num(g(col.price));
      if (!(bag > 0) || !Number.isInteger(bag)) { skipped.push({ sheet: ws.name, row: n, why: "Pcs / Bag is not a whole number above 0" }); return; }
      if (!(cbm > 0)) { skipped.push({ sheet: ws.name, row: n, why: "Pcs / CBM is not a number above 0" }); return; }
      if (!(price >= 0)) { skipped.push({ sheet: ws.name, row: n, why: "Unit price is not a number" }); return; }
      if (out.has(sku)) { skipped.push({ sheet: ws.name, row: n, why: `${sku} is already in the file (the later row is used)` }); }
      out.set(sku, { sku, group: g(col.group), product: g(col.product), size: g(col.size), color: g(col.color), bag, cbm, price });
    });
  }
  if (!found) return { rows: [], skipped, error: "No sheet has the columns SKU, Pcs / Bag, Pcs / CBM and Unit price. Row 1 must have: Product group, Product, Size, Color, SKU, Pcs / Bag, Pcs / CBM, Unit price (RMB)." };
  return { rows: [...out.values()], skipped };
}
