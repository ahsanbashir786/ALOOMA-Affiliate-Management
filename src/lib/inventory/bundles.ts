// Reads the bundle (set) files: any number of sheets; each has a header row with "Set SKU" and "Parent SKU" (or "Parent SKU (BOM)").
// One row = one piece of a part inside a set. The same part on two rows = 2 pieces (WP-PP-WH-2PCS lists WP-PP-WH twice). Pure.
import ExcelJS from "exceljs";
import { baseSku, norm } from "./sku";

export type BundleRow = { setSku: string; part: string; qty: number; setName: string; variation: string };
export type ParsedBundles = { rows: BundleRow[]; sets: number; sheets: number; skipped: { sheet: string; row: number; why: string }[]; error?: string };

const val = (v: ExcelJS.CellValue): string => {
  if (v == null) return "";
  if (typeof v === "object") { const o = v as unknown as Record<string, unknown>; if ("result" in o) return val(o.result as ExcelJS.CellValue); if ("richText" in o) return (o.richText as { text: string }[]).map((t) => t.text).join(""); if ("text" in o) return String(o.text); return ""; }
  return String(v).trim();
};

export async function parseBundles(buf: ArrayBuffer | Buffer): Promise<ParsedBundles> {
  const wb = new ExcelJS.Workbook();
  try { await wb.xlsx.load(buf as ArrayBuffer); } catch { return { rows: [], sets: 0, sheets: 0, skipped: [], error: "This is not an Excel (.xlsx) file." }; }
  const acc = new Map<string, BundleRow>();
  const skipped: ParsedBundles["skipped"] = [];
  let sheets = 0;
  for (const ws of wb.worksheets) {
    let head = 0, cSet = 0, cPart = 0, cName = 0, cVar = 0;
    for (let i = 1; i <= Math.min(6, ws.rowCount) && !head; i++) {
      const h = (ws.getRow(i).values as ExcelJS.CellValue[]).slice(1).map((v) => val(v).toLowerCase());
      const s = h.findIndex((x) => x === "set sku"), p = h.findIndex((x) => x.startsWith("parent sku") || x === "part sku");
      if (s >= 0 && p >= 0) { head = i; cSet = s + 1; cPart = p + 1; cName = h.findIndex((x) => x === "set name") + 1; cVar = h.findIndex((x) => x === "variation name") + 1; }
    }
    if (!head) { if (ws.rowCount > 0) skipped.push({ sheet: ws.name, row: 0, why: "no header row with Set SKU and Parent SKU" }); continue; }
    sheets++;
    ws.eachRow({ includeEmpty: false }, (r, n) => {
      if (n <= head) return;
      const set = baseSku(val(r.getCell(cSet).value)), part = baseSku(val(r.getCell(cPart).value));
      if (!set && !part) return;
      if (!set || !part) return void skipped.push({ sheet: ws.name, row: n, why: !set ? "no Set SKU" : "no Parent SKU" });
      if (set === part) return void skipped.push({ sheet: ws.name, row: n, why: "a set cannot contain itself" });
      const k = `${set}|${part}`, e = acc.get(k);
      if (e) e.qty++; else acc.set(k, { setSku: set, part, qty: 1, setName: cName ? val(r.getCell(cName).value) : "", variation: cVar ? val(r.getCell(cVar).value) : "" });
    });
  }
  if (!sheets) return { rows: [], sets: 0, sheets: 0, skipped, error: "No sheet has the columns Set SKU and Parent SKU. Row 1 or 2 of each sheet must have: Set Name, Variation Name, Set SKU, Parent SKU." };
  const rows = [...acc.values()];
  return { rows, sets: new Set(rows.map((r) => r.setSku)).size, sheets, skipped };
}
export { norm };
