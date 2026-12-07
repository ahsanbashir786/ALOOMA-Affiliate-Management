import ExcelJS from "exceljs";
import { requireView } from "@/lib/auth";
import { filterOrder, loadAlternates, orderPlan } from "@/lib/inventory/load";
import { todayKL } from "@/lib/time";

export const dynamic = "force-dynamic";

const HEAD = ["Product group", "Product", "Size", "Color", "SKU", "Quantity", "Pcs / Bag", "Total Bags", "Pcs / CBM", "CBM", "Unit price (RMB)", "Total (RMB)"];

/**
 * Inventory Order as the order file: every SKU of the Inventory Order Format in the order of that file (0 when nothing is needed), then any SKU to order that is not in it. Same search as the screen, for the supplier. Pcs / Bag, Pcs / CBM and the unit price come from the
 * Inventory Order Format; a SKU that is not in it has those cells empty. Total Bags, CBM and Total are formulas, so changing a Quantity updates them.
 */
export async function GET(req: Request) {
  await requireView("stock_audit");
  const u = new URL(req.url), today = todayKL();
  const rows = filterOrder((await orderPlan(today)).all, u.searchParams.get("iq") ?? "", await loadAlternates());
  const wb = new ExcelJS.Workbook(), ws = wb.addWorksheet("Inventory Order");
  const hr = ws.addRow(HEAD); hr.font = { bold: true }; hr.alignment = { wrapText: true, vertical: "middle" };
  rows.forEach((x, i) => {
    const r = i + 2, f = x.format;
    const bags = f ? Math.ceil(x.qty / f.bag) : null;
    ws.addRow([
      f?.group ?? "", f?.product || x.product, f?.size ?? x.variation, f?.color ?? "", x.sku, x.qty,
      f ? f.bag : null,
      f ? { formula: `ROUNDUP(F${r}/G${r},0)`, result: bags! } : null,
      f ? f.cbm : null,
      f ? { formula: `F${r}/I${r}`, result: x.qty / f.cbm } : null,
      f ? f.price : null,
      f ? { formula: `F${r}*K${r}`, result: x.qty * f.price } : null,
    ]);
  });
  if (rows.length) {
    const last = rows.length + 1, t = ws.addRow(["Total", "", "", "", "", { formula: `SUM(F2:F${last})`, result: rows.reduce((a, x) => a + x.qty, 0) }, "", { formula: `SUM(H2:H${last})`, result: rows.reduce((a, x) => a + (x.format ? Math.ceil(x.qty / x.format.bag) : 0), 0) }, "", { formula: `SUM(J2:J${last})`, result: rows.reduce((a, x) => a + (x.format ? x.qty / x.format.cbm : 0), 0) }, "", { formula: `SUM(L2:L${last})`, result: rows.reduce((a, x) => a + (x.format ? x.qty * x.format.price : 0), 0) }]);
    t.font = { bold: true };
  }
  ws.getColumn(6).numFmt = "#,##0"; ws.getColumn(8).numFmt = "#,##0"; ws.getColumn(10).numFmt = "#,##0.00"; ws.getColumn(11).numFmt = "#,##0.00"; ws.getColumn(12).numFmt = "#,##0.00";
  ws.columns.forEach((c, i) => { c.width = [20, 28, 8, 12, 24, 10, 10, 11, 10, 9, 15, 14][i]; });
  ws.views = [{ state: "frozen", ySplit: 1 }];
  const buf = await wb.xlsx.writeBuffer();
  return new Response(buf as ArrayBuffer, { headers: { "content-type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "content-disposition": `attachment; filename="Inventory-Order-${today}.xlsx"` } });
}
