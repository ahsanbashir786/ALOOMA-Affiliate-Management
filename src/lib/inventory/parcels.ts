import "server-only";
import { sql } from "drizzle-orm";
import { db } from "@/db";
import { callApi, connectionInfo } from "@/lib/tiktok/client";
import { ShopeeApiError, shopeeCall, shopeeConnectionInfo } from "@/lib/shopee/client";
import { classifyShopee, classifyShopeeReturn, classifyTikTok, spBeforeShip, ttBeforeShip, type Verdict } from "./parcel-rules";

/**
 * Asks TikTok and Shopee what really happened to the parcel of each cancelled order, and to each Shopee customer return, and keeps the answer (inv_parcels).
 * Read-only towards the platforms. A few hundred orders per run (newest first); an answer that is final is never asked again, "in progress" is asked again after 3 hours.
 */
const q = async <T>(s: ReturnType<typeof sql>) => (await db.execute(s)) as unknown as T[];
const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));
let running = false;
export const parcelsRunning = () => running;

async function save(platform: string, order: string, ref: string, kind: "failed" | "return", v: Verdict) {
  await db.execute(sql`insert into inv_parcels (platform, order_id, ref, kind, outcome, back_at, last_step, checked_at)
    values (${platform}, ${order}, ${ref}, ${kind}, ${v.outcome}, ${v.backAt}::text::timestamptz, ${v.last.slice(0, 200)}, now())
    on conflict (platform, order_id, ref) do update set outcome = excluded.outcome, back_at = excluded.back_at, last_step = excluded.last_step, checked_at = now()`);
}

export type RefreshResult = { tiktok: number; shopee: number; left: number; note: string | null };

export async function refreshParcels(budgetMs = 45_000): Promise<RefreshResult> {
  if (running) return { tiktok: 0, shopee: 0, left: 0, note: "Already updating." };
  running = true;
  const t0 = Date.now(), out: RefreshResult = { tiktok: 0, shopee: 0, left: 0, note: null };
  const room = () => Date.now() - t0 < budgetMs;
  try {
    if ((await connectionInfo().catch(() => ({ connected: false }))).connected) {
      // First: cancelled before shipping (the courier never collected it) goes back to stock, decided from the order itself, 50 orders per question.
      const fresh = (await q<{ order_id: string }>(sql`
        select o.order_id from tt_orders o left join inv_parcels p on p.platform = 'tiktok' and p.order_id = o.order_id and p.ref = ''
        where upper(o.status) = 'CANCELLED' and coalesce(o.tracking_number, '') <> '' and p.order_id is null order by o.updated_at desc limit 1500`)).map((x) => x.order_id);
      for (let a = 0; a < fresh.length && room(); a += 50) {
        try {
          const r = await callApi<{ orders?: { id?: string; collection_time?: number }[] }>("/order/202309/orders", { method: "GET", query: { ids: fresh.slice(a, a + 50).join(",") } });
          for (const o of r.orders ?? []) if (o.id && ttBeforeShip(o)) { await save("tiktok", String(o.id), "", "failed", { outcome: "not_picked", backAt: null, last: "cancelled before the courier collected it" }); out.tiktok++; }
        } catch (e) { out.note = (e instanceof Error ? e.message : String(e)).slice(0, 160); }
        await pause(250);
      }
      const cand = (await q<{ order_id: string }>(sql`
        select o.order_id from tt_orders o left join inv_parcels p on p.platform = 'tiktok' and p.order_id = o.order_id and p.ref = ''
        where upper(o.status) = 'CANCELLED' and coalesce(o.tracking_number, '') <> '' and (p.order_id is null or (p.outcome = 'in_progress' and p.checked_at < now() - interval '3 hours'))
        order by (p.order_id is null) desc, o.updated_at desc limit 600`)).map((x) => x.order_id);
      let i = 0;
      await Promise.all([0, 1, 2].map(async () => {
        while (room() && i < cand.length) {
          const id = cand[i++];
          try {
            const r = await callApi<{ tracking?: { description?: string; update_time_millisecond?: number }[] }>(`/fulfillment/202309/orders/${id}/tracking`, { method: "GET" });
            await save("tiktok", id, "", "failed", classifyTikTok((r.tracking ?? []).map((t) => ({ description: t.description, ms: t.update_time_millisecond }))));
            out.tiktok++;
          } catch (e) { out.note = (e instanceof Error ? e.message : String(e)).slice(0, 160); }
          await pause(250);
        }
      }));
      out.left += Math.max(0, cand.length - i);
    }
    if ((await shopeeConnectionInfo().catch(() => ({ connected: false }))).connected) {
      // First: cancelled before shipping (no parcel collected yet) goes back to stock, decided from the order's own parcel list.
      const fresh = (await q<{ order_sn: string }>(sql`
        select o.order_sn from shopee_orders o left join inv_parcels p on p.platform = 'shopee' and p.order_id = o.order_sn and p.ref = ''
        where upper(o.status) in ('CANCELLED', 'IN_CANCEL') and p.order_id is null order by o.remote_updated_at desc limit 1500`)).map((x) => x.order_sn);
      for (let a = 0; a < fresh.length && room(); a += 50) {
        try {
          const r = await shopeeCall<{ order_list?: { order_sn?: string; package_list?: { logistics_status?: string }[] }[] }>("/api/v2/order/get_order_detail", { query: { order_sn_list: fresh.slice(a, a + 50).join(","), response_optional_fields: "package_list" } });
          for (const o of r.order_list ?? []) if (o.order_sn && spBeforeShip(o)) { await save("shopee", o.order_sn, "", "failed", { outcome: "not_picked", backAt: null, last: "cancelled before the parcel was collected" }); out.shopee++; }
        } catch (e) { out.note = (e instanceof Error ? e.message : String(e)).slice(0, 160); }
        await pause(250);
      }
      const cand = (await q<{ order_sn: string }>(sql`
        select o.order_sn from shopee_orders o left join inv_parcels p on p.platform = 'shopee' and p.order_id = o.order_sn and p.ref = ''
        where upper(o.status) in ('CANCELLED', 'IN_CANCEL') and (p.order_id is null or (p.outcome = 'in_progress' and p.checked_at < now() - interval '3 hours'))
        order by (p.order_id is null) desc, o.remote_updated_at desc limit 600`)).map((x) => x.order_sn);
      let i = 0;
      await Promise.all([0, 1, 2].map(async () => {
        while (room() && i < cand.length) {
          const sn = cand[i++];
          try {
            const r = await shopeeCall<{ logistics_status?: string; tracking_info?: { description?: string; update_time?: number; logistics_status?: string }[] }>("/api/v2/logistics/get_tracking_info", { query: { order_sn: sn } });
            await save("shopee", sn, "", "failed", classifyShopee(r.logistics_status, (r.tracking_info ?? []).map((t) => ({ description: t.description, status: t.logistics_status, sec: t.update_time }))));
            out.shopee++;
          } catch (e) {
            // "The order is not exist": no parcel was ever created, so it never left.
            if (e instanceof ShopeeApiError && /not exist/i.test(e.message)) { await save("shopee", sn, "", "failed", { outcome: "not_picked", backAt: null, last: "no parcel was created" }); out.shopee++; }
            else out.note = (e instanceof Error ? e.message : String(e)).slice(0, 160);
          }
          await pause(250);
        }
      }));
      out.left += Math.max(0, cand.length - i);
      // Orders still open or completed can also have a parcel the courier lost (Shopee keeps them COMPLETED). Checked after everything else, only when time is left; only "lost" is kept.
      const open = (await q<{ order_sn: string }>(sql`
        select o.order_sn from shopee_orders o left join inv_parcels p on p.platform = 'shopee' and p.order_id = o.order_sn and p.ref = ''
        where upper(o.status) in ('SHIPPED', 'TO_CONFIRM_RECEIVE', 'COMPLETED') and p.order_id is null and o.created_at < now() - interval '5 days'
        order by o.created_at desc limit 400`)).map((x) => x.order_sn);
      let j = 0;
      await Promise.all([0, 1, 2].map(async () => {
        while (room() && j < open.length) {
          const sn = open[j++];
          try {
            const r = await shopeeCall<{ logistics_status?: string; tracking_info?: { description?: string; update_time?: number; logistics_status?: string }[] }>("/api/v2/logistics/get_tracking_info", { query: { order_sn: sn } });
            const v = classifyShopee(r.logistics_status, (r.tracking_info ?? []).map((t) => ({ description: t.description, status: t.logistics_status, sec: t.update_time })));
            await save("shopee", sn, "", "failed", v.outcome === "lost" ? v : { outcome: "none", backAt: null, last: v.last });
            out.shopee++;
          } catch (e) {
            if (e instanceof ShopeeApiError && /not exist/i.test(e.message)) await save("shopee", sn, "", "failed", { outcome: "none", backAt: null, last: "no parcel" });
            else out.note = (e instanceof Error ? e.message : String(e)).slice(0, 160);
          }
          await pause(250);
        }
      }));
      out.left += Math.max(0, open.length - j);
      // Customer returns: the return parcel's own status.
      const rc = (await q<{ return_sn: string; order_sn: string }>(sql`
        select r.return_sn, r.order_sn from shopee_returns r left join inv_parcels p on p.platform = 'shopee' and p.order_id = r.order_sn and p.ref = r.return_sn
        where upper(coalesce(r.status, '')) not in ('CANCELLED', 'REJECTED') and (p.order_id is null or (p.outcome = 'in_progress' and p.checked_at < now() - interval '3 hours'))
        order by (p.order_id is null) desc, r.remote_updated_at desc nulls last limit 600`));
      let k = 0;
      await Promise.all([0, 1, 2].map(async () => {
        while (room() && k < rc.length) {
          const x = rc[k++];
          try {
            const d = await shopeeCall<{ status?: string; logistics_status?: string; reverse_logistics_status?: string; update_time?: number }>("/api/v2/returns/get_return_detail", { query: { return_sn: x.return_sn } });
            await save("shopee", x.order_sn, x.return_sn, "return", classifyShopeeReturn(d));
            out.shopee++;
          } catch (e) { out.note = (e instanceof Error ? e.message : String(e)).slice(0, 160); }
          await pause(250);
        }
      }));
      out.left += Math.max(0, rc.length - k);
    }
  } finally { running = false; }
  return out;
}

/** For Data Sync: when the parcel status was last asked, and how many cancelled orders and returns still wait for it. */
export async function parcelSyncInfo() {
  const [a] = await q<{ last: string | null; tt: number; sp: number; ret: number }>(sql`
    select (select max(checked_at)::text from inv_parcels) as last,
      (select count(*)::int from tt_orders o left join inv_parcels p on p.platform = 'tiktok' and p.order_id = o.order_id and p.ref = '' where upper(o.status) = 'CANCELLED' and coalesce(o.tracking_number, '') <> '' and p.order_id is null) as tt,
      (select count(*)::int from shopee_orders o left join inv_parcels p on p.platform = 'shopee' and p.order_id = o.order_sn and p.ref = '' where upper(o.status) in ('CANCELLED', 'IN_CANCEL') and p.order_id is null) as sp,
      (select count(*)::int from shopee_returns r left join inv_parcels p on p.platform = 'shopee' and p.order_id = r.order_sn and p.ref = r.return_sn where upper(coalesce(r.status, '')) not in ('CANCELLED', 'REJECTED') and p.order_id is null) as ret`);
  return { last: a?.last ?? null, tiktok: a?.tt ?? 0, shopee: a?.sp ?? 0, returns: a?.ret ?? 0 };
}
