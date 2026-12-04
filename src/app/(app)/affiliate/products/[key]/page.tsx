import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft, ChevronRight, Clapperboard, ExternalLink, Gift, Package, Radio, ShoppingBag, UsersRound, Wallet } from "lucide-react";
import { gate } from "@/lib/gate";
import { hasSyncedData } from "@/lib/creators/load";
import { parseRange } from "@/lib/creators/params";
import { resolvePeriod } from "@/lib/products/analysis";
import { loadProductDetail, type DetailCreator, type DetailVideo } from "@/lib/products/detail";
import { isProductKey, UNMAPPED } from "@/lib/products/catalog";
import { fmtDayLabel, fmtFullDay, todayKL } from "@/lib/time";
import { href, one, type SP } from "@/lib/url";
import { LIFETIME_FROM } from "@/lib/range";
import { pageOf, sizeFrom } from "@/lib/paging";
import { buttonClasses, Card, EmptyState, PageHeader } from "@/components/ui/primitives";
import { ChangePill, StatTile } from "@/components/ui/stat-tile";
import { ChipCount, chipClass } from "@/components/ui/crm";
import { Status } from "@/components/ui/status";
import { InfoTip } from "@/components/ui/info-tip";
import { Pagination } from "@/components/ui/pagination";
import { PeriodPicker } from "@/components/products/period-picker";
import { Avatar } from "@/components/creators/avatar";
import { OpenPanelButton } from "@/components/creators/open-panel-button";
import { cn, fmtRM } from "@/lib/utils";

export const metadata: Metadata = { title: "Product" };

const SIZE = 50;
const GRID = "lg:grid-cols-[minmax(240px,1.6fr)_96px_96px_80px_minmax(120px,0.9fr)_28px]";
const VGRID = "sm:grid-cols-[minmax(150px,1fr)_110px_minmax(120px,1fr)_70px_100px]";
const SHOW = [
  { key: "", label: "All" },
  { key: "selling", label: "Selling" },
  { key: "nosale", label: "Posted, No Sale" },
  { key: "sample", label: "Sample, No Video Yet" },
] as const;
type Show = (typeof SHOW)[number]["key"];
const matches = (c: DetailCreator, s: Show) =>
  s === "selling" ? c.orders > 0 : s === "nosale" ? c.videosPosted > 0 && c.orders === 0 : s === "sample" ? c.samples > 0 && c.videosPosted === 0 && c.orders === 0 : true;

/** One video (or LIVE, or orders not linked to any content) of a creator for this product. */
function VideoRow({ v }: { v: DetailVideo }) {
  return (
    <li className={cn("grid grid-cols-2 items-center gap-x-4 gap-y-1 border-t border-line px-3 py-2 text-[12.5px] first:border-t-0", VGRID)} data-testid="pd-video" data-video={v.id ?? "none"} data-orders={v.orders}>
      <span className="col-span-2 flex min-w-0 items-center gap-2 sm:col-span-1">
        {v.kind === "live" ? <Radio className="size-3.5 shrink-0 text-ink-3" /> : v.kind === "video" ? <Clapperboard className="size-3.5 shrink-0 text-ink-3" /> : <ShoppingBag className="size-3.5 shrink-0 text-ink-3" />}
        {v.id ? <span className="truncate font-mono text-[12px] text-ink-2" title={v.id}>{v.id}</span> : <span className="text-ink-3">No video or LIVE linked</span>}
        {v.url && <a href={v.url} target="_blank" rel="noopener noreferrer" className="inline-flex shrink-0 items-center gap-0.5 font-medium text-brand hover:underline" aria-label={`Open video ${v.id} on TikTok`}>TikTok<ExternalLink className="size-3" /></a>}
      </span>
      <span className="tnum text-ink-2" title={v.posted ? "Posting day from TikTok's video list" : v.firstSale ? "Not in TikTok's video list: first sale of this product shown instead" : undefined}>
        {v.kind === "live" ? "LIVE" : v.posted ? fmtDayLabel(v.posted) : v.firstSale ? <span className="text-ink-3">sold {fmtDayLabel(v.firstSale)}</span> : "–"}
      </span>
      <span className="flex flex-wrap gap-1">
        {v.older && <Status tone="brand" title="Posted before the chosen dates, still selling in them">Older Video</Status>}
        {v.kind === "video" && v.tagged && v.orders === 0 && <Status tone="neutral">Tagged, No Orders</Status>}
        {v.kind === "video" && v.listed && !v.tagged && <Status tone="neutral" title="Sold this product, but TikTok's video list does not show this product on the video">Not Tagged</Status>}
        {v.kind === "video" && !v.listed && <Status tone="warn" title="Orders name this video, but it is not in the video list TikTok gives us, so its posting day and tags are unknown">Not In Video List</Status>}
      </span>
      <span className="tnum text-right font-medium text-ink sm:text-left">{v.orders.toLocaleString("en-MY")} <span className="text-ink-3 sm:hidden">{v.orders === 1 ? "order" : "orders"}</span></span>
      <span className="tnum text-right font-semibold text-ink">{fmtRM(v.sales)}</span>
    </li>
  );
}

export default async function ProductDetailPage({ params, searchParams }: { params: Promise<{ key: string }>; searchParams: Promise<SP> }) {
  const { denied } = await gate(["creators", "products"], "Products");
  if (denied) return denied;
  const { key: rawKey } = await params;
  const key = decodeURIComponent(rawKey);
  const sp = await searchParams;
  const raw = Object.fromEntries(Object.entries(sp).map(([k, v]) => [k, one(v)]));
  const back = href("/affiliate/products", { from: raw.from || undefined, to: raw.to || undefined });
  if (!isProductKey(key) && key !== UNMAPPED) {
    return (
      <div className="space-y-5">
        <PageHeader title="Product" />
        <Card><EmptyState icon={<Package className="size-5" />} title="This product does not exist" action={<Link href={back} className={buttonClasses({ variant: "primary" })}>Back To Products</Link>} /></Card>
      </div>
    );
  }
  if (!(await hasSyncedData())) {
    return <div className="space-y-5"><PageHeader title="Product" /><Card><EmptyState icon={<Package className="size-5" />} title="No TikTok data yet" description="Run Data Sync first." /></Card></div>;
  }

  const { period } = await resolvePeriod(parseRange(raw));
  const d = await loadProductDetail(key, period);
  const show = (SHOW.find((x) => x.key === raw.show)?.key ?? "") as Show;
  const q = (raw.q ?? "").toLowerCase().trim().replace(/^@/, "");
  const list = d.creators.filter((c) => matches(c, show) && (!q || c.creator.toLowerCase().includes(q)));
  const size = sizeFrom(sp, SIZE);
  const pg = pageOf(list, Math.max(1, Number(raw.page) || 1), size);
  const keep = { from: raw.from || undefined, to: raw.to || undefined, show: show || undefined, q: raw.q || undefined };
  const self = `/affiliate/products/${encodeURIComponent(key)}`;
  const life = period.start <= LIFETIME_FROM;
  // The same product and dates open the same figures in Creators and Content.
  const toCreators = (creator?: string) => href("/creators", { product: key, q: creator, from: period.start, to: period.end });
  const toVideos = (creator?: string) => href("/affiliate/content", { product: key, creator, tab: "dates", from: period.start, to: period.end });

  return (
    <div className="space-y-5">
      <Link href={back} className="-mb-2 inline-flex items-center gap-1 text-[12.5px] font-medium text-ink-3 hover:text-brand" data-testid="pd-back"><ArrowLeft className="size-3.5" />Products</Link>
      <PageHeader
        title={d.name}
        description="Every creator linked to this product in the chosen dates: by a sample of this product, a video that shows it, or a sale of it. Sales and orders use the portal's one definition: affiliate order lines of this product, not cancelled and not fully returned, dated by the order's Malaysia day; sales = unit price × quantity."
        subtitle={<span className="tnum" data-testid="pd-dates">{life ? "Lifetime" : <>{fmtDayLabel(period.start)} – {fmtFullDay(period.end)} · compared with {fmtDayLabel(period.prevStart)} – {fmtFullDay(period.prevEnd)}</>}</span>}
        actions={<><Link href={toCreators()} className={buttonClasses({ size: "sm" })} data-testid="pd-all-creators"><UsersRound className="size-3.5" />Creators Screen</Link><Link href={toVideos()} className={buttonClasses({ size: "sm" })} data-testid="pd-all-videos"><Clapperboard className="size-3.5" />Content Screen</Link><PeriodPicker from={raw.from ?? ""} to={raw.to ?? ""} today={todayKL()} /></>}
      />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5" data-testid="pd-kpis">
        <StatTile icon={Wallet} label="Sales" value={fmtRM(d.totals.sales.now)} change={life ? undefined : <ChangePill now={d.totals.sales.now} before={d.totals.sales.prev} />} note={life ? undefined : `was ${fmtRM(d.totals.sales.prev)}`} testId="pd-sales" />
        <StatTile icon={ShoppingBag} label="Orders" value={d.totals.orders.now.toLocaleString("en-MY")} change={life ? undefined : <ChangePill now={d.totals.orders.now} before={d.totals.orders.prev} />} note={life ? undefined : `was ${d.totals.orders.prev.toLocaleString("en-MY")}`} testId="pd-orders" />
        <StatTile icon={UsersRound} label="Creators Selling" value={d.totals.sellers.toLocaleString("en-MY")} note={`${d.creators.length.toLocaleString("en-MY")} linked in all`} />
        <StatTile icon={Clapperboard} label="Videos Posted" value={d.totals.videos.toLocaleString("en-MY")} note="tagged with this product" />
        <StatTile icon={Gift} label="Samples Given" value={d.totals.samples.toLocaleString("en-MY")} note="of this product" className="col-span-2 lg:col-span-1" />
      </div>

      <Card className="overflow-hidden" data-testid="pd-creators">
        <div className="flex flex-wrap items-center gap-2 border-b border-line px-4 py-3">
          <h2 className="mr-auto flex items-center gap-1.5 text-[14px] font-semibold text-ink">Creators<InfoTip label="Who is listed">A creator is listed when, in the chosen dates, they received a sample of this product, posted a video that shows it, or made a sale of it. Samples count only when the sample&apos;s own SKU is this product. Open a row to see its videos, most orders first, including videos with no orders and older videos that still sold in these dates.</InfoTip></h2>
          <nav aria-label="Show" className="flex flex-wrap gap-1.5" data-testid="pd-show">
            {SHOW.map((x) => <Link key={x.key || "all"} href={href(self, { ...keep, show: x.key || undefined, page: undefined })} scroll={false} aria-current={show === x.key ? "page" : undefined} className={chipClass(show === x.key)}>{x.label}<ChipCount n={d.creators.filter((c) => matches(c, x.key)).length} /></Link>)}
          </nav>
          <form action={self} className="flex items-center">
            {raw.from && <input type="hidden" name="from" value={raw.from} />}{raw.to && <input type="hidden" name="to" value={raw.to} />}{show && <input type="hidden" name="show" value={show} />}
            <input name="q" defaultValue={raw.q ?? ""} placeholder="Find a creator" aria-label="Find a creator" data-testid="pd-search" className="h-8 w-44 rounded-lg border border-line-strong bg-surface px-2.5 text-[13px] outline-none focus:border-brand focus:ring-3 focus:ring-brand/15" />
          </form>
        </div>
        {list.length === 0 ? <EmptyState icon={<UsersRound className="size-5" />} title="No creators here" description={q || show ? "Clear the search or choose All." : "Nobody had a sample, video or sale of this product in these dates."} /> : (
          <>
            <div className={cn("hidden gap-x-4 border-b border-line bg-surface-2/60 px-5 py-2 text-[11.5px] font-medium tracking-wide text-ink-3 lg:grid", GRID)} aria-hidden>
              <span>Creator</span><span>Samples</span><span>Videos Posted</span><span>Orders</span><span>Sales</span><span />
            </div>
            <ul>
              {pg.rows.map((c) => (
                <li key={c.creator} className="border-b border-line last:border-b-0" data-testid="pd-row" data-creator={c.creator}>
                  <details className="group">
                    <summary className={cn("grid cursor-pointer list-none grid-cols-2 items-center gap-x-4 gap-y-1.5 px-5 py-3 transition-colors hover:bg-surface-2/50 [&::-webkit-details-marker]:hidden", GRID)}>
                      <span className="col-span-2 flex min-w-0 items-center gap-3 lg:col-span-1">
                        <Avatar name={c.creator} size={32} />
                        <span className="min-w-0">
                          <span className="block truncate text-[13.5px] font-semibold text-ink">@{c.creator}</span>
                          <span className="flex flex-wrap items-center gap-x-1.5 text-[11.5px] text-ink-3">
                            {[c.via.sale && "sold", c.via.video && "posted", c.via.sample && "sample"].filter(Boolean).join(" · ")}
                            {c.otherProducts > 0 && <span title="Other products this creator sold in these dates (not counted here)">· sells {c.otherProducts} other product{c.otherProducts === 1 ? "" : "s"}</span>}
                          </span>
                        </span>
                      </span>
                      <span className="tnum text-[13px] text-ink" data-testid="pd-samples"><span className="mr-1 text-ink-3 lg:hidden">Samples</span>{c.samples}{c.samplesBefore > 0 && <span className="text-[11.5px] text-ink-3"> +{c.samplesBefore} before</span>}</span>
                      <span className="tnum text-[13px] text-ink"><span className="mr-1 text-ink-3 lg:hidden">Videos</span>{c.videosPosted}</span>
                      <span className="tnum text-[13px] font-medium text-ink" data-testid="pd-orders-cell"><span className="mr-1 font-normal text-ink-3 lg:hidden">Orders</span>{c.orders.toLocaleString("en-MY")}</span>
                      <span className="tnum text-[13px]" data-testid="pd-sales-cell"><b className="font-semibold text-ink">{fmtRM(c.sales)}</b>{c.prevSales > 0 && <span className="block text-[11.5px] text-ink-3">was {fmtRM(c.prevSales)}</span>}</span>
                      <ChevronRight className="hidden size-4 text-ink-3 transition-transform group-open:rotate-90 lg:block" />
                    </summary>
                    <div className="px-5 pb-3 lg:pl-[64px]">
                      <div className="flex items-center justify-between pb-1.5 text-[12px] text-ink-3">
                        <span>{c.videos.length ? `${c.videos.length} video${c.videos.length === 1 ? "" : "s"} or LIVE, most orders first` : "No videos for this product in these dates."}</span>
                        <span className="flex items-center gap-3">
                          <Link href={toCreators(c.creator)} className="font-medium text-brand hover:underline" data-testid="pd-to-creators">In Creators</Link>
                          <Link href={toVideos(c.creator)} className="font-medium text-brand hover:underline" data-testid="pd-to-content">In Content</Link>
                          <OpenPanelButton username={c.creator} label="Creator details" className="font-medium text-brand hover:underline" />
                        </span>
                      </div>
                      {c.videos.length > 0 && (
                        <ul className="overflow-hidden rounded-lg border border-line bg-surface-2/40" data-testid="pd-videos">
                          <li className={cn("hidden gap-x-4 px-3 py-1.5 text-[11px] font-medium tracking-wide text-ink-3 sm:grid", VGRID)} aria-hidden><span>Video ID</span><span>Posted</span><span /><span>Orders</span><span className="text-right">Sales</span></li>
                          {c.videos.map((v) => <VideoRow key={`${v.kind}:${v.id ?? "none"}`} v={v} />)}
                        </ul>
                      )}
                    </div>
                  </details>
                </li>
              ))}
            </ul>
            <div className="border-t border-line"><Pagination page={pg.page} pages={pg.pages} total={list.length} pageSize={pg.pageSize} size={size} hrefFor={(n) => href(self, { ...keep, page: n > 1 ? n : undefined, size: size === SIZE ? undefined : size })} sizeHrefFor={(z) => href(self, { ...keep, size: z === SIZE ? undefined : z })} /></div>
          </>
        )}
      </Card>
    </div>
  );
}
