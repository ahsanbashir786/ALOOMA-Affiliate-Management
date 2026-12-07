"use server";

import { revalidatePath } from "next/cache";
import { sql } from "drizzle-orm";
import { db } from "@/db";
import { requirePermission } from "@/lib/auth";
import { parseInbound } from "@/lib/inventory/parse";

export type UploadResult = { ok: true; file: string; rows: number; orders: number[]; replaced: number; skipped: { row: number; why: string }[]; pieces: number } | { error: string };

/** Upload purchases: one row per SKU per purchase order. An order number that is already saved is replaced by the rows in the file (so the same file can be uploaded again safely). */
export async function uploadInbound(fd: FormData): Promise<UploadResult> {
  const user = await requirePermission("stock");
  const f = fd.get("file");
  if (!(f instanceof File) || f.size === 0) return { error: "Choose the Excel file first." };
  if (f.size > 8 * 1024 * 1024) return { error: "The file is too large (8 MB at most)." };
  const p = await parseInbound(Buffer.from(await f.arrayBuffer()));
  if (p.error) return { error: p.error };
  if (!p.rows.length) return { error: "No usable rows in the file." };
  const orders = [...new Set(p.rows.map((r) => r.orderNo))].sort((a, b) => a - b);
  const replaced = await db.transaction(async (tx) => {
    const del = (await tx.execute(sql`delete from inv_inbound where order_no in (${sql.join(orders.map((o) => sql`${o}`), sql`, `)}) returning id`)) as unknown as unknown[];
    for (let i = 0; i < p.rows.length; i += 500) {
      const chunk = p.rows.slice(i, i + 500);
      await tx.execute(sql`insert into inv_inbound (order_no, inbound_date, product, variation, sku, qty, unit_cost, uploaded_by)
        select x.o, x.d::date, x.p, x.v, x.s, x.q, x.c, ${user.id}::uuid from jsonb_to_recordset(${JSON.stringify(chunk.map((r) => ({ o: r.orderNo, d: r.day, p: r.product, v: r.variation, s: r.sku, q: r.qty, c: r.unitCost })))}::jsonb) as x(o int, d text, p text, v text, s text, q int, c numeric)`);
    }
    await tx.execute(sql`insert into inv_uploads (file_name, row_count, order_nos, skipped, uploaded_by) values (${f.name.slice(0, 200)}, ${p.rows.length}, ${`{${orders.join(",")}}`}::int[], ${p.skipped.length}, ${user.id}::uuid)`);
    return del.length;
  });
  revalidatePath("/inventory", "layout");
  return { ok: true, file: f.name, rows: p.rows.length, orders, replaced, skipped: p.skipped, pieces: p.rows.reduce((a, r) => a + r.qty, 0) };
}
