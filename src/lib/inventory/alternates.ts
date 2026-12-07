// Reads the Alternate SKU file: columns Name, Parent SKU, Alternate SKU (header in the first rows; every sheet is read; rows with no Alternate SKU are blanks to fill later). Pure.
import ExcelJS from "exceljs";
import { baseSku } from "./sku";

export type AltRow = { alt: string; parent: string; name: string };
export type ParsedAlternates = { rows: AltRow[]; skipped: { sheet: string; row: number; why: string }[]; error?: string };

const val = (v: ExcelJS.CellValue): string => {
  if (v == null) return "";
  if (typeof v === "object") { const o = v as unknown as Record<string, unknown>; if ("result" in o) return val(o.result as ExcelJS.CellValue); if ("richText" in o) return (o.richText as { text: string }[]).map((t) => t.text).join(""); if ("text" in o) return String(o.text); return ""; }
  return String(v).trim();
};

export async function parseAlternates(buf: ArrayBuffer | Buffer): Promise<ParsedAlternates> {
  const wb = new ExcelJS.Workbook();
  try { await wb.xlsx.load(buf as ArrayBuffer); } catch { return { rows: [], skipped: [], error: "This is not an Excel (.xlsx) file." }; }
  const out = new Map<string, AltRow>(), skipped: ParsedAlternates["skipped"] = [];
  let found = false;
  for (const ws of wb.worksheets) {
    let head = 0, cAlt = 0, cPar = 0, cName = 0;
    for (let i = 1; i <= Math.min(6, ws.rowCount) && !head; i++) {
      const h = (ws.getRow(i).values as ExcelJS.CellValue[]).slice(1).map((v) => val(v).toLowerCase());
      const a = h.findIndex((x) => x === "alternate sku"), p = h.findIndex((x) => x === "parent sku" || x.startsWith("parent sku"));
      if (a >= 0 && p >= 0) { head = i; cAlt = a + 1; cPar = p + 1; cName = h.findIndex((x) => x === "name" || x.startsWith("name ")) + 1; }
    }
    if (!head) continue;
    found = true;
    ws.eachRow({ includeEmpty: false }, (r, n) => {
      if (n <= head) return;
      const alt = baseSku(val(r.getCell(cAlt).value)), parent = baseSku(val(r.getCell(cPar).value));
      if (!alt) return; // a blank to fill later
      if (!parent) return void skipped.push({ sheet: ws.name, row: n, why: "no Parent SKU" });
      if (alt === parent) return void skipped.push({ sheet: ws.name, row: n, why: "same as the Parent SKU" });
      const old = out.get(alt);
      if (old && old.parent !== parent) return void skipped.push({ sheet: ws.name, row: n, why: `${alt} is already given for ${old.parent}` });
      out.set(alt, { alt, parent, name: cName ? val(r.getCell(cName).value) : "" });
    });
  }
  if (!found) return { rows: [], skipped, error: "No sheet has the columns Parent SKU and Alternate SKU. Row 1 must have: Name, Parent SKU, Alternate SKU." };
  return { rows: [...out.values()], skipped };
}
