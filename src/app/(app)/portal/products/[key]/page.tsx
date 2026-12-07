import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ChevronDown, ExternalLink, Search } from "lucide-react";
import { gate } from "@/lib/gate";
import { mayEditContacts } from "@/lib/auth";
import { isProductKey, productName } from "@/lib/products/catalog";
import { loadPortalProduct, resolvePortalRange, type Kpi, type PContent, type PCreator, type Split } from "@/lib/portal/product";
import { LIFETIME_FROM } from "@/lib/range";
import { fmtDayLabel, todayKL } from "@/lib/time";
import { href, one, type SP } from "@/lib/url";
import { pageOf, sizeFrom } from "@/lib/paging";
import { maskPhone } from "@/lib/whatsapp";
import { Card, PageHeader } from "@/components/ui/primitives";
import { ChangePill } from "@/components/ui/stat-tile";
import { Pagination } from "@/components/ui/pagination";
import { DatesPicker } from "@/components/ui/range-picker";
import { SalesChart } from "@/components/portal/sales-chart";
import { WhatsAppEdit } from "@/components/portal/whatsapp-edit";
import { cn, fmtRM } from "@/lib/utils";

export const metadata: Metadata = { title: "Affiliate Portal" };
const num = (n: number) => n.toLocaleString("en-MY");
const CREATOR_F = [["all", "All"], ["selling", "Selling"], ["nosale", "No Sale"], ["pending", "Pending"]] as const;
const CONTENT_F = [["all", "All"], ["selling", "Selling"], ["best", "Best Selling"], ["steady", "Steady"], ["fading", "Fading"], ["quiet", "Quiet"], ["nosale", "No Sale"]] as const;
const STATUS_TONE: Record<string, string> = { Growing: "bg-good-soft text-good", New: "bg-good-soft text-good", Steady: "bg-brand-soft text-brand", Fading: "bg-warn-soft text-warn", Quiet: "bg-surface-2 text-ink-3", "No Sale": "bg-critical-soft text-critical", Pending: "bg-surface-2 text-ink-2" };

function Tile({ label, value, k, sub, money, testId }: { label: string; value: string; k?: Kpi | null; sub?: React.ReactNode; money?: boolean; testId: string }) {
  void money;
  return (
    <div className="rounded-xl border border-line bg-surface p-4 shadow-elev-1" data-testid={testId}>
      <p className="text-[12.5px] font-medium text-ink-3">{label}</p>
      <p className="mt-1 flex flex-wrap items-center gap-x-2"><span className="tnum text-[22px] leading-7 font-semibold text-ink" data-testid={`${testId}-v`}>{value}</span>{k && k.prev != null && <ChangePill now={k.now} before={k.prev} />}</p>
      {sub && <div className="mt-1.5 text-[12px] text-ink-3">{sub}</div>}
    </div>
  );
}
function Breakdown({ s, mix = true }: { s: Split; mix?: boolean }) {
  const parts: [string, number, string][] = [["V", s.V, "Video"], ["L", s.L, "LIVE"], ...(mix ? [["LV", s.LV, "Video and LIVE"] as [string, number, string]] : [])];
  return (
    <span className="flex flex-wrap gap-1.5" data-testid="pp-split">
      {parts.map(([k, n, t]) => <span key={k} title={t} className="tnum inline-flex items-center gap-1 rounded-md bg-surface-2 px-1.5 leading-5"><b className="font-semibold text-ink-2">{k}</b>{num(n)}</span>)}
      {!!s.none && <span className="tnum inline-flex items-center rounded-md bg-surface-2 px-1.5 leading-5" title="Got a sample, nothing posted or sold">Sample only {num(s.none)}</span>}
    </span>
  );
}
const kOf = (now: Split, prev: Split | null): Kpi => ({ now: now.total, prev: prev?.total ?? null });
const chans = (c: PCreator) => (c.mix === "LV" ? (["V", "L"] as const) : c.mix === "L" ? (["L"] as const) : c.mix === "V" ? (["V"] as const) : ([] as const));
function ByCh({ c, v, fmt }: { c: PCreator; v: { V: number; L: number }; fmt: (n: number) => string }) {
  // Only the channels that have something; never a "0" next to a number.
  const ch = chans(c).filter((k) => v[k] > 0);
  if (!ch.length) return <span className="tnum text-ink-3">{chans(c).length ? fmt(0) : "–"}</span>;
  return <span className="flex flex-col">{ch.map((k) => <span key={k} className="tnum"><span className="mr-1 text-[11px] font-semibold text-ink-3">{k}</span>{fmt(v[k])}</span>)}</span>;
}

export default async function PortalProductPage({ params, searchParams }: { params: Promise<{ key: string }>; searchParams: Promise<SP> }) {
  const { user, denied } = await gate("aff_portal", "Affiliate Portal");
  if (denied) return denied;
  const { key } = await params;
  if (!isProductKey(key)) notFound();
  const sp = await searchParams;
  const today = todayKL();
  const range = resolvePortalRange(one(sp.from), one(sp.to), today, LIFETIME_FROM);
  const d = await loadPortalProduct(key, range);
  const life = range.start == null;
  const canEdit = mayEditContacts(user);
  const self = `/portal/products/${encodeURIComponent(key)}`;
  const base = { from: one(sp.from), to: one(sp.to) };
  const cs = { cf: one(sp.cf), cq: one(sp.cq), cp: one(sp.cp), cs: one(sp.cs) };
  const ks = { kf: one(sp.kf), kq: one(sp.kq), kp: one(sp.kp), ks: one(sp.ks) };
  const all = { ...base, ...cs, ...ks };

  // Creators
  const cf = CREATOR_F.some(([k]) => k === cs.cf) ? cs.cf! : "all";
  const cq = (cs.cq ?? "").trim().toLowerCase().replace(/^@/, "");
  const cBase = d.creatorList.filter((c) => !cq || c.username.toLowerCase().includes(cq));
  const cCount = (f: string) => (f === "all" ? cBase.length : cBase.filter((c) => c.group === f).length);
  const cList = cf === "all" ? cBase : cBase.filter((c) => c.group === cf);
  const cSize = sizeFrom(sp, 10, "cs");
  const cPg = pageOf(cList, Number(cs.cp) || 1, cSize);
  // Content
  const kf = CONTENT_F.some(([k]) => k === ks.kf) ? ks.kf! : "all";
  const kq = (ks.kq ?? "").trim().toLowerCase();
  const kBase = d.contentList.filter((c) => !kq || c.id.toLowerCase().includes(kq));
  const kCount = (f: string) => (f === "all" ? kBase.length : kBase.filter((c) => c.status.includes(f as PContent["status"][number])).length);
  const kList = kf === "all" ? kBase : kBase.filter((c) => c.status.includes(kf as PContent["status"][number]));
  const kSize = sizeFrom(sp, 10, "ks");
  const kPg = pageOf(kList, Number(ks.kp) || 1, kSize);
  const step = d.chart.length > 1 ? Math.round((Date.parse(d.chart[1].from) - Date.parse(d.chart[0].from)) / 864e5) : 1;
  const chip = (on: boolean) => cn("inline-flex h-8 items-center gap-1.5 rounded-full border px-3 text-[12.5px] font-medium", on ? "border-brand bg-brand-soft text-brand" : "border-line bg-surface text-ink-2 hover:bg-surface-2");

  return (
    <div className="space-y-5" data-testid="portal-product">
      <PageHeader title={productName(key)} actions={<DatesPicker from={one(sp.from) ?? ""} to={one(sp.to) ?? ""} today={today} compare={false} emptyKey="30d" emptyLabel="Last 30 days" presets={["lifetime", "today", "yesterday", "7d", "14d", "30d", "90d", "this_week", "last_week", "this_month", "last_month"]} />} />

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-7">
        <Tile testId="pp-sales" label="Sales" value={fmtRM(d.kpi.sales.now)} k={d.kpi.sales} />
        <Tile testId="pp-orders" label="Orders" value={num(d.kpi.orders.now)} k={d.kpi.orders} />
        <Tile testId="pp-creators" label="Total Creators" value={num(d.creators.now.total)} k={kOf(d.creators.now, d.creators.prev)} sub={<Breakdown s={d.creators.now} />} />
        <Tile testId="pp-content" label="Total Content" value={num(d.content.now.total)} k={kOf(d.content.now, d.content.prev)} sub={<Breakdown s={d.content.now} mix={false} />} />
        <Tile testId="pp-active-creators" label="Active Creators" value={num(d.activeCreators.now.total)} k={kOf(d.activeCreators.now, d.activeCreators.prev)} sub={<Breakdown s={d.activeCreators.now} />} />
        <Tile testId="pp-active-content" label="Active Content" value={num(d.activeContent.now.total)} k={kOf(d.activeContent.now, d.activeContent.prev)} sub={<Breakdown s={d.activeContent.now} mix={false} />} />
        <Tile testId="pp-samples" label="Samples Given" value={num(d.kpi.samples.now)} k={d.kpi.samples} />
      </div>

      <Card className="px-5 py-4"><SalesChart points={d.chart} step={step} /></Card>

      <Card data-testid="pp-creators-card">
        <div className="flex flex-wrap items-center justify-between gap-3 px-5 pt-4 pb-3">
          <h2 className="text-[15px] font-semibold text-ink">Creators</h2>
          <form action={self} className="relative" data-testid="pp-creator-search">
            {Object.entries({ ...base, ...ks, cf: cs.cf, cs: cs.cs }).map(([k, v]) => v ? <input key={k} type="hidden" name={k} value={v} /> : null)}
            <Search className="pointer-events-none absolute top-2 left-2.5 size-4 text-ink-3" />
            <input name="cq" defaultValue={cs.cq ?? ""} placeholder="Find a creator" aria-label="Find a creator" className="h-8 w-56 rounded-lg border border-line-strong bg-surface pr-2 pl-8 text-[13px] text-ink outline-none focus:border-brand" />
          </form>
        </div>
        <div className="flex flex-wrap gap-2 px-5 pb-3">
          {CREATOR_F.map(([k, label]) => <Link key={k} href={href(self, { ...all, cf: k === "all" ? undefined : k, cp: undefined })} scroll={false} className={chip(cf === k)} data-testid={`pp-cf-${k}`}>{label}<span className="tnum text-ink-3">{num(cCount(k))}</span></Link>)}
        </div>
        <div className="overflow-x-auto">
          <div className="min-w-[860px]">
            <div className="grid grid-cols-[minmax(200px,1.6fr)_minmax(120px,1fr)_minmax(110px,0.9fr)_minmax(80px,0.7fr)_minmax(120px,1fr)_96px_20px] gap-3 border-y border-line bg-surface-2/50 px-5 py-2 text-[11.5px] font-medium text-ink-3">
              <span>Creator</span><span>Sample</span><span>Content</span><span className="text-right">Orders</span><span className="text-right">GMV</span><span>Status</span><span />
            </div>
            {cPg.rows.length === 0 && <p className="px-5 py-6 text-[13px] text-ink-3">No creators match.</p>}
            {cPg.rows.map((c) => (
              <details key={c.username} className="group border-b border-line" data-testid="pp-creator" data-creator={c.username} data-group={c.group}>
                <summary className="grid cursor-pointer list-none grid-cols-[minmax(200px,1.6fr)_minmax(120px,1fr)_minmax(110px,0.9fr)_minmax(80px,0.7fr)_minmax(120px,1fr)_96px_20px] items-center gap-3 px-5 py-2.5 text-[13px] hover:bg-surface-2/40 [&::-webkit-details-marker]:hidden">
                  <span className="min-w-0">
                    <span className="flex items-center gap-1.5">
                      <Link href={`/creators/${encodeURIComponent(c.username)}`} className="truncate font-semibold text-ink hover:text-brand">@{c.username}</Link>
                      {c.level != null && <span className="rounded bg-surface-2 px-1 text-[10.5px] font-semibold text-ink-2" title="TikTok creator level">Lvl {c.level}</span>}
                      <WhatsAppEdit username={c.username} phone={canEdit ? c.phone : maskPhone(c.phone)} canEdit={canEdit} />
                    </span>
                    <span className="mt-0.5 block text-[11.5px] font-semibold text-ink-3" data-testid="pp-mix" title={c.mix === "LV" ? "Video and LIVE" : c.mix === "L" ? "LIVE" : c.mix === "V" ? "Video" : "Nothing posted yet"}>{c.mix ?? "–"}</span>
                  </span>
                  <span className="min-w-0 text-[12.5px]">{c.sample ? <><span className="block truncate font-medium text-ink-2">{c.sample.sku}{c.sample.more ? <span className="text-ink-3"> +{c.sample.more}</span> : null}</span><span className="text-[11.5px] text-ink-3">{fmtDayLabel(c.sample.day)}</span></> : <span className="text-ink-3">–</span>}</span>
                  <span className="text-[12.5px]"><ByCh c={c} v={c.posted} fmt={num} />{c.posted.last && <span className="block text-[11.5px] text-ink-3">Last {fmtDayLabel(c.posted.last)}</span>}</span>
                  <span className="text-right text-[12.5px]" data-testid="pp-c-orders"><ByCh c={c} v={c.orders} fmt={num} /></span>
                  <span className="text-right text-[12.5px]" data-testid="pp-c-gmv" data-total={(c.gmv.V + c.gmv.L).toFixed(2)}><ByCh c={c} v={c.gmv} fmt={fmtRM} />{!life && c.group === "selling" && <span className="mt-0.5 inline-block"><ChangePill now={c.gmv.V + c.gmv.L} before={c.prevGmv} /></span>}</span>
                  <span><span className={cn("rounded-full px-2 py-0.5 text-[11.5px] font-semibold", STATUS_TONE[c.status])} data-testid="pp-status">{c.status}</span></span>
                  <ChevronDown className="size-4 text-ink-3 transition group-open:rotate-180" />
                </summary>
                <div className="bg-surface-2/40 px-5 py-3">
                  {c.content.length === 0 ? <p className="text-[12.5px] text-ink-3">No content posted for this product yet.</p> : (
                    <ul className="max-w-[640px] space-y-1 text-[12.5px]">
                      <li className="grid grid-cols-[minmax(160px,1fr)_90px_90px_100px] gap-3 text-[11px] font-medium text-ink-3"><span>Content</span><span>Posted</span><span className="text-right">Orders</span><span className="text-right">GMV</span></li>
                      {c.content.map((v) => (
                        <li key={v.id} className="grid grid-cols-[minmax(160px,1fr)_90px_90px_100px] items-center gap-3" data-testid="pp-c-video" data-video={v.id} data-orders={v.orders} data-gmv={v.gmv.toFixed(2)}>
                          <a href={v.url} target="_blank" rel="noopener noreferrer" className="inline-flex min-w-0 items-center gap-1 font-mono text-[12px] font-medium text-brand hover:underline"><span className="rounded bg-surface px-1 font-sans text-[10.5px] font-semibold text-ink-3">{v.ch}</span><span className="truncate">{v.id}</span><ExternalLink className="size-3 shrink-0" /></a>
                          <span className="text-ink-3">{v.day ? fmtDayLabel(v.day) : "–"}</span>
                          <span className="tnum text-right text-ink-2">{num(v.orders)} {v.orders === 1 ? "order" : "orders"}</span>
                          <span className="tnum text-right font-medium text-ink">{fmtRM(v.gmv)}</span>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </details>
            ))}
          </div>
        </div>
        <Pagination page={cPg.page} pages={cPg.pages} total={cList.length} pageSize={cPg.pageSize} size={cSize} hrefFor={(n) => href(self, { ...all, cp: n > 1 ? n : undefined })} sizeHrefFor={(z) => href(self, { ...all, cs: z === 10 ? undefined : z, cp: undefined })} />
      </Card>

      <Card data-testid="pp-content-card">
        <div className="flex flex-wrap items-center justify-between gap-3 px-5 pt-4 pb-3">
          <h2 className="text-[15px] font-semibold text-ink">Content</h2>
          <form action={self} className="relative" data-testid="pp-content-search">
            {Object.entries({ ...base, ...cs, kf: ks.kf, ks: ks.ks }).map(([k, v]) => v ? <input key={k} type="hidden" name={k} value={v} /> : null)}
            <Search className="pointer-events-none absolute top-2 left-2.5 size-4 text-ink-3" />
            <input name="kq" defaultValue={ks.kq ?? ""} placeholder="Find a video ID" aria-label="Find a video ID" className="h-8 w-56 rounded-lg border border-line-strong bg-surface pr-2 pl-8 text-[13px] text-ink outline-none focus:border-brand" />
          </form>
        </div>
        <div className="flex flex-wrap gap-2 px-5 pb-3">
          {CONTENT_F.map(([k, label]) => <Link key={k} href={href(self, { ...all, kf: k === "all" ? undefined : k, kp: undefined })} scroll={false} className={chip(kf === k)} data-testid={`pp-kf-${k}`}>{label}<span className="tnum text-ink-3">{num(kCount(k))}</span></Link>)}
        </div>
        <div className="overflow-x-auto">
          <div className="min-w-[680px]">
            <div className="grid grid-cols-[minmax(200px,1.5fr)_minmax(140px,1fr)_90px_minmax(130px,1fr)] gap-3 border-y border-line bg-surface-2/50 px-5 py-2 text-[11.5px] font-medium text-ink-3"><span>Content</span><span>Creator</span><span className="text-right">Orders</span><span className="text-right">GMV</span></div>
            {kPg.rows.length === 0 && <p className="px-5 py-6 text-[13px] text-ink-3">No content matches.</p>}
            {kPg.rows.map((v) => (
              <div key={v.id} className="grid grid-cols-[minmax(200px,1.5fr)_minmax(140px,1fr)_90px_minmax(130px,1fr)] items-center gap-3 border-b border-line px-5 py-2.5 text-[13px]" data-testid="pp-content-row" data-video={v.id} data-orders={v.orders} data-gmv={v.gmv.toFixed(2)}>
                <span className="min-w-0"><a href={v.url} target="_blank" rel="noopener noreferrer" className="inline-flex max-w-full items-center gap-1 font-mono text-[12.5px] font-medium text-brand hover:underline"><span className="rounded bg-surface-2 px-1 font-sans text-[10.5px] font-semibold text-ink-3">{v.ch}</span><span className="truncate">{v.id}</span><ExternalLink className="size-3 shrink-0" /></a><span className="block text-[11.5px] text-ink-3">{v.day ? `Posted ${fmtDayLabel(v.day)}` : ""}</span></span>
                <Link href={href(self, { ...all, cq: v.creator, cf: undefined, cp: undefined })} scroll={false} className="truncate font-medium text-ink-2 hover:text-brand">@{v.creator}</Link>
                <span className="tnum text-right">{num(v.orders)}</span>
                <span className="tnum flex flex-wrap items-center justify-end gap-1.5 text-right font-medium">{fmtRM(v.gmv)}{!life && (v.prevGmv ?? 0) > 0 && <ChangePill now={v.gmv} before={v.prevGmv} />}</span>
              </div>
            ))}
          </div>
        </div>
        <Pagination page={kPg.page} pages={kPg.pages} total={kList.length} pageSize={kPg.pageSize} size={kSize} hrefFor={(n) => href(self, { ...all, kp: n > 1 ? n : undefined })} sizeHrefFor={(z) => href(self, { ...all, ks: z === 10 ? undefined : z, kp: undefined })} />
      </Card>
    </div>
  );
}
