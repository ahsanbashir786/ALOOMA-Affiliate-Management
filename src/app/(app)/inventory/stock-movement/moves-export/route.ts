import { LIFETIME_FROM } from "@/lib/range";
import ExcelJS from "exceljs";
import { PassThrough, Readable } from "node:stream";
import { requireView } from "@/lib/auth";
import { inboundLines } from "@/lib/inventory/inbound-label";
import { filterMoves, loadAlternates, movementRows } from "@/lib/inventory/load";
import { todayKL } from "@/lib/time";

export const dynamic = "force-dynamic";

/** The Stock Movement table as it is on the screen (same dates and search), as an Excel file. */
export async function GET(req: Request) {
  await requireView("stock_audit");
  const u = new URL(req.url), today = todayKL();
  const to = u.searchParams.get("to") || today, from = u.searchParams.get("from") || LIFETIME_FROM;
  const rows = filterMoves(await movementRows(from, to, today), u.searchParams.get("mq") ?? "", await loadAlternates());
  // Streamed: every row is written as it is made, so a very long list (a whole shop, all time) never has to sit in memory as one workbook.
  const out = new PassThrough();
  const wb = new ExcelJS.stream.xlsx.WorkbookWriter({ stream: out, useStyles: true, useSharedStrings: false });
  const ws = wb.addWorksheet("Stock Movement", { views: [{ state: "frozen", ySplit: 1 }] });
  ws.columns = [12, 26, 14, 26, 30, 22, 26, 8, 11, 34, 14, 20, 14].map((width) => ({ width }));
  const hd = ws.addRow(["Date", "Type", "Platform", "Order No", "Product", "Variation", "SKU", "Qty", "Stock", "Inbound Date", "Closing Stock", "Order Status", "Order Type"]);
  hd.font = { bold: true }; hd.commit();
  void (async () => {
    try {
      for (const x of rows) ws.addRow([x.day, x.type, x.platform, x.order, x.product, x.variation, x.sku, x.qty, x.effect === "In" ? "In" : x.effect === "Out" ? "Out" : "No Change", x.type === "Purchase" ? "" : inboundLines(x.from).map((s, _k, all) => `${s.expected ? (s.date ? `Expected ${s.date}` : "") : (s.date ?? "")}${s.order != null ? `${s.date ? " " : ""}(Purchase Order ${s.order})` : ""}${all.length > 1 ? ` x${s.qty}` : ""}`).join("; "), x.closing, x.status, x.pre ? "Pre-Order" : "Normal Order"]).commit();
      await ws.commit(); await wb.commit();
    } catch (e) { out.destroy(e as Error); }
  })();
  return new Response(Readable.toWeb(out) as ReadableStream, { headers: { "content-type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "content-disposition": `attachment; filename="Stock-Movement-${to}.xlsx"` } });
}
