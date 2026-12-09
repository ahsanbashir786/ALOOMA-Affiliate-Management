import type { Metadata } from "next";
import { Boxes, Download, Wallet } from "lucide-react";
import { gate } from "@/lib/gate";
import { Badge, Card, CardHeader, EmptyState, PageHeader, Td, Th } from "@/components/ui/primitives";
import { StatTile } from "@/components/ui/stat-tile";
import { DatesPicker } from "@/components/ui/range-picker";
import { Pagination } from "@/components/ui/pagination";
import { UploadInbound, UploadTransit } from "@/components/inventory/upload-inbound";
import { TransitRemove } from "@/components/inventory/transit-row-actions";
import { TransitTable } from "@/components/inventory/transit-table";
import { SkuSearch } from "@/components/inventory/sku-search";
import { inboundLines } from "@/lib/inventory/inbound-label";
import { filterMoves, filterOrder, filterRows, loadAlternates, movementRows, orderPlan, orderTotals, stockReport } from "@/lib/inventory/load";
import { EVENTS, EVENT_SHORT } from "@/lib/inventory/peaks";
import { LIFETIME_FROM } from "@/lib/range";
import { pageOf, sizeFrom } from "@/lib/paging";
import { fmtDayLabel, todayKL } from "@/lib/time";
import { fmtInt, fmtRM } from "@/lib/utils";
import { href, one, type SP } from "@/lib/url";

export const metadata: Metadata = { title: "Stock Audit" };
export const dynamic = "force-dynamic";

const dec = (n: number) => n.toLocaleString("en-MY", { maximumFractionDigits: 1, minimumFractionDigits: 1 });

export default async function StockMovementPage({ searchParams }: PageProps<"/inventory/stock-movement">) {
  const { user, denied } = await gate("stock_audit", "Stock Audit");
  if (denied) return denied;
  const sp = (await searchParams) as SP;
  const today = todayKL();
  const to = one(sp.to) || today;
  const from = one(sp.from) || LIFETIME_FROM; // opens on Lifetime
  const r = await stockReport(from, to, today);
  const qs = (one(sp.q) ?? "").trim(), need = one(sp.need) === "yes";
  const alts = await loadAlternates();
  const list = filterRows(r.rows, qs, need, alts);
  const size = sizeFrom(sp, 20);
  const pg = pageOf(list, Number(one(sp.page)) || 1, size);
  const mq = (one(sp.mq) ?? "").trim();
  const moves = filterMoves(await movementRows(from, to, today), mq, alts);
  const msize = sizeFrom(sp, 20, "msize");
  // "All" on a very long list would be tens of thousands of rows in the browser: show it in pages of 2,000 (the export has everything).
  const mcap = msize === "all" && moves.length > 2000;
  const mg = pageOf(moves, Number(one(sp.mpage)) || 1, mcap ? 2000 : msize);
  const iq = (one(sp.iq) ?? "").trim();
  const planAll = await orderPlan(today); const plan = planAll.rows; // as at today: the calendar does not change it
  const ilist = filterOrder(plan, iq, alts);
  const isize = sizeFrom(sp, 20, "isize");
  const ot = orderTotals(ilist);
  const ig = pageOf(ilist, Number(one(sp.ipage)) || 1, isize);
  const keep = { from: one(sp.from), to: one(sp.to), q: qs || undefined, need: need ? "yes" : undefined, size: one(sp.size), mq: mq || undefined, msize: one(sp.msize), iq: iq || undefined, isize: one(sp.isize) };
  const c = r.check, t = r.totals;

  return (
    <div className="space-y-5">
      <PageHeader title="Stock Audit" actions={<div className="flex flex-wrap items-start justify-end gap-2 xl:flex-nowrap"><DatesPicker from={one(sp.from) ?? ""} to={one(sp.to) ?? ""} today={today} compare={false} presets={["lifetime", "today", "yesterday", "7d", "14d", "30d", "90d", "this_month", "last_month"]} /><UploadInbound readOnly={user.readOnly} /></div>} />
      {c.inboundRows === 0 ? (
        <Card><EmptyState title="No Purchases Yet" description="Upload the purchase Excel (Upload Purchases, top right) to see stock." /></Card>
      ) : (
        <>
          <p className="text-[13px] text-ink-3" data-testid="sm-asof">Stock as at the end of {fmtDayLabel(r.asOf)}. FD = Failed Delivery, CR = Returned by customer (both are inside the totals). Lost = lost on the way back; it is not in the totals. Sales/Day = average of the last {r.windowDays} days up to then{from <= "2000-01-01" ? " (since the very first order)" : ""}. Coverage Days and Stock Order also count stock in transit.</p>
          <div className="grid gap-3 sm:grid-cols-2">
            <StatTile icon={Boxes} label="Total Sellable Stock" testId="sm-t-sellable" value={fmtInt(t.sellable)} note={`FD ${fmtInt(t.fd)} · CR ${fmtInt(t.cr)} · Lost ${fmtInt(t.lost)}`} />
            <StatTile icon={Wallet} tone="good" label="Total Stock Value" testId="sm-t-value" value={fmtRM(t.value, 2)} note={`FD ${fmtRM(t.fdValue, 0)} · CR ${fmtRM(t.crValue, 0)}`} />
          </div>
          <Card>
            <CardHeader title="Stock Details" action={
              <div className="flex flex-wrap items-center gap-2">
                <SkuSearch value={qs} keep={{ ...keep, q: undefined, page: undefined, need: need ? "yes" : undefined }} options={r.rows.map((x) => ({ sku: x.sku, label: `${x.product} ${x.variation}`.trim() }))} />
                <a href={href("/inventory/stock-movement", { ...keep, need: need ? undefined : "yes", page: undefined })} data-testid="sm-need" className={`inline-flex h-9 items-center rounded-lg border px-3 text-[13px] font-medium ${need ? "border-brand bg-brand-soft text-brand" : "border-line-strong text-ink-2 hover:bg-surface-2"}`}>Stock Order: Yes</a>
                <a href={href("/inventory/stock-movement/export", { from: keep.from, to: keep.to, q: qs || undefined, need: need ? "yes" : undefined })} data-testid="sm-export" className="cursor-pointer transition-transform duration-75 active:scale-95 active:bg-brand-soft inline-flex h-9 items-center gap-1.5 rounded-lg border border-line-strong px-3 text-[13px] font-medium text-ink-2 hover:bg-surface-2"><Download className="size-4" />Export</a>
              </div>} />
            <div className="overflow-x-auto">
              <table className="w-full min-w-[1100px] border-collapse" data-testid="sm-table">
                <thead><tr>
                  <Th>Product</Th><Th>Variation</Th><Th>SKU</Th><Th align="right">Stock</Th><Th align="right">Failed Delivery</Th><Th align="right">Returned</Th><Th align="right">Lost</Th><Th align="right">Total Sellable</Th>
                  <Th align="right">Unit Price</Th><Th align="right">Total Price</Th><Th align="right">Sales/Day</Th><Th align="right">Coverage Days</Th><Th>Stock Order</Th>
                </tr></thead>
                <tbody>
                  {pg.rows.map((x) => (
                    <tr key={x.sku} data-testid="sm-row" data-sku={x.sku}>
                      <Td className="max-w-[220px] truncate" title={x.product}>{x.product}</Td><Td className="max-w-[160px] truncate" title={x.variation}>{x.variation}</Td><Td className="font-mono text-[12px]">{x.sku}</Td>
                      <Td align="right" data-k="stock">{fmtInt(x.stock)}</Td><Td align="right" data-k="fd">{fmtInt(x.fd)}</Td><Td align="right" data-k="cr">{fmtInt(x.cr)}</Td><Td align="right" data-k="lost">{fmtInt(x.lost)}</Td>
                      <Td align="right" className="font-semibold" data-k="sellable">{fmtInt(x.sellable)}</Td>
                      <Td align="right" data-k="unit">{x.unit == null ? "–" : fmtRM(x.unit, 2)}</Td><Td align="right" data-k="value">{fmtRM(x.value, 2)}</Td>
                      <Td align="right" data-k="perday">{dec(x.perDay)}</Td><Td align="right" data-k="cover" title={x.inTransit ? `Includes ${fmtInt(x.inTransit)} pcs in transit` : undefined}>{x.coverDays == null ? "–" : fmtInt(Math.round(x.coverDays))}</Td>
                      <Td data-k="order"><Badge tone={x.order ? "critical" : "good"}>{x.order ? "Yes" : "No"}</Badge></Td>
                    </tr>
                  ))}
                  {!pg.rows.length && <tr><Td colSpan={12} className="py-8 text-center text-ink-3">Nothing matches.</Td></tr>}
                </tbody>
              </table>
            </div>
            <Pagination page={pg.page} pages={pg.pages} total={list.length} pageSize={pg.pageSize} size={size} hrefFor={(p) => href("/inventory/stock-movement", { ...keep, size: one(sp.size), page: p })} sizeHrefFor={(s) => href("/inventory/stock-movement", { ...keep, size: String(s), page: undefined })} />
          </Card>
          <Card>
            <CardHeader title="Stock Movement" action={
              <div className="flex flex-wrap items-center gap-2">
                <SkuSearch value={mq} param="mq" testId="mv-search" placeholder="Choose SKU, or type Product / Order No" options={r.rows.map((x) => ({ sku: x.sku, label: `${x.product} ${x.variation}`.trim() }))} keep={{ ...keep, mq: undefined, mpage: undefined }} />
                <a href={href("/inventory/stock-movement/moves-export", { from: keep.from, to: keep.to, mq: mq || undefined })} data-testid="mv-export" className="cursor-pointer transition-transform duration-75 active:scale-95 active:bg-brand-soft inline-flex h-9 items-center gap-1.5 rounded-lg border border-line-strong px-3 text-[13px] font-medium text-ink-2 hover:bg-surface-2"><Download className="size-4" />Export</a>
              </div>} />
            <div className="overflow-x-auto">
              <table className="w-full min-w-[1150px] border-collapse" data-testid="mv-table">
                <thead><tr>
                  <Th>Date</Th><Th>Type</Th><Th>Platform</Th><Th>Order No</Th><Th>Product</Th><Th>Variation</Th><Th>SKU</Th><Th align="right">Qty</Th><Th>Stock</Th><Th className="w-px whitespace-nowrap">Inbound Date</Th><Th align="right" className="w-px whitespace-nowrap">Closing Stock</Th><Th>Order Status</Th>
                </tr></thead>
                <tbody>
                  {mg.rows.map((x, i) => (
                    <tr key={`${x.order}|${x.sku}|${x.type}|${i}`} data-testid="mv-row">
                      <Td className="whitespace-nowrap">{fmtDayLabel(x.day)}</Td>
                      <Td className="whitespace-nowrap">{x.type}</Td>
                      <Td>{x.platform}</Td>
                      <Td className="max-w-[170px] truncate font-mono text-[12px]" title={x.order}>{x.order}</Td>
                      <Td className="max-w-[200px] truncate" title={x.product}>{x.product}</Td>
                      <Td className="max-w-[140px] truncate" title={x.variation}>{x.variation}</Td>
                      <Td className="font-mono text-[12px]">{x.sku}</Td>
                      <Td align="right" data-k="qty">{fmtInt(x.qty)}</Td>
                      <Td><Badge tone={x.effect === "In" ? "good" : x.effect === "Out" ? "critical" : "neutral"}>{x.effect === "–" ? "No Change" : x.effect}</Badge></Td>
                      <Td className="w-px whitespace-nowrap pr-2 text-[12.5px]" data-k="from">{x.type === "Purchase" ? <span className="text-ink-3">–</span> : <>{inboundLines(x.from).slice(0, 3).map((s, k, all) => <div key={k}>{s.expected ? (s.date ? `Expected ${fmtDayLabel(s.date)}` : null) : s.date ? fmtDayLabel(s.date) : null}{all.length > 1 ? `${s.date ? " · " : ""}${fmtInt(s.qty)} pcs` : ""}{s.order != null && <span className="block text-[11px] leading-tight text-ink-3">Purchase Order {s.order}</span>}</div>)}</>}</Td>
                      <Td align="right" className="w-px whitespace-nowrap pl-2 font-medium" data-k="closing">{fmtInt(x.closing)}</Td>
                      <Td className="max-w-[150px] text-ink-3"><span className="block truncate" title={x.status}>{x.status}</span>{x.pre && <span className="block text-[11px] leading-tight font-medium text-ink-2" data-testid="mv-pre">Pre-Order</span>}</Td>
                    </tr>
                  ))}
                  {!mg.rows.length && <tr><Td colSpan={12} className="py-8 text-center text-ink-3">Nothing matches.</Td></tr>}
                </tbody>
              </table>
            </div>
            {mcap && <p className="px-4 pt-2 text-[12px] text-ink-3" data-testid="mv-cap">Showing 2,000 rows per page. The Export button has every row.</p>}
            <Pagination page={mg.page} pages={mg.pages} total={moves.length} pageSize={mg.pageSize} size={mcap ? 2000 : msize} hrefFor={(p) => href("/inventory/stock-movement", { ...keep, mpage: p })} sizeHrefFor={(z) => href("/inventory/stock-movement", { ...keep, msize: String(z), mpage: undefined })} />
          </Card>
          <Card>
            <CardHeader title="Inventory Order" action={
              <div className="flex flex-wrap items-center gap-2">
                <SkuSearch value={iq} param="iq" testId="io-search" placeholder="Search Or Choose SKU / Product" options={plan.map((x) => ({ sku: x.sku, label: `${x.product} ${x.variation}`.trim() }))} keep={{ ...keep, iq: undefined, ipage: undefined }} />
                <a href={href("/inventory/stock-movement/order-export", { iq: iq || undefined })} data-testid="io-export" className="cursor-pointer transition-transform duration-75 active:scale-95 active:bg-brand-soft inline-flex h-9 items-center gap-1.5 rounded-lg border border-line-strong px-3 text-[13px] font-medium text-ink-2 hover:bg-surface-2"><Download className="size-4" />Export</a>
              </div>} />
            <p className="px-5 pb-3 text-[13px] text-ink-3" data-testid="io-note">As at today. Ordered when stock lasts under 60 days; it arrives in 45 days and covers 60 more days (75 days of stock in total). Inventory In Transit is counted.{planAll.noFormat > 0 ? ` ${planAll.noFormat} SKU${planAll.noFormat > 1 ? "s are" : " is"} missing from the Inventory Order Format.` : ""}</p>
            <div className="grid grid-cols-2 gap-3 px-5 pb-4 sm:grid-cols-4" data-testid="io-totals">
              {[["Units", fmtInt(ot.units)], ["Bags", ot.bags.toLocaleString("en-MY", { maximumFractionDigits: 2, minimumFractionDigits: 2 })], ["CBM", ot.cbm.toLocaleString("en-MY", { maximumFractionDigits: 2, minimumFractionDigits: 2 })], ["Total RMB", ot.rmb.toLocaleString("en-MY", { maximumFractionDigits: 0 })]].map(([k, v]) => (
                <div key={k} className="rounded-xl border border-line bg-surface-2 px-4 py-2.5"><div className="text-[12px] text-ink-3">{k}</div><div className="text-[20px] font-semibold leading-tight text-ink tabular-nums" data-k={k}>{v}</div></div>
              ))}
            </div>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[1100px] border-collapse" data-testid="io-table">
                <thead><tr><Th>Product Group</Th><Th>Product</Th><Th>Size</Th><Th>Color</Th><Th>SKU</Th><Th align="right">Quantity</Th><Th align="right">Pcs / Bag</Th><Th align="right">Total Bags</Th><Th align="right">Pcs / CBM</Th><Th align="right">CBM</Th><Th align="right">Unit Price (RMB)</Th><Th align="right">Total (RMB)</Th></tr></thead>
                <tbody>
                  {ig.rows.map((x) => { const f = x.format, dash = <span className="text-ink-3">–</span>; return (
                    <tr key={x.sku} data-testid="io-row" data-sku={x.sku}>
                      <Td className="max-w-[150px] truncate" title={f?.group}>{f?.group || dash}</Td>
                      <Td className="max-w-[220px] truncate" title={f?.product || x.product}>{f?.product || x.product}</Td>
                      <Td className="whitespace-nowrap">{(f ? f.size : x.variation) || dash}</Td>
                      <Td className="whitespace-nowrap">{f?.color || dash}</Td>
                      <Td className="font-mono text-[12px]">{x.sku}</Td>
                      <Td align="right" className="font-semibold" data-k="qty">{fmtInt(x.qty)}</Td>
                      <Td align="right">{f ? fmtInt(f.bag) : dash}</Td>
                      <Td align="right">{f ? (x.qty / f.bag).toLocaleString("en-MY", { maximumFractionDigits: 2 }) : dash}</Td>
                      <Td align="right">{f ? fmtInt(f.cbm) : dash}</Td>
                      <Td align="right">{f ? (x.qty / f.cbm).toFixed(2) : dash}</Td>
                      <Td align="right">{f ? f.price.toFixed(2) : dash}</Td>
                      <Td align="right" className="font-medium">{f ? (x.qty * f.price).toLocaleString("en-MY", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : dash}</Td>
                    </tr>); })}
                  {!ig.rows.length && <tr><Td colSpan={12} className="py-8 text-center text-ink-3">{iq ? "Nothing matches." : "Nothing to order right now."}</Td></tr>}
                </tbody>
              </table>
            </div>
            <Pagination page={ig.page} pages={ig.pages} total={ilist.length} pageSize={ig.pageSize} size={isize} hrefFor={(p) => href("/inventory/stock-movement", { ...keep, ipage: p })} sizeHrefFor={(z) => href("/inventory/stock-movement", { ...keep, isize: String(z), ipage: undefined })} />
            <details className="border-t border-line px-5 py-3 text-[13px] text-ink-2" data-testid="io-peaks">
              <summary className="cursor-pointer text-ink-3">Peak Days Used</summary>
              <ul className="mt-2 grid gap-x-6 gap-y-1 sm:grid-cols-2">{EVENTS.map((e) => <li key={e} className="flex justify-between gap-3"><span>{EVENT_SHORT[e]}</span><span className="font-medium tabular-nums">{planAll.uplift[e].factor.toFixed(2)}x{!planAll.uplift[e].measured && <span className="ml-1 font-normal text-ink-3">(default)</span>}</span></li>)}</ul>
            </details>
          </Card>
          <Card>
            <CardHeader title="Inventory In Transit" action={<div className="flex flex-wrap items-start justify-end gap-2"><TransitRemove orders={planAll.transit.map((t) => t.order)} readOnly={user.readOnly} /><UploadTransit readOnly={user.readOnly} /></div>} />
            <p className="px-5 pb-3 text-[13px] text-ink-3" data-testid="tr-note">Stock on its way. Choose the expected inbound date of each order; Inventory Order counts it from that day. It leaves this list when the same order number is uploaded in Upload New Inventory.</p>
            <div className="overflow-x-auto">
              <TransitTable rows={planAll.transit.map((t) => ({ order: t.order, skus: t.skus, pieces: t.pieces, cost: t.cost, date: t.date, counted: t.counted, countedLabel: fmtDayLabel(t.counted), items: t.items }))} readOnly={user.readOnly} />
            </div>
          </Card>
          <details className="rounded-xl border border-line bg-surface px-5 py-3 text-[13px] text-ink-2" data-testid="sm-check">
            <summary className="cursor-pointer font-medium text-ink">Data Check</summary>
            <ul className="mt-2 space-y-1">
              <li>Purchases: {fmtInt(c.inboundRows)} rows, {c.inboundOrders} orders, inbound {c.firstInbound ? fmtDayLabel(c.firstInbound) : "–"} to {c.lastInbound ? fmtDayLabel(c.lastInbound) : "–"}.{c.lastUpload ? ` Last upload: ${c.lastUpload.name ?? "file"}${c.lastUpload.skipped ? `, ${c.lastUpload.skipped} rows skipped (no date or bad data)` : ""}.` : ""}</li>
              <li data-testid="sm-bundles">Bundles: {c.bundles.sets ? `${fmtInt(c.bundles.sets)} bundle SKUs saved${c.bundles.lastUpload ? ` (last file: ${c.bundles.lastUpload.name ?? "file"})` : ""}; ${fmtInt(c.bundles.lines)} order lines were opened into their parts.` : "none uploaded yet, so bundle SKUs on orders show as SKUs not in the purchase file (Upload Bundle SKU)."} FBS- and SH- at the start of a SKU are read as the same SKU without it. {c.alternates ? `${fmtInt(c.alternates)} alternate SKUs saved.` : "No alternate SKUs uploaded yet."}</li>
              <li>Orders start: TikTok {c.firstTikTok ? fmtDayLabel(c.firstTikTok) : "none"} · Shopee {c.firstShopee ? fmtDayLabel(c.firstShopee) : "none"}. Stock is only right if orders cover the whole time since the first inbound.</li>
              <li>Pieces up to this date: sold {fmtInt(c.units.sold)} · put back after cancel {fmtInt(c.units.cancelledBack)} · Failed Delivery back {fmtInt(c.units.failedBack)} · Returned back {fmtInt(c.units.returnedBack)}.</li>
              {c.notYetStocked > 0 && <li className="text-warn">{fmtInt(c.notYetStocked)} pcs were sold before any stock was recorded (shown as zero stock until the next inbound covers them).</li>}
              {c.unknown.length > 0 && <li className="text-warn" data-testid="sm-unknown">SKUs on orders but not in the purchase file ({c.unknown.length}): {c.unknown.map((u) => `${u.sku} (${u.units})`).join(", ")}. If one is the same product written another way, add it with Upload Alternate SKU.</li>}
            </ul>
            <div className="mt-3 border-t border-line pt-3" data-testid="sm-parcels">
              <p className="font-medium text-ink">Failed Delivery And Returned: What The Platforms Say</p>
              <p className="mt-1">A failed delivery comes back only when TikTok says &ldquo;returned to the seller&rdquo; or Shopee says RETURNED. A customer return comes back only when the return is completed (TikTok) or its parcel is delivered (Shopee).{c.parcels.lastCheck ? ` Last asked: ${new Date(c.parcels.lastCheck).toLocaleString("en-MY", { timeZone: "Asia/Kuala_Lumpur", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}.` : " Not asked yet."}</p>
              {c.parcels.rows.length > 0 && <ul className="mt-1.5 grid gap-x-6 sm:grid-cols-2">{c.parcels.rows.map((x) => <li key={x.label}>{x.label}: <span className="font-medium text-ink">{fmtInt(x.n)}</span></li>)}</ul>}
              {c.parcels.waitingPieces > 0 && <p className="mt-1.5 text-warn" data-testid="sm-waiting">{fmtInt(c.parcels.waitingPieces)} pcs of cancelled orders are waiting for the platform (nothing is put back for them yet).{c.parcels.waitingTop.length > 0 && <> Most waiting: {c.parcels.waitingTop.map((w) => `${w.sku} (${fmtInt(w.n)})`).join(", ")}.</>}</p>}
              
            </div>
            <div className="mt-3 border-t border-line pt-3" data-testid="sm-statuses">
              <p className="font-medium text-ink">Status Words In Your Orders (what the rules read)</p>
              {c.statuses.map((g) => (
                <p key={g.label} className="mt-1.5"><span className="text-ink-3">{g.label}:</span> {g.items.length ? g.items.map((i) => `${i.k} (${fmtInt(i.n)})`).join(" · ") : "none"}</p>
              ))}
            </div>
          </details>
        </>
      )}
    </div>
  );
}
