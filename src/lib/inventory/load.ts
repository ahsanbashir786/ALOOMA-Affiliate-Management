import "server-only";
import { sql } from "drizzle-orm";
import { db } from "@/db";
import { dayKL, addDaysISO, daysBetweenISO } from "@/lib/time";
import { LIFETIME_FROM } from "@/lib/range";
import { planSku, MAX_DAYS } from "./order";
import { measureUplift, peakFactors, type Uplift } from "./peaks";
import { cover, stockOf, traceSku, type Inbound, type Move, type SaleCost, type Source, type TransitIn } from "./fifo";
import { expandSku, resolveSku, type Alternates, type Bundles } from "./sku";

/**
 * Stock Movement: what is on the shelf, from the purchase file (inbound) and every TikTok and Shopee order.
 *
 * When an order takes stock out (the rules, in one place):
 *  - SKUs: FBS- and SH- at the start of a SKU are dropped (FBS-QUILT-C-WH is QUILT-C-WH). A bundle SKU takes each of its parts out (WP-PP-WH-2PCS = 2 x WP-PP-WH); its returns put each part back.
 *  - TikTok: any order except UNPAID / ON_HOLD, from the day it is created (one line = one piece). Shopee: any order except UNPAID, from the day it is created.
 *  - Cancelled before it shipped (TikTok: no tracking number): out on the day created, back to Stock on the day it was cancelled.
 *  - Failed delivery: TikTok says "returned to the seller" in the courier steps; Shopee says RETURNED. Only then is it back, as Failed Delivery, on that step's day. Lost parcels never come back; a parcel the courier never took goes back to normal Stock; one still moving waits.
 *  - Customer return: TikTok return completed (Return and refund); Shopee return parcel delivered (LOGISTICS_DELIVERY_DONE) and not cancelled. Back as Returned. A refund-only return puts nothing back. An order already back as a failed delivery is not returned again.
 */
export type Row = { sku: string; product: string; variation: string; stock: number; fd: number; cr: number; sellable: number; unit: number | null; value: number; fdValue: number; crValue: number; lost: number; lostValue: number; rec: { bought: number; sold: number; restock: number }; /** pieces on the way (Inventory In Transit); they count in Coverage Days and Stock Order, not in the stock */ inTransit: number; perDay: number; coverDays: number | null; order: boolean; short: number };
export type Report = {
  asOf: string; window: { from: string; to: string }; windowDays: number; rows: Row[];
  totals: { sellable: number; fd: number; cr: number; lost: number; value: number; fdValue: number; crValue: number; lostValue: number };
  check: {
    firstInbound: string | null; lastInbound: string | null; inboundRows: number; inboundOrders: number; lastUpload: { at: string; name: string | null; rows: number; skipped: number } | null;
    firstTikTok: string | null; firstShopee: string | null; lastOrderDay: string | null;
    units: { sold: number; cancelledBack: number; failedBack: number; returnedBack: number };
    unknown: { sku: string; units: number }[]; notYetStocked: number;
    /** The real status words in the synced orders and returns, so the rules can be checked against them. */
    statuses: { label: string; items: { k: string; n: number }[] }[];
    /** What the platforms said about parcels: failed deliveries (cancelled orders that had a parcel) and customer returns. */
    parcels: { rows: { label: string; n: number }[]; waitingPieces: number; waitingTop: { sku: string; n: number }[]; lastCheck: string | null };
    alternates: number;
    bundles: { sets: number; lines: number; lastUpload: { at: string; name: string | null; sets: number } | null };
  };
};

const NOT_OUT_TT = new Set(["UNPAID", "ON_HOLD", "PENDING_PAYMENT"]);
const NOT_OUT_SP = new Set(["UNPAID", "PENDING_PAYMENT"]);
const q = async <T>(s: ReturnType<typeof sql>) => (await db.execute(s)) as unknown as T[];
const has = (v: unknown) => !!String(v ?? "").trim();
type J = { seller_sku?: string; sku?: string; qty?: number; quantity?: number; sku_type?: string };
const json = (v: unknown): J[] => { try { const x = typeof v === "string" ? JSON.parse(v) : v; return Array.isArray(x) ? x : []; } catch { return []; } };

export async function loadBundles(): Promise<Bundles> {
  const r = await q<{ set_sku: string; part_sku: string; qty: number }>(sql`select set_sku, part_sku, qty from inv_bundles`);
  const m: Bundles = new Map();
  for (const x of r) (m.get(x.set_sku) ?? m.set(x.set_sku, []).get(x.set_sku)!).push({ part: x.part_sku, qty: Number(x.qty) });
  return m;
}

export async function loadAlternates(): Promise<Alternates> {
  const r = await q<{ alt_sku: string; parent_sku: string }>(sql`select alt_sku, parent_sku from inv_alternates`);
  return new Map(r.map((x) => [x.alt_sku, x.parent_sku]));
}

type Parcel = { outcome: string; backAt: string | null };
export async function loadParcels(): Promise<Map<string, Parcel>> {
  const r = await q<{ platform: string; order_id: string; ref: string; outcome: string; back_at: string | null }>(sql`select platform, order_id, ref, outcome, back_at::text as back_at from inv_parcels`);
  return new Map(r.map((x) => [`${x.platform}|${x.order_id}|${x.ref}`, { outcome: x.outcome, backAt: x.back_at }]));
}

export async function loadMoves(bundles: Bundles, alts: Alternates, seen: { bundleLines: number; waiting?: number; waitBy?: Map<string, number> }, parcels: Map<string, Parcel> = new Map()): Promise<{ moves: Move[]; firstTikTok: string | null; firstShopee: string | null; lastOrderDay: string | null }> {
  const put = (m: Map<string, number>, raw: unknown, n: number) => { for (const e of expandSku(raw, n, bundles, alts)) { m.set(e.sku, (m.get(e.sku) ?? 0) + e.qty); if (e.bundle) seen.bundleLines++; } };
  const moves: Move[] = [];
  let firstTikTok: string | null = null, firstShopee: string | null = null, lastOrderDay: string | null = null;
  const note = (d: string, shopee: boolean) => { if (shopee) { if (!firstShopee || d < firstShopee) firstShopee = d; } else if (!firstTikTok || d < firstTikTok) firstTikTok = d; if (!lastOrderDay || d > lastOrderDay) lastOrderDay = d; };
  const failed = new Set<string>();
  const ms = (x: unknown) => { const t = x ? new Date(x as string).getTime() : NaN; return Number.isFinite(t) ? t : 0; };

  const tt = await q<{ order_id: string; status: string | null; created_at: string; updated_at: string | null; tracking_number: string | null; lines: unknown }>(sql`
    select order_id, status, created_at, updated_at, tracking_number, lines from tt_orders where created_at is not null and lines is not null`);
  for (const o of tt) {
    const st = String(o.status ?? "").toUpperCase();
    if (NOT_OUT_TT.has(st)) continue;
    const count = new Map<string, number>();
    for (const l of json(o.lines)) put(count, l.seller_sku, 1);
    const cDay = dayKL(o.created_at), uDay = dayKL(o.updated_at ?? o.created_at);
    note(cDay, false);
    const ref = `tt:${o.order_id}`;
    const cAt = ms(o.created_at), uAt = Math.max(cAt, ms(o.updated_at ?? o.created_at));
    const pre = json(o.lines).some((l) => String(l.sku_type ?? "").toUpperCase() === "PRE_ORDER");
    for (const [sku, qty] of count) {
      moves.push({ sku, day: cDay, qty, kind: "sale", ref, at: cAt, pre });
      if (st === "CANCELLED") {
        const back = uDay < cDay ? cDay : uDay;
        if (!has(o.tracking_number)) moves.push({ sku, day: back, qty, kind: "restock", ref, at: uAt }); // cancelled before it was shipped
        else {
          const p = parcels.get(`tiktok|${o.order_id}|`); // what TikTok says happened to the parcel
          if (p?.outcome === "returned") { failed.add(ref); const d = p.backAt ? dayKL(p.backAt) : back; moves.push({ sku, day: d < cDay ? cDay : d, qty, kind: "fd", ref, at: Math.max(cAt, p.backAt ? ms(p.backAt) : uAt) }); }
          else if (p?.outcome === "not_picked") moves.push({ sku, day: back, qty, kind: "restock", ref, at: uAt });
          else if (p?.outcome === "lost") moves.push({ sku, day: back, qty, kind: "lost", ref, at: uAt });
          else if (!p || p.outcome === "in_progress") { seen.waiting = (seen.waiting ?? 0) + qty; if (seen.waitBy) seen.waitBy.set(sku, (seen.waitBy.get(sku) ?? 0) + qty); }
        }
      }
    }
  }
  const sp = await q<{ order_sn: string; status: string | null; created_at: string; remote_updated_at: string | null; items: unknown }>(sql`
    select o.order_sn, o.status, o.created_at, o.remote_updated_at, o.items from shopee_orders o`);
  for (const o of sp) {
    const st = String(o.status ?? "").toUpperCase();
    if (NOT_OUT_SP.has(st)) continue;
    const count = new Map<string, number>();
    for (const i of json(o.items)) { const n = Number(i.qty ?? i.quantity ?? 0); if (n > 0) put(count, i.sku, n); }
    const cDay = dayKL(o.created_at), uDay = dayKL(o.remote_updated_at ?? o.created_at);
    note(cDay, true);
    const ref = `sp:${o.order_sn}`;
    const cAt = ms(o.created_at), uAt = Math.max(cAt, ms(o.remote_updated_at ?? o.created_at));
    const cancelled = st === "CANCELLED" || st === "IN_CANCEL";
    for (const [sku, qty] of count) {
      moves.push({ sku, day: cDay, qty, kind: "sale", ref, at: cAt });
      if (!cancelled && parcels.get(`shopee|${o.order_sn}|`)?.outcome === "lost") moves.push({ sku, day: uDay < cDay ? cDay : uDay, qty, kind: "lost", ref, at: uAt }); // lost by the courier, order still shows Completed
      if (cancelled) {
        const back = uDay < cDay ? cDay : uDay, p = parcels.get(`shopee|${o.order_sn}|`);
        if (p?.outcome === "returned") { failed.add(ref); const d = p.backAt ? dayKL(p.backAt) : back; moves.push({ sku, day: d < cDay ? cDay : d, qty, kind: "fd", ref, at: Math.max(cAt, p.backAt ? ms(p.backAt) : uAt) }); }
        else if (p?.outcome === "not_picked") moves.push({ sku, day: back, qty, kind: "restock", ref, at: uAt });
        else if (p?.outcome === "lost") moves.push({ sku, day: back, qty, kind: "lost", ref, at: uAt });
        else if (!p || p.outcome === "in_progress") { seen.waiting = (seen.waiting ?? 0) + qty; if (seen.waitBy) seen.waitBy.set(sku, (seen.waitBy.get(sku) ?? 0) + qty); }
      }
    }
  }
  // Customer returns: only goods that came back.
  const ttr = await q<{ order_id: string; skus: unknown; at: string; st: string }>(sql`
    select order_id, skus, coalesce(updated_at, created_at) as at, upper(status) as st from tt_returns
    where order_id is not null and coalesce(upper(return_type), '') like '%RETURN%' and (coalesce(upper(status), '') = 'RETURN_OR_REFUND_REQUEST_COMPLETE' or coalesce(upper(status), '') like '%LOST%')`);
  for (const r of ttr) {
    const ref = `tt:${r.order_id}`; if (failed.has(ref) || !r.at) continue;
    const count = new Map<string, number>();
    for (const l of json(r.skus)) put(count, l.seller_sku, 1);
    for (const [sku, qty] of count) moves.push({ sku, day: dayKL(r.at), qty, kind: r.st.includes("LOST") ? "lost" : "cr", ref, at: ms(r.at) });
  }
  const spr = await q<{ return_sn: string; order_sn: string; items: unknown; at: string }>(sql`select return_sn, order_sn, items, coalesce(remote_updated_at, created_at)::text as at from shopee_returns`);
  for (const r of spr) {
    const ref = `sp:${r.order_sn}`, p = parcels.get(`shopee|${r.order_sn}|${r.return_sn}`);
    if (failed.has(ref) || (p?.outcome !== "returned" && p?.outcome !== "lost")) continue; // back with us only when Shopee says the return parcel was delivered; lost is counted
    const day = p.backAt ? dayKL(p.backAt) : dayKL(r.at);
    if (p.outcome === "returned" && !p.backAt) continue;
    const count = new Map<string, number>();
    for (const i of json(r.items)) { const n = Number(i.qty ?? 0); if (n > 0) put(count, i.sku, n); }
    for (const [sku, qty] of count) moves.push({ sku, day, qty, kind: p.outcome === "lost" ? "lost" : "cr", ref, at: ms(p.backAt ?? r.at) });
  }
  return { moves, firstTikTok, firstShopee, lastOrderDay };
}

export async function loadInbound(alts?: Alternates) {
  const r = await q<{ order_no: number; day: string; product: string | null; variation: string | null; sku: string; qty: number; unit: string }>(sql`
    select order_no, to_char(inbound_date, 'YYYY-MM-DD') as day, product, variation, sku, qty, unit_cost::text as unit from inv_inbound order by order_no, id`);
  return r.map((x) => ({ order: x.order_no, day: x.day, product: x.product ?? "", variation: x.variation ?? "", sku: resolveSku(x.sku, alts), qty: Number(x.qty), unit: Number(x.unit) }));
}

export async function stockReport(from: string | null, to: string, today: string): Promise<Report> {
  const [bundles, alts, parcels] = await Promise.all([loadBundles(), loadAlternates(), loadParcels()]);
  const seen: { bundleLines: number; waiting?: number; waitBy?: Map<string, number> } = { bundleLines: 0, waitBy: new Map() };
  const [inbound, mv] = await Promise.all([loadInbound(alts), loadMoves(bundles, alts, seen, parcels)]);
  const onWay = new Map<string, number>();
  for (const x of (await loadTransit(alts, today)).lines) onWay.set(x.sku, (onWay.get(x.sku) ?? 0) + x.qty);
  const asOf = to > today ? today : to;
  // Lifetime = from the very first order up to the end date.
  const first = [mv.firstTikTok, mv.firstShopee].filter((x): x is string => !!x).sort()[0] ?? inbound.map((i) => i.day).sort()[0] ?? asOf;
  const start = from && from <= LIFETIME_FROM ? first : from;
  const win = start && daysBetweenISO(start, asOf) + 1 >= 7 ? { from: start, to: asOf } : { from: addDaysISO(asOf, -29), to: asOf };
  const windowDays = daysBetweenISO(win.from, win.to) + 1;
  const tidy = (t: string) => t.replace(/\bwaterproof\b/gi, "Waterproof"); // Non-Waterproof, not Non-waterproof
  const names = new Map<string, { product: string; variation: string }>();
  for (const i of inbound) if (!names.has(i.sku) || i.product) names.set(i.sku, { product: tidy(i.product), variation: tidy(i.variation) });
  const inb: Inbound[] = inbound.map((i) => ({ sku: i.sku, day: i.day, qty: i.qty, unit: i.unit, order: i.order }));
  const bySku = new Map<string, Move[]>();
  for (const m of mv.moves) (bySku.get(m.sku) ?? bySku.set(m.sku, []).get(m.sku)!).push(m);
  const inbBy = new Map<string, Inbound[]>();
  for (const i of inb) (inbBy.get(i.sku) ?? inbBy.set(i.sku, []).get(i.sku)!).push(i);

  const recBy = new Map<string, { bought: number; sold: number; restock: number }>();
  const rec = (k: string) => recBy.get(k) ?? recBy.set(k, { bought: 0, sold: 0, restock: 0 }).get(k)!;
  for (const i of inb) if (i.day <= asOf) rec(i.sku).bought += i.qty;
  for (const m of mv.moves) if (m.day <= asOf) { if (m.kind === "sale") rec(m.sku).sold += m.qty; else if (m.kind === "restock") rec(m.sku).restock += m.qty; }
  const rows: Row[] = [];
  const t = { sellable: 0, fd: 0, cr: 0, lost: 0, value: 0, fdValue: 0, crValue: 0, lostValue: 0 };
  for (const [sku, list] of inbBy) {
    const r = stockOf(sku, list, bySku.get(sku) ?? [], asOf, win);
    const sellable = r.stock + r.fd + r.cr, value = r.stockValue + r.fdValue + r.crValue, perDay = r.sold / windowDays, transit = onWay.get(sku) ?? 0, c = cover(sellable + transit, perDay);
    const n = names.get(sku)!;
    rows.push({ sku, product: n.product, variation: n.variation, stock: r.stock, fd: r.fd, cr: r.cr, sellable, unit: sellable > 0 ? value / sellable : r.lastUnit, value, fdValue: r.fdValue, crValue: r.crValue, lost: r.lost, lostValue: r.lostValue, rec: rec(sku), inTransit: transit, perDay, coverDays: c.days, order: c.order, short: r.short });
    t.sellable += sellable; t.fd += r.fd; t.cr += r.cr; t.value += value; t.fdValue += r.fdValue; t.crValue += r.crValue; t.lost += r.lost; t.lostValue += r.lostValue;
  }
  // Order = the order products first appear in the purchase file (not A to Z).
  // What the orders did, and which SKUs on orders are not in the purchase file.
  const units = { sold: 0, cancelledBack: 0, failedBack: 0, returnedBack: 0 };
  const unk = new Map<string, number>();
  let notYet = 0;
  for (const m of mv.moves) {
    if (m.day > asOf) continue;
    if (m.kind === "sale") units.sold += m.qty; else if (m.kind === "restock") units.cancelledBack += m.qty; else if (m.kind === "fd") units.failedBack += m.qty; else if (m.kind === "cr") units.returnedBack += m.qty;
    if (!inbBy.has(m.sku) && m.kind === "sale") unk.set(m.sku, (unk.get(m.sku) ?? 0) + m.qty);
  }
  for (const r of rows) notYet += r.short;
  const up = (await q<{ at: string; file_name: string | null; row_count: number; skipped: number }>(sql`select uploaded_at::text as at, file_name, row_count, skipped from inv_uploads order by id desc limit 1`))[0];
  const cnt = async (label: string, s2: ReturnType<typeof sql>) => ({ label, items: (await q<{ k: string | null; n: number }>(s2)).map((x) => ({ k: x.k ?? "(empty)", n: Number(x.n) })) });
  const statuses = await Promise.all([
    cnt("TikTok orders: status", sql`select status as k, count(*)::int as n from tt_orders group by 1 order by 2 desc`),
    cnt("TikTok cancelled orders with a tracking number: parcel status (line status / package status)", sql`select coalesce(l->>'status','-') || ' / ' || coalesce(l->>'package_status','-') as k, count(*)::int as n from tt_orders o, jsonb_array_elements(case when jsonb_typeof(o.lines) = 'array' then o.lines else '[]'::jsonb end) l where upper(o.status) = 'CANCELLED' and coalesce(o.tracking_number, '') <> '' group by 1 order by 2 desc`),
    cnt("TikTok returns: type / status", sql`select coalesce(return_type,'-') || ' / ' || coalesce(status,'-') as k, count(*)::int as n from tt_returns group by 1 order by 2 desc`),
    cnt("Shopee orders: status", sql`select status as k, count(*)::int as n from shopee_orders group by 1 order by 2 desc`),
    cnt("Shopee returns: status", sql`select status as k, count(*)::int as n from shopee_returns group by 1 order by 2 desc`),
  ]);
  const pr = await q<{ platform: string; kind: string; outcome: string; n: number }>(sql`select platform, kind, outcome, count(*)::int as n from inv_parcels group by 1, 2, 3 order by 1, 2, 3`);
  const lastP = (await q<{ t: string | null }>(sql`select max(checked_at)::text as t from inv_parcels`))[0]?.t ?? null;
  const OUT: Record<string, string> = { returned: "returned to us", not_picked: "never picked up (back to stock)", lost: "lost", in_progress: "still moving or unclear (not back yet)", none: "checked, nothing to put back" };
  const bu = (await q<{ at: string; file_name: string | null; set_count: number }>(sql`select uploaded_at::text as at, file_name, set_count from inv_bundle_uploads order by id desc limit 1`))[0];
  return {
    asOf, window: win, windowDays, rows, totals: t,
    check: {
      firstInbound: inbound.map((i) => i.day).sort()[0] ?? null, lastInbound: inbound.map((i) => i.day).sort().pop() ?? null, inboundRows: inbound.length, inboundOrders: new Set(inbound.map((i) => i.order)).size,
      lastUpload: up ? { at: up.at, name: up.file_name, rows: up.row_count, skipped: up.skipped } : null,
      firstTikTok: mv.firstTikTok, firstShopee: mv.firstShopee, lastOrderDay: mv.lastOrderDay, units,
      parcels: { rows: pr.map((x) => ({ label: `${x.platform === "tiktok" ? "TikTok" : "Shopee"} ${x.kind === "failed" ? "failed delivery" : "customer return"}: ${OUT[x.outcome] ?? x.outcome}`, n: Number(x.n) })), waitingPieces: seen.waiting ?? 0, waitingTop: [...(seen.waitBy ?? [])].map(([sku, n]) => ({ sku, n })).sort((a, b) => b.n - a.n).slice(0, 8), lastCheck: lastP },
      statuses, alternates: alts.size,
      bundles: { sets: bundles.size, lines: seen.bundleLines, lastUpload: bu ? { at: bu.at, name: bu.file_name, sets: bu.set_count } : null },
      unknown: [...unk].map(([sku, units]) => ({ sku, units })).sort((a, b) => b.units - a.units), notYetStocked: notYet,
    },
  };
}

/** The search box and the Stock Order filter, the same for the page and the export. */
/** Searching an alternate SKU (or FBS-/SH- written SKU) finds its parent SKU, which is the only one shown. */
const asParent = (q: string, alts?: Alternates) => { const t = q.trim(); if (!t || !alts) return t; const p = resolveSku(t, alts); return p && p !== t.toUpperCase() ? p : t; };
export const filterRows = (rows: Row[], q0: string, need: boolean, alts?: Alternates) => { const q = asParent(q0, alts); return rows.filter((x) => (!q || x.sku === q.toUpperCase() || `${x.product} ${x.variation} ${x.sku}`.toLowerCase().includes(q.toLowerCase())) && (!need || x.order)); };

export type MoveRow = { day: string; type: string; platform: string; order: string; product: string; variation: string; sku: string; qty: number; effect: "In" | "Out" | "–"; status: string; from: Source[]; closing: number; /** TikTok pre-order line (Shopee: never). */ pre: boolean; /** Position in the order the stock was counted; newest first is the exact reverse. */ idx: number; /** What a sale cost: real, provisional (In Transit) or pending. For the profit screen; not shown. */ cost?: SaleCost };
const MOVE_LABEL: Record<string, string> = { sale: "Sale", restock: "Cancelled", fd: "Failed Delivery", cr: "Returned", lost: "Lost" };

/** Every stock movement in the selected dates (purchases in, sales out, goods back, lost), newest first. Lifetime = no start date. */
export async function movementRows(from: string | null, to: string, today: string): Promise<MoveRow[]> {
  const [bundles, alts, parcels] = await Promise.all([loadBundles(), loadAlternates(), loadParcels()]);
  const seen = { bundleLines: 0 };
  const [inbound, mv, tr0] = await Promise.all([loadInbound(alts), loadMoves(bundles, alts, seen, parcels), loadTransit(alts, today)]);
  const transitBy = new Map<string, TransitIn[]>();
  for (const x of tr0.lines) (transitBy.get(x.sku) ?? transitBy.set(x.sku, []).get(x.sku)!).push({ order: x.order, day: x.day, qty: x.qty, unit: x.unit, guess: x.guess });
  const end = to > today ? today : to, start = !from || from <= LIFETIME_FROM ? "0000-00-00" : from;
  const names = new Map<string, { product: string; variation: string }>();
  const tidy = (t: string) => t.replace(/\bwaterproof\b/gi, "Waterproof");
  for (const i of inbound) if (!names.has(i.sku) || i.product) names.set(i.sku, { product: tidy(i.product), variation: tidy(i.variation) });
  const [tt, sp] = await Promise.all([
    q<{ id: string; status: string | null }>(sql`select order_id as id, status from tt_orders`),
    q<{ id: string; status: string | null }>(sql`select order_sn as id, status from shopee_orders`),
  ]);
  const st = new Map<string, string>();
  for (const x of tt) st.set(`tt:${x.id}`, x.status ?? "");
  for (const x of sp) st.set(`sp:${x.id}`, x.status ?? "");
  const out: MoveRow[] = [];
  const inb: Inbound[] = inbound.map((i) => ({ sku: i.sku, day: i.day, qty: i.qty, unit: i.unit, order: i.order }));
  const skus = new Set<string>([...inb.map((i) => i.sku), ...mv.moves.map((m) => m.sku)]);
  const inBy = new Map<string, Inbound[]>(), mvBy = new Map<string, Move[]>();
  for (const i of inb) (inBy.get(i.sku) ?? inBy.set(i.sku, []).get(i.sku)!).push(i);
  for (const m of mv.moves) (mvBy.get(m.sku) ?? mvBy.set(m.sku, []).get(m.sku)!).push(m);
  for (const sku of skus) {
    const tr = traceSku(sku, inBy.get(sku) ?? [], mvBy.get(sku) ?? [], today, transitBy.get(sku) ?? []); // run to today so later stock can cover earlier pre-orders; only the shown days are listed
    const n = names.get(sku) ?? { product: "", variation: "" };
    for (const i of inBy.get(sku) ?? []) { const t = tr.inbound.get(i); if (t && i.day >= start && i.day <= end) out.push({ day: i.day, type: "Purchase", platform: "Purchase File", order: `Purchase Order ${i.order}`, product: n.product, variation: n.variation, sku, qty: i.qty, effect: "In", status: "Received", from: [], closing: t.closing, pre: false, idx: t.idx }); }
    for (const m of mvBy.get(sku) ?? []) {
      const t = tr.moves.get(m); if (!t || m.day < start || m.day > end) continue;
      out.push({ day: m.day, type: MOVE_LABEL[m.kind], platform: m.ref.startsWith("tt:") ? "TikTok" : "Shopee", order: m.ref.slice(m.ref.indexOf(":") + 1), product: n.product, variation: n.variation, sku, qty: m.qty, effect: m.kind === "sale" ? "Out" : m.kind === "lost" ? "–" : "In", status: st.get(m.ref) ?? "", from: t.from ?? [], closing: t.closing, pre: !!m.pre, idx: t.idx, ...(t.cost ? { cost: t.cost } : {}) });
    }
  }
  // Newest first: the exact reverse of the order the stock was counted, so Closing Stock adds up line by line.
  return out.sort((a, b) => (a.day < b.day ? 1 : a.day > b.day ? -1 : b.idx - a.idx));
}

export const filterMoves = (rows: MoveRow[], q: string, alts?: Alternates) => {
  const t = asParent(q, alts).toLowerCase();
  return t ? rows.filter((x) => x.sku.toLowerCase() === t || `${x.sku} ${x.product} ${x.variation} ${x.order}`.toLowerCase().includes(t)) : rows;
};

export type TransitItem = { sku: string; product: string; variation: string; qty: number; unit: number; cost: number };
export type TransitOrder = { items: TransitItem[]; order: number; file: string | null; skus: number; pieces: number; cost: number; /** chosen by the user ("" when not chosen yet) */ date: string; /** the day it is counted from: the chosen date, or 45 days after the upload when none is chosen */ counted: string };
/** Inventory In Transit: purchases on the way, per order, and per SKU the pieces and the day they are counted from. A date already past counts as today. */
export async function loadTransit(alts: Alternates, today: string): Promise<{ orders: TransitOrder[]; lines: { sku: string; qty: number; day: string; order: number; unit: number; guess: boolean }[] }> {
  const o = await q<{ order_no: number; file_name: string | null; expected: string | null; up: string }>(sql`select order_no, file_name, to_char(expected_date, 'YYYY-MM-DD') as expected, to_char(uploaded_at at time zone 'Asia/Kuala_Lumpur', 'YYYY-MM-DD') as up from inv_transit_orders order by order_no`);
  const l = await q<{ order_no: number; sku: string; product: string | null; variation: string | null; qty: number; unit_cost: string }>(sql`select order_no, sku, product, variation, qty, unit_cost::text from inv_transit order by order_no, id`);
  const meta = new Map(o.map((x) => [Number(x.order_no), { file: x.file_name, date: x.expected ?? "", counted: x.expected ?? addDaysISO(x.up, 45) }]));
  const orders = new Map<number, TransitOrder>(), lines: { sku: string; qty: number; day: string; order: number; unit: number; guess: boolean }[] = [], skus = new Map<number, Set<string>>();
  for (const x of l) {
    const m = meta.get(Number(x.order_no)); if (!m) continue;
    const t = orders.get(Number(x.order_no)) ?? { items: [], order: Number(x.order_no), file: m.file, skus: 0, pieces: 0, cost: 0, date: m.date, counted: m.counted };
    t.items.push({ sku: x.sku, product: x.product ?? "", variation: x.variation ?? "", qty: Number(x.qty), unit: Number(x.unit_cost), cost: Number(x.qty) * Number(x.unit_cost) });
    t.pieces += Number(x.qty); t.cost += Number(x.qty) * Number(x.unit_cost);
    (skus.get(t.order) ?? skus.set(t.order, new Set()).get(t.order)!).add(x.sku);
    orders.set(t.order, t);
    lines.push({ sku: resolveSku(x.sku, alts), qty: Number(x.qty), day: m.counted < today ? today : m.counted, order: Number(x.order_no), unit: Number(x.unit_cost), guess: !m.date });
  }
  for (const t of orders.values()) t.skus = skus.get(t.order)!.size;
  return { orders: [...orders.values()], lines };
}

export type Format = { group: string; product: string; size: string; color: string; bag: number; cbm: number; price: number };
export async function loadOrderFormat(): Promise<Map<string, Format>> {
  const r = await q<{ sku: string; product_group: string | null; product: string | null; size: string | null; color: string | null; pcs_per_bag: number; pcs_per_cbm: string; unit_price: string }>(sql`select sku, product_group, product, size, color, pcs_per_bag, pcs_per_cbm, unit_price from inv_order_format order by seq, sku`);
  return new Map(r.map((x) => [x.sku, { group: x.product_group ?? "", product: x.product ?? "", size: x.size ?? "", color: x.color ?? "", bag: Number(x.pcs_per_bag), cbm: Number(x.pcs_per_cbm), price: Number(x.unit_price) }]));
}

export type OrderRow = { sku: string; product: string; variation: string; qty: number; format: Format | null };
export type OrderPlan = { transit: TransitOrder[]; rows: OrderRow[]; /** Every SKU of the Inventory Order Format in the file's order (quantity 0 when nothing is needed), then the SKUs to order that are not in it. For the export. */ all: OrderRow[]; uplift: Uplift; noFormat: number };
export type OrderTotals = { units: number; bags: number; cbm: number; rmb: number };
export const orderTotals = (rows: OrderRow[]): OrderTotals => rows.reduce((t, x) => ({ units: t.units + x.qty, bags: t.bags + (x.format ? x.qty / x.format.bag : 0), cbm: t.cbm + (x.format ? x.qty / x.format.cbm : 0), rmb: t.rmb + (x.format ? x.qty * x.format.price : 0) }), { units: 0, bags: 0, cbm: 0, rmb: 0 });

/**
 * Inventory Order: what to order now, as at today (no calendar). Net pieces sold per day over the whole order history (a piece that came back from a
 * cancel, a failed delivery or a return is not demand) feed the forecast in order.ts; stock is the sellable stock today. Peak days (payday, double-digit
 * days, CNY, Ramadan ...) are raised by what the whole shop's history shows for them; quantities are whole bags when the Inventory Order Format has the SKU.
 */
export async function orderPlan(today: string): Promise<OrderPlan> {
  const [bundles, alts, parcels, formats] = await Promise.all([loadBundles(), loadAlternates(), loadParcels(), loadOrderFormat()]);
  const transit = await loadTransit(alts, today), onWay = new Map<string, { day: number; qty: number }[]>();
  for (const x of transit.lines) (onWay.get(x.sku) ?? onWay.set(x.sku, []).get(x.sku)!).push({ day: daysBetweenISO(today, x.day), qty: x.qty });
  const seen = { bundleLines: 0 };
  const [inbound, mv] = await Promise.all([loadInbound(alts), loadMoves(bundles, alts, seen, parcels)]);
  const tidy = (t: string) => t.replace(/\bwaterproof\b/gi, "Waterproof");
  const names = new Map<string, { product: string; variation: string }>();
  for (const i of inbound) if (!names.has(i.sku) || i.product) names.set(i.sku, { product: tidy(i.product), variation: tidy(i.variation) });
  const inb: Inbound[] = inbound.map((i) => ({ sku: i.sku, day: i.day, qty: i.qty, unit: i.unit, order: i.order }));
  const inBy = new Map<string, Inbound[]>(), mvBy = new Map<string, Move[]>();
  for (const i of inb) (inBy.get(i.sku) ?? inBy.set(i.sku, []).get(i.sku)!).push(i);
  for (const m of mv.moves) (mvBy.get(m.sku) ?? mvBy.set(m.sku, []).get(m.sku)!).push(m);
  const days = mv.moves.map((m) => m.day).filter((d) => d <= today).sort();
  const start = days[0] ?? today, n = daysBetweenISO(start, today) + 1;
  // net pieces per sale day for every SKU: what was sold on an order minus what came back from it
  const series = new Map<string, Float64Array>(), total = new Float64Array(n);
  for (const sku of inBy.keys()) {
    const sold = new Map<string, { day: string; qty: number }>(), back = new Map<string, number>();
    for (const m of mvBy.get(sku) ?? []) {
      if (m.day > today) continue;
      if (m.kind === "sale") { const s = sold.get(m.ref); sold.set(m.ref, { day: s ? (s.day < m.day ? s.day : m.day) : m.day, qty: (s?.qty ?? 0) + m.qty }); }
      else if (m.kind === "restock" || m.kind === "fd" || m.kind === "cr") back.set(m.ref, (back.get(m.ref) ?? 0) + m.qty);
    }
    const a = new Float64Array(n);
    for (const [ref, s] of sold) { const net = Math.max(0, s.qty - (back.get(ref) ?? 0)); if (net) { const i = daysBetweenISO(start, s.day); a[i] += net; total[i] += net; } }
    series.set(sku, a);
  }
  const uplift = measureUplift(total, start);
  const peak = peakFactors(start, n + MAX_DAYS, uplift);
  const out: OrderRow[] = [];
  let noFormat = 0;
  for (const [sku, list] of inBy) {
    const r = stockOf(sku, list, mvBy.get(sku) ?? [], today);
    const f = formats.get(sku) ?? null;
    const p = planSku(series.get(sku)!, r.stock + r.fd + r.cr, peak, 1, onWay.get(sku) ?? []) // exact pieces: no rounding up to a bag; Total Bags shows the fraction;
    if (p.qty > 0) { const nm = names.get(sku)!; out.push({ sku, product: nm.product, variation: nm.variation, qty: p.qty, format: f }); if (!f) noFormat++; }
  }
  const need = new Map(out.map((x) => [x.sku, x]));
  const all: OrderRow[] = [...formats].map(([sku, f]) => need.get(sku) ?? { sku, product: f.product, variation: [f.size, f.color].filter(Boolean).join(" "), qty: 0, format: f });
  for (const x of out) if (!x.format) all.push(x);
  return { transit: transit.orders, rows: all.filter((x) => x.qty > 0), all, uplift, noFormat }; // the screen too follows the order of the Inventory Order Format file
}

export const filterOrder = (rows: OrderRow[], q: string, alts?: Alternates) => {
  const t = asParent(q, alts).toLowerCase();
  return t ? rows.filter((x) => x.sku.toLowerCase() === t || `${x.sku} ${x.product} ${x.variation}`.toLowerCase().includes(t)) : rows;
};
