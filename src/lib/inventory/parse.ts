// Reads the purchase file: one row per SKU per purchase order. Pure (no database), so it can be tested on its own.
import ExcelJS from "exceljs";

export type InboundRow = { orderNo: number; day: string; product: string; variation: string; sku: string; qty: number; unitCost: number };
export type SkippedRow = { row: number; why: string };
export type ParsedInbound = { rows: InboundRow[]; skipped: SkippedRow[]; error?: string };

export const COLUMNS = ["Order No", "Inbound Date", "Product Name", "Variation", "SKU", "Inbound Qty", "Landing Cost (RM)"] as const;
export const normSku = (s: unknown) => String(s ?? "").trim().toUpperCase().replace(/\s+/g, "");

const cellVal = (v: ExcelJS.CellValue): string | number | Date | null => {
  if (v == null) return null;
  if (v instanceof Date) return v;
  if (typeof v === "object") {
    const o = v as unknown as Record<string, unknown>;
    if ("result" in o) return cellVal(o.result as ExcelJS.CellValue);
    if ("richText" in o) return (o.richText as { text: string }[]).map((t) => t.text).join("");
    if ("text" in o) return String(o.text);
    return null;
  }
  return v as string | number;
};
const dayOf = (v: string | number | Date | null): string | null => {
  if (v == null) return null;
  if (v instanceof Date) return Number.isNaN(v.getTime()) ? null : new Date(v.getTime() + 12 * 3600e3).toISOString().slice(0, 10);
  const s = String(v).trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
  const m = s.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/); // 31/12/2026
  if (m) return `${m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}`;
  return null;
};

/** `transit`: stock still on the way. The same file, but the Inbound Date column is empty (or missing): it is chosen on the screen instead. */
export async function parseInbound(buf: ArrayBuffer | Buffer, opts: { transit?: boolean } = {}): Promise<ParsedInbound> {
  const wb = new ExcelJS.Workbook();
  try { await wb.xlsx.load(buf as ArrayBuffer); } catch { return { rows: [], skipped: [], error: "This is not an Excel (.xlsx) file." }; }
  const ws = wb.worksheets[0];
  if (!ws) return { rows: [], skipped: [], error: "The file has no sheet." };
  const head = (ws.getRow(1).values as ExcelJS.CellValue[]).slice(1).map((v) => String(cellVal(v) ?? "").trim().toLowerCase());
  const at = (name: string) => head.indexOf(name.toLowerCase()) + 1;
  const col = Object.fromEntries(COLUMNS.map((c) => [c, at(c)])) as Record<(typeof COLUMNS)[number], number>;
  const missing = COLUMNS.filter((c) => !col[c] && !(opts.transit && c === "Inbound Date"));
  if (missing.length) return { rows: [], skipped: [], error: `Missing column${missing.length > 1 ? "s" : ""}: ${missing.join(", ")}. The first row must have: ${COLUMNS.join(", ")}.` };
  const rows: InboundRow[] = [], skipped: SkippedRow[] = [];
  ws.eachRow({ includeEmpty: false }, (r, n) => {
    if (n === 1) return;
    const g = (c: (typeof COLUMNS)[number]) => (col[c] ? cellVal(r.getCell(col[c]).value) : null);
    const sku = normSku(g("SKU")), qty = Number(g("Inbound Qty")), cost = Number(g("Landing Cost (RM)")), order = Number(g("Order No")), day = dayOf(g("Inbound Date"));
    if (!sku && g("Inbound Qty") == null) return; // a blank line
    if (!sku) return void skipped.push({ row: n, why: "no SKU" });
    if (!Number.isInteger(order) || order < 0) return void skipped.push({ row: n, why: "no order number" });
    if (!day && !opts.transit) return void skipped.push({ row: n, why: "no inbound date (it cannot be used until it has one)" });
    if (!Number.isFinite(qty) || qty <= 0 || !Number.isInteger(qty)) return void skipped.push({ row: n, why: "quantity is not a whole number above 0" });
    if (!Number.isFinite(cost) || cost < 0) return void skipped.push({ row: n, why: "landing cost is not a number" });
    rows.push({ orderNo: order, day: day ?? "", product: String(g("Product Name") ?? "").trim(), variation: String(g("Variation") ?? "").trim(), sku, qty, unitCost: cost });
  });
  return { rows, skipped };
}
