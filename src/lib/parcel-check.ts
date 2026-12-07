import "server-only";
import { sql } from "drizzle-orm";
import { db } from "@/db";
import { callApi } from "@/lib/tiktok/client";
import { shopeeCall } from "@/lib/shopee/client";
import { spBeforeShip, ttBeforeShip } from "@/lib/inventory/parcel-rules";
import { keysOf, lastEvent, wordList, wordsOf } from "@/lib/parcel-words";

/**
 * A read-only look at what TikTok and Shopee tell us about failed deliveries, customer returns and their parcel (transit) status.
 * It asks for a handful of real cases and reports, for each question: did the platform answer, which fields came back, and the status words in them.
 * Nothing is saved. Names, addresses, phone numbers and tracking numbers are never shown.
 */
export type Step = { name: string; ok: boolean; message: string; fields: string[]; words: { key: string; values: string[] }[]; last: string | null };

const text = (e: unknown) => (e instanceof Error ? e.message.replace(/^TikTok said no \(\d+\): /, "").slice(0, 240) : String(e));
const q = async <T>(s: ReturnType<typeof sql>) => (await db.execute(s)) as unknown as T[];
const pause = () => new Promise((r) => setTimeout(r, 400));

async function step(steps: Step[], name: string, fn: () => Promise<unknown>) {
  await pause();
  try { const r = await fn(); steps.push({ name, ok: true, message: "Answered", fields: keysOf(r), words: wordList(wordsOf(r)), last: lastEvent(r) }); }
  catch (e) { steps.push({ name, ok: false, message: text(e), fields: [], words: [], last: null }); }
}

/** Asks the same question about many orders and counts the answers (so rare cases show up). */
async function scan(steps: Step[], name: string, items: string[], ask: (x: string) => Promise<string[]>) {
  const counts = new Map<string, Map<string, number>>(); let ok = 0, bad = 0, lastErr = "";
  for (const it of items) {
    await pause();
    try { for (const line of await ask(it)) { const [k, ...r] = line.split("="); const m = counts.get(k) ?? counts.set(k, new Map()).get(k)!; m.set(r.join("="), (m.get(r.join("=")) ?? 0) + 1); } ok++; }
    catch (e) { bad++; lastErr = text(e); }
  }
  steps.push({ name: `${name} (${items.length} orders asked)`, ok: ok > 0 || items.length === 0, message: ok ? "Answered" : items.length ? lastErr : "No such orders in the system yet", fields: [], words: wordList(counts), last: bad ? `${bad} of ${items.length} could not be read: ${lastErr}` : null });
}
const gist = (t: string) => t.replace(/\b(in|at|to)\s+[A-Z][\w' -]+[.!]?$/u, "$1 …").replace(/[0-9]+/g, "#").slice(0, 120);

export async function tiktokParcelCheck(ids: string[] = []): Promise<Step[]> {
  const steps: Step[] = [];
  const failed = ids.length ? ids : (await q<{ order_id: string }>(sql`select order_id from tt_orders where upper(status) = 'CANCELLED' and coalesce(tracking_number, '') <> '' order by updated_at desc limit 6`)).map((x) => x.order_id);
  const rets = (await q<{ return_id: string }>(sql`select return_id from tt_returns where return_id is not null order by updated_at desc limit 5`)).map((x) => x.return_id);
  if (!ids.length) {
    const cand = (await q<{ order_id: string }>(sql`select order_id from tt_orders where upper(status) = 'CANCELLED' and coalesce(tracking_number, '') <> '' order by updated_at desc limit 25`)).map((x) => x.order_id);
    await scan(steps, "Failed delivery scan: the courier's newest step on recent cancelled orders that had a tracking number", cand, async (o) => {
      const r = await callApi<{ tracking?: { description?: string; update_time_millisecond?: number }[] }>(`/fulfillment/202309/orders/${o}/tracking`, { method: "GET" });
      const ev = [...(r.tracking ?? [])].sort((a, b) => Number(b.update_time_millisecond ?? 0) - Number(a.update_time_millisecond ?? 0));
      return [`newest step=${gist(ev[0]?.description ?? "(no steps)")}`, `any step says returned=${ev.some((e) => /return/i.test(e.description ?? "")) ? "yes" : "no"}`, ...[...new Set(ev.map((e) => gist(e.description ?? "")))].map((g) => `every step seen=${g}`)];
    });
  }
  let pkgs: string[] = [];
  await step(steps, "Failed delivery: order detail (order status, parcel status of each item)", async () => {
    const r = await callApi<{ orders?: Record<string, unknown>[] }>("/order/202309/orders", { method: "GET", query: { ids: failed.join(",") } });
    steps.push({ name: "Cancelled before shipping? (what Stock Audit decides)", ok: true, message: "", fields: [], words: [], last: (r.orders ?? []).map((o) => `${String(o.id)}: ${ttBeforeShip(o as { collection_time?: number }) ? "NOT collected by the courier, goes back to stock" : "collected by the courier, courier steps decide"}`).join("  →  ") || null });
    pkgs = (r.orders ?? []).flatMap((o) => (Array.isArray(o.packages) ? (o.packages as { id?: string }[]).map((p) => String(p.id ?? "")) : [])).filter(Boolean).slice(0, 3);
    return r.orders ?? [];
  });
  for (const p of pkgs.slice(0, 2)) await step(steps, "Failed delivery: package detail", () => callApi(`/fulfillment/202309/packages/${p}`, { method: "GET" }));
  for (const o of failed.slice(0, 3)) await step(steps, "Failed delivery: tracking steps of the courier", () => callApi(`/fulfillment/202309/orders/${o}/tracking`, { method: "GET" }));
  const retOrders = ids.length ? ids : (await q<{ order_id: string }>(sql`select order_id from tt_returns where order_id is not null and upper(coalesce(return_type, '')) like '%RETURN%' order by updated_at desc limit 6`)).map((x) => x.order_id);
  await step(steps, ids.length || retOrders.length ? "Returns of these orders: with parcel (type, status, return parcel)" : "Customer returns: return list (type, status, return parcel)", async () => { const r = await callApi<{ return_orders?: unknown[]; returns?: unknown[] }>("/return_refund/202309/returns/search", { method: "POST", query: { page_size: "10" }, body: retOrders.length ? { order_ids: retOrders } : {} }); return r.return_orders ?? r.returns ?? []; });
  if (rets[0]) await step(steps, "Customer returns: records of one return", () => callApi(`/return_refund/202309/returns/${rets[0]}/records`, { method: "GET" }));
  return steps;
}

export async function shopeeParcelCheck(ids: string[] = []): Promise<Step[]> {
  const steps: Step[] = [];
  const now = Math.floor(Date.now() / 1000);
  const failed = ids.length ? ids : (await q<{ order_sn: string }>(sql`select order_sn from shopee_orders where upper(status) in ('CANCELLED', 'IN_CANCEL') order by remote_updated_at desc limit 5`)).map((x) => x.order_sn);
  let rsn: string | null = null;
  if (!ids.length) {
    // Cancelled orders that Shopee charged return shipping for: the most likely failed deliveries.
    const cand = (await q<{ order_sn: string }>(sql`select o.order_sn from shopee_orders o join shopee_escrow e on e.order_sn = o.order_sn where upper(o.status) in ('CANCELLED', 'IN_CANCEL') and coalesce(e.reverse_shipping_fee, 0) <> 0 order by o.remote_updated_at desc limit 20`)).map((x) => x.order_sn);
    await scan(steps, "Failed delivery scan: parcel status and newest courier step of cancelled orders that were charged return shipping", cand, async (o) => {
      const r = await shopeeCall<{ logistics_status?: string; tracking_info?: { description?: string; update_time?: number }[] }>("/api/v2/logistics/get_tracking_info", { query: { order_sn: o } });
      const ev = [...(r.tracking_info ?? [])].sort((a, b) => Number(b.update_time ?? 0) - Number(a.update_time ?? 0));
      return [`logistics_status=${r.logistics_status ?? "(none)"}`, `newest step=${gist(ev[0]?.description ?? "(no steps)")}`];
    });
  }
  if (ids.length) {
    // Typed IDs can be orders or return request IDs: ask for the returns of each as an order, and as a return request.
    for (const id of ids) {
      await step(steps, `Returns of order ${id}: status, reason, return parcel`, async () => (await shopeeCall<{ return?: unknown[] }>("/api/v2/returns/get_return_list", { query: { order_sn: id, page_size: 20, page_no: 0 } })).return ?? []);
      await step(steps, `Return request ${id}: detail (return parcel status)`, () => shopeeCall("/api/v2/returns/get_return_detail", { query: { return_sn: id } }));
    }
  }
  await step(steps, "Failed delivery: order detail (order status, parcel status)", async () => {
    const r = await shopeeCall<{ order_list?: { order_sn?: string; package_list?: { logistics_status?: string }[] }[] }>("/api/v2/order/get_order_detail", { query: { order_sn_list: failed.join(","), response_optional_fields: "cancel_reason,package_list" } });
    steps.push({ name: "Cancelled before shipping? (what Stock Audit decides)", ok: true, message: "", fields: [], words: [], last: (r.order_list ?? []).map((o) => `${o.order_sn}: ${spBeforeShip(o) ? "NOT collected yet, goes back to stock" : "parcel moved (" + (o.package_list ?? []).map((p) => p.logistics_status).join("/") + "), courier steps decide"}`).join("  →  ") || null });
    return r;
  });
  for (const o of failed.slice(0, 3)) await step(steps, "Failed delivery: tracking steps of the courier", () => shopeeCall("/api/v2/logistics/get_tracking_info", { query: { order_sn: o } }));
  await step(steps, "Returns and failed deliveries: return list (status, reason, return parcel)", async () => {
    const r = await shopeeCall<{ return?: { return_sn?: string }[] }>("/api/v2/returns/get_return_list", { query: { update_time_from: now - 14 * 86400, update_time_to: now, page_size: 30, page_no: 0 } });
    rsn = r.return?.[0]?.return_sn ?? null; return r.return ?? [];
  });
  if (rsn) await step(steps, "Returns: detail of one return (return parcel status)", () => shopeeCall("/api/v2/returns/get_return_detail", { query: { return_sn: rsn } }));
  return steps;
}
