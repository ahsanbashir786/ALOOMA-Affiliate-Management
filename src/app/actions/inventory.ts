"use server";

import { revalidatePath } from "next/cache";
import { sql } from "drizzle-orm";
import { db } from "@/db";
import { requirePermission } from "@/lib/auth";
import { parseInbound } from "@/lib/inventory/parse";
import { parseBundles } from "@/lib/inventory/bundles";
import { parseAlternates } from "@/lib/inventory/alternates";
import { parseOrderFormat } from "@/lib/inventory/order-format";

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

export type BundleResult = { ok: true; file: string; sets: number; rows: number; sheets: number; skipped: { sheet: string; row: number; why: string }[] } | { error: string };

/** Upload bundles: every set in the file is replaced by the file's version of it (others stay), so files can come one by one. */
export async function uploadBundles(fd: FormData): Promise<BundleResult> {
  const user = await requirePermission("stock");
  const f = fd.get("file");
  if (!(f instanceof File) || f.size === 0) return { error: "Choose the Excel file first." };
  if (f.size > 8 * 1024 * 1024) return { error: "The file is too large (8 MB at most)." };
  const p = await parseBundles(Buffer.from(await f.arrayBuffer()));
  if (p.error) return { error: p.error };
  if (!p.rows.length) return { error: "No sets found in the file." };
  const sets = [...new Set(p.rows.map((r) => r.setSku))];
  await db.transaction(async (tx) => {
    await tx.execute(sql`delete from inv_bundles where set_sku in (select jsonb_array_elements_text(${JSON.stringify(sets)}::jsonb))`);
    await tx.execute(sql`insert into inv_bundles (set_sku, part_sku, qty, set_name, variation)
      select x.s, x.p, x.q, x.n, x.v from jsonb_to_recordset(${JSON.stringify(p.rows.map((r) => ({ s: r.setSku, p: r.part, q: r.qty, n: r.setName, v: r.variation })))}::jsonb) as x(s text, p text, q int, n text, v text)`);
    await tx.execute(sql`insert into inv_bundle_uploads (file_name, set_count, row_count, uploaded_by) values (${f.name.slice(0, 200)}, ${sets.length}, ${p.rows.length}, ${user.id}::uuid)`);
  });
  revalidatePath("/inventory", "layout");
  return { ok: true, file: f.name, sets: sets.length, rows: p.rows.length, sheets: p.sheets, skipped: p.skipped };
}

export type AltResult = { ok: true; file: string; count: number; builtIn: number; skipped: { sheet: string; row: number; why: string }[] } | { error: string };

/** Upload alternate SKUs: every alternate in the file is saved (or replaced); the others stay, so files can come one by one. */
export async function uploadAlternates(fd: FormData): Promise<AltResult> {
  const user = await requirePermission("stock");
  const f = fd.get("file");
  if (!(f instanceof File) || f.size === 0) return { error: "Choose the Excel file first." };
  if (f.size > 8 * 1024 * 1024) return { error: "The file is too large (8 MB at most)." };
  const p = await parseAlternates(Buffer.from(await f.arrayBuffer()));
  if (p.error) return { error: p.error };
  if (!p.rows.length) return { error: p.builtIn ? `Nothing to save: the ${p.builtIn} Alternate SKUs in this file start with FBS- or SH-, which are already read as the Parent SKU.` : "No alternate SKUs in the file (the Alternate SKU columns are empty)." };
  await db.transaction(async (tx) => {
    const j = JSON.stringify(p.rows.map((r) => ({ a: r.alt, p: r.parent, n: r.name })));
    await tx.execute(sql`delete from inv_alternates where alt_sku in (select x.a from jsonb_to_recordset(${j}::jsonb) as x(a text, p text, n text))`);
    await tx.execute(sql`insert into inv_alternates (alt_sku, parent_sku, name) select x.a, x.p, x.n from jsonb_to_recordset(${j}::jsonb) as x(a text, p text, n text)`);
    await tx.execute(sql`insert into inv_alt_uploads (file_name, row_count, uploaded_by) values (${f.name.slice(0, 200)}, ${p.rows.length}, ${user.id}::uuid)`);
  });
  revalidatePath("/inventory", "layout");
  return { ok: true, file: f.name, count: p.rows.length, builtIn: p.builtIn, skipped: p.skipped };
}

export type FormatResult = { ok: true; file: string; count: number; skipped: { sheet: string; row: number; why: string }[] } | { error: string };

/** Upload the Inventory Order Format: every SKU in the file is saved (or replaced); the other SKUs stay, so the file can be sent again with only the changes. */
export async function uploadOrderFormat(fd: FormData): Promise<FormatResult> {
  const user = await requirePermission("stock");
  const f = fd.get("file");
  if (!(f instanceof File) || f.size === 0) return { error: "Choose the Excel file first." };
  if (f.size > 8 * 1024 * 1024) return { error: "The file is too large (8 MB at most)." };
  const p = await parseOrderFormat(Buffer.from(await f.arrayBuffer()));
  if (p.error) return { error: p.error };
  if (!p.rows.length) return { error: "No usable SKU rows in the file." };
  await db.transaction(async (tx) => {
    // the file's order is kept: a new SKU goes after the SKUs already saved, a SKU already saved keeps its place
    const base = Number(((await tx.execute(sql`select coalesce(max(seq), 0)::int m from inv_order_format`)) as unknown as { m: number }[])[0]?.m ?? 0);
    const j = JSON.stringify(p.rows.map((r, i) => ({ s: r.sku, g: r.group, p: r.product, z: r.size, c: r.color, b: r.bag, m: r.cbm, u: r.price, q: base + i + 1 })));
    await tx.execute(sql`insert into inv_order_format (sku, product_group, product, size, color, pcs_per_bag, pcs_per_cbm, unit_price, seq, uploaded_by)
      select x.s, x.g, x.p, x.z, x.c, x.b, x.m, x.u, x.q, ${user.id}::uuid from jsonb_to_recordset(${j}::jsonb) as x(s text, g text, p text, z text, c text, b int, m numeric, u numeric, q int)
      on conflict (sku) do update set product_group = excluded.product_group, product = excluded.product, size = excluded.size, color = excluded.color,
        pcs_per_bag = excluded.pcs_per_bag, pcs_per_cbm = excluded.pcs_per_cbm, unit_price = excluded.unit_price, uploaded_at = now(), uploaded_by = excluded.uploaded_by`);
    await tx.execute(sql`insert into inv_order_format_uploads (file_name, row_count, uploaded_by) values (${f.name.slice(0, 200)}, ${p.rows.length}, ${user.id}::uuid)`);
  });
  revalidatePath("/inventory", "layout");
  return { ok: true, file: f.name, count: p.rows.length, skipped: p.skipped };
}
