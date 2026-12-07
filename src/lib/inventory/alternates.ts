// Reads the Alternate SKU file: Product Name, Variation Name, Parent SKU, then any number of Alternate SKU columns (a parent can have many alternates).
// The header may be in the first rows; every sheet is read; empty alternate cells are ignored. The older 3-column form (Name, Parent SKU, Alternate SKU) works too. Pure.
import ExcelJS from "exceljs";
import { baseSku, norm } from "./sku";

export type AltRow = { alt: string; parent: string; name: string };
export type ParsedAlternates = { rows: AltRow[]; /** FBS-/SH- versions of the parent that are already read as the parent. */ builtIn: number; skipped: { sheet: string; row: number; why: string }[]; error?: string };

const val = (v: ExcelJS.CellValue): string => {
  if (v == null) return "";
  if (typeof v === "object") { const o = v as unknown as Record<string, unknown>; if ("result" in o) return val(o.result as ExcelJS.CellValue); if ("richText" in o) return (o.richText as { text: string }[]).map((t) => t.text).join(""); if ("text" in o) return String(o.text); return ""; }
  return String(v).trim();
};

export async function parseAlternates(buf: ArrayBuffer | Buffer): Promise<ParsedAlternates> {
  const wb = new ExcelJS.Workbook();
  try { await wb.xlsx.load(buf as ArrayBuffer); } catch { return { rows: [], builtIn: 0, skipped: [], error: "This is not an Excel (.xlsx) file." }; }
  const out = new Map<string, AltRow>(), skipped: ParsedAlternates["skipped"] = [];
  const seenBuiltIn = new Set<string>();
  let found = false;
  for (const ws of wb.worksheets) {
    let head = 0, cPar = 0, cName = 0, cVar = 0, cAlts: number[] = [];
    for (let i = 1; i <= Math.min(6, ws.rowCount) && !head; i++) {
      const h = (ws.getRow(i).values as ExcelJS.CellValue[]).slice(1).map((v) => val(v).toLowerCase());
      const p = h.findIndex((x) => x.startsWith("parent sku")), alts = h.map((x, k) => (x.startsWith("alternate sku") || x.startsWith("alternative sku") ? k + 1 : 0)).filter(Boolean);
      if (p >= 0 && alts.length) { head = i; cPar = p + 1; cAlts = alts; cName = h.findIndex((x) => x === "product name" || x === "name") + 1; cVar = h.findIndex((x) => x === "variation name" || x === "variation") + 1; }
    }
    if (!head) continue;
    found = true;
    ws.eachRow({ includeEmpty: false }, (r, n) => {
      if (n <= head) return;
      const parent = baseSku(val(r.getCell(cPar).value));
      const name = [cName ? val(r.getCell(cName).value) : "", cVar ? val(r.getCell(cVar).value) : ""].filter(Boolean).join(" ");
      for (const c of cAlts) {
        const raw = norm(val(r.getCell(c).value)), alt = baseSku(raw);
        if (!alt) continue; // an empty cell
        if (!parent) { skipped.push({ sheet: ws.name, row: n, why: "no Parent SKU" }); continue; }
        if (alt === parent && raw !== alt) { seenBuiltIn.add(raw); continue; } // FBS-X / SH-X for parent X: already the same SKU
        if (alt === parent) { skipped.push({ sheet: ws.name, row: n, why: "same as the Parent SKU" }); continue; }
        const old = out.get(alt);
        if (old && old.parent !== parent) { skipped.push({ sheet: ws.name, row: n, why: `${alt} is already given for ${old.parent}` }); continue; }
        out.set(alt, { alt, parent, name });
      }
    });
  }
  if (!found) return { rows: [], builtIn: 0, skipped, error: "No sheet has the columns Parent SKU and Alternate SKU. Row 1 must have: Product Name, Variation Name, Parent SKU, Alternate SKU, Alternate SKU … (one column for each alternate)." };
  return { rows: [...out.values()], builtIn: seenBuiltIn.size, skipped };
}
