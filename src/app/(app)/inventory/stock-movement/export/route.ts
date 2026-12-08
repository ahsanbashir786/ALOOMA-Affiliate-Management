import { LIFETIME_FROM } from "@/lib/range";
import ExcelJS from "exceljs";
import { requireView } from "@/lib/auth";
import { filterRows, loadAlternates, stockReport } from "@/lib/inventory/load";
import { todayKL } from "@/lib/time";

export const dynamic = "force-dynamic";

/** The table as it is on the screen (same dates, search and Stock Order filter), as an Excel file. */
export async function GET(req: Request) {
  await requireView("stock_audit");
  const u = new URL(req.url), today = todayKL();
  const to = u.searchParams.get("to") || today, from = u.searchParams.get("from") || LIFETIME_FROM;
  const r = await stockReport(from, to, today);
  const rows = filterRows(r.rows, (u.searchParams.get("q") ?? "").trim(), u.searchParams.get("need") === "yes", await loadAlternates());
  const wb = new ExcelJS.Workbook(), ws = wb.addWorksheet("Stock Details");
  ws.addRow(["Product", "Variation", "SKU", "Stock", "Failed Delivery", "Returned", "Lost", "Total Sellable", "Unit Price", "Total Price", "Sales/Day", "Coverage Days", "Stock Order"]).font = { bold: true };
  for (const x of rows) ws.addRow([x.product, x.variation, x.sku, x.stock, x.fd, x.cr, x.lost, x.sellable, x.unit == null ? null : Math.round(x.unit * 100) / 100, Math.round(x.value * 100) / 100, Math.round(x.perDay * 10) / 10, x.coverDays == null ? null : Math.round(x.coverDays), x.order ? "Yes" : "No"]);
  ws.columns.forEach((c, i) => { c.width = [28, 24, 26, 9, 14, 10, 14, 11, 12, 10, 14, 12][i]; });
  ws.views = [{ state: "frozen", ySplit: 1 }];
  const buf = await wb.xlsx.writeBuffer();
  return new Response(buf as ArrayBuffer, { headers: { "content-type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "content-disposition": `attachment; filename="Stock-Details-${r.asOf}.xlsx"` } });
}
