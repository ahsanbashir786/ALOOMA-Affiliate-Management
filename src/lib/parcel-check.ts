import "server-only";
import { sql } from "drizzle-orm";
import { db } from "@/db";
import { callApi } from "@/lib/tiktok/client";
import { shopeeCall } from "@/lib/shopee/client";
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

export async function tiktokParcelCheck(ids: string[] = []): Promise<Step[]> {
  const steps: Step[] = [];
  const failed = ids.length ? ids : (await q<{ order_id: string }>(sql`select order_id from tt_orders where upper(status) = 'CANCELLED' and coalesce(tracking_number, '') <> '' order by updated_at desc limit 6`)).map((x) => x.order_id);
  const rets = (await q<{ return_id: string }>(sql`select return_id from tt_returns where return_id is not null order by updated_at desc limit 5`)).map((x) => x.return_id);
  let pkgs: string[] = [];
  await step(steps, "Failed delivery: order detail (order status, parcel status of each item)", async () => {
    const r = await callApi<{ orders?: Record<string, unknown>[] }>("/order/202309/orders", { method: "GET", query: { ids: failed.join(",") } });
    pkgs = (r.orders ?? []).flatMap((o) => (Array.isArray(o.packages) ? (o.packages as { id?: string }[]).map((p) => String(p.id ?? "")) : [])).filter(Boolean).slice(0, 3);
    return r.orders ?? [];
  });
  for (const p of pkgs.slice(0, 2)) await step(steps, "Failed delivery: package detail", () => callApi(`/fulfillment/202309/packages/${p}`, { method: "GET" }));
  for (const o of failed.slice(0, 3)) await step(steps, "Failed delivery: tracking steps of the courier", () => callApi(`/fulfillment/202309/orders/${o}/tracking`, { method: "GET" }));
  await step(steps, ids.length ? "Returns of the order IDs you typed (type, status, return parcel)" : "Customer returns: return list (type, status, return parcel)", async () => (await callApi<{ return_orders?: unknown[]; returns?: unknown[] }>("/return_refund/202309/returns/search", { method: "POST", query: { page_size: "10" }, body: ids.length ? { order_ids: ids } : {} })));
  if (rets[0]) await step(steps, "Customer returns: records of one return", () => callApi(`/return_refund/202309/returns/${rets[0]}/records`, { method: "GET" }));
  return steps;
}

export async function shopeeParcelCheck(ids: string[] = []): Promise<Step[]> {
  const steps: Step[] = [];
  const now = Math.floor(Date.now() / 1000);
  const failed = ids.length ? ids : (await q<{ order_sn: string }>(sql`select order_sn from shopee_orders where upper(status) in ('CANCELLED', 'IN_CANCEL') order by remote_updated_at desc limit 5`)).map((x) => x.order_sn);
  let rsn: string | null = null;
  await step(steps, "Failed delivery: order detail (order status, parcel status)", () => shopeeCall("/api/v2/order/get_order_detail", { query: { order_sn_list: failed.join(","), response_optional_fields: "cancel_reason,package_list" } }));
  for (const o of failed.slice(0, 3)) await step(steps, "Failed delivery: tracking steps of the courier", () => shopeeCall("/api/v2/logistics/get_tracking_info", { query: { order_sn: o } }));
  await step(steps, "Returns and failed deliveries: return list (status, reason, return parcel)", async () => {
    const r = await shopeeCall<{ return?: { return_sn?: string }[] }>("/api/v2/returns/get_return_list", { query: { update_time_from: now - 14 * 86400, update_time_to: now, page_size: 30, page_no: 0 } });
    rsn = r.return?.[0]?.return_sn ?? null; return r.return ?? [];
  });
  if (rsn) await step(steps, "Returns: detail of one return (return parcel status)", () => shopeeCall("/api/v2/returns/get_return_detail", { query: { return_sn: rsn } }));
  return steps;
}
