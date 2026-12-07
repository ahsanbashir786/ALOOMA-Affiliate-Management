import ExcelJS from "exceljs";
import { requireView } from "@/lib/auth";
import { filterOrder, loadAlternates, orderPlan } from "@/lib/inventory/load";
import { todayKL } from "@/lib/time";

export const dynamic = "force-dynamic";

/** Inventory Order as it is on the screen (as at today, same search), as an Excel file. */
export async function GET(req: Request) {
  await requireView("stock");
  const u = new URL(req.url), today = todayKL();
  const rows = filterOrder(await orderPlan(today), u.searchParams.get("iq") ?? "", await loadAlternates());
  const wb = new ExcelJS.Workbook(), ws = wb.addWorksheet("Inventory Order");
  ws.addRow(["Product", "Variation", "SKU", "Quantity"]).font = { bold: true };
  for (const x of rows) ws.addRow([x.product, x.variation, x.sku, x.qty]);
  ws.columns.forEach((c, i) => { c.width = [32, 24, 26, 10][i]; });
  ws.views = [{ state: "frozen", ySplit: 1 }];
  const buf = await wb.xlsx.writeBuffer();
  return new Response(buf as ArrayBuffer, { headers: { "content-type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "content-disposition": `attachment; filename="Inventory-Order-${today}.xlsx"` } });
}
