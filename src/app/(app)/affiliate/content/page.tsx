import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { CalendarDays, ExternalLink, LayoutGrid, Rocket, Rows3, Video } from "lucide-react";
import { ClipboardList, Clapperboard, Radio } from "lucide-react";
import { gate } from "@/lib/gate";
import { hasSyncedData } from "@/lib/creators/load";
import { loadContent, type VideoRow } from "@/lib/affiliate/content-load";
import { CLASSES } from "@/lib/affiliate/content";
import { href, one, type SP } from "@/lib/url";
import { ChangePill, StatTile } from "@/components/ui/stat-tile";
import { InfoTip } from "@/components/ui/info-tip";
import { VIDEO_ICON } from "@/components/ui/icon-set";
import { Flame, PlayCircle, TrendingDown, Wallet } from "lucide-react";
import { buttonClasses, Card, CardHeader, EmptyState, PageHeader } from "@/components/ui/primitives";
import { ChipCount, chipClass, rowActionClass } from "@/components/ui/crm";
import { Status } from "@/components/ui/status";
import { TabLinks } from "@/components/ui/tab-links";
import { Avatar } from "@/components/creators/avatar";
import { UrlSearch } from "@/components/ui/url-search";
import { ProductPick } from "@/components/ui/product-pick";
import { Pagination } from "@/components/ui/pagination";
import { PeriodPicker } from "@/components/products/period-picker";
import { creatorFilter, type CreatorFilter } from "@/lib/affiliate/filters";
import { loadVideosInDates } from "@/lib/affiliate/content-dates";
import { resolvePeriod } from "@/lib/products/analysis";
import { parseRange } from "@/lib/creators/params";
import { isProductKey, PRODUCTS, productName, UNMAPPED } from "@/lib/products/catalog";
import { pageOf, sizeFrom } from "@/lib/paging";
import { fmtDayLabel, fmtFullDay, todayKL } from "@/lib/time";
import { LIFETIME_FROM } from "@/lib/range";
import { OpenPanelButton, OpenProductButton, OpenVideoButton } from "@/components/creators/open-panel-button";
import { cn, fmtCompact, fmtRM } from "@/lib/utils";

export const metadata: Metadata = { title: "Content" };
const TABS = [
  { key: "heating", label: "Heating Up", help: CLASSES[0].help },
  { key: "ready", label: "Ready For GMV Max", help: "Videos GMV Max itself calls worth boosting that are not boosted now, and that still sell (RM 50 or more in 28 days) or are proven (RM 300 or more sold in their life)." },
  { key: "fading", label: "Fading", help: CLASSES[1].help },
  { key: "stopped", label: "Stopped Selling", help: CLASSES[2].help },
] as const;
type Tab = (typeof TABS)[number]["key"];
const BAR = ["bg-brand", "bg-brand/75", "bg-brand/50", "bg-brand/30", "bg-ink-3/40"];

const pct = (now: number, before: number) => (before > 0 ? Math.round((now / before - 1) * 100) : null);

function Change({ now, before }: { now: number; before: number }) {
  const p = pct(now, before);
  if (p == null || p === 0) return null;
  return <span className={cn("tnum text-[12.5px] font-semibold", p > 0 ? "text-good" : "text-critical")}>{p > 0 ? "▲" : "▼"} {Math.abs(p)}%</span>;
}

function Act({ v, tab }: { v: VideoRow; tab: Tab }) {
  if ((tab === "heating" || tab === "ready") && v.ads?.group === "rescue") return <span className="text-[13px] text-ink-2">Ask the creator to authorize it again</span>;
  if (tab === "heating" || tab === "ready") return <Link href="/ads?tab=picks" className={rowActionClass()}><Rocket strokeWidth={1.75} className="size-3.5" />Boost In GMV Max</Link>;
  return v.creator ? <OpenPanelButton username={v.creator} label="Ask For A Fresh Video" className={rowActionClass()} /> : null;
}

const DGRID = "lg:grid-cols-[minmax(230px,1.5fr)_minmax(120px,0.8fr)_minmax(130px,1fr)_96px_72px_92px_minmax(120px,0.8fr)]";

/** Every video and LIVE of the chosen product and creator in the chosen dates (the same figures as the product screen), ranked by orders after the filters. */
async function DatedView({ raw, prod, cf }: { raw: Record<string, string | undefined>; prod: string; cf: CreatorFilter }) {
  const { period } = await resolvePeriod(parseRange(raw));
  const d = await loadVideosInDates({ start: period.start, end: period.end }, { pk: prod || undefined, creator: cf });
  const lifetime = period.start <= LIFETIME_FROM;
  const cr = cf?.q ?? "";
  const dateQ = { from: raw.from || undefined, to: raw.to || undefined };
  const keep = { tab: "dates", product: prod || undefined, creator: cr || undefined, ...dateQ };
  const size = sizeFrom(raw as never, 50);
  const pg = pageOf(d.rows, Math.max(1, Number(raw.page) || 1), size);
  const link = (pk: string) => href(`/affiliate/products/${encodeURIComponent(pk)}`, { from: period.start, to: period.end });
  const rangeText = lifetime ? "Lifetime" : `${fmtDayLabel(period.start)} – ${fmtFullDay(period.end)}`;
  return (
    <div className="space-y-5">
      <PageHeader title="Content" subtitle={<span className="tnum" data-testid="cd-dates">{rangeText}</span>}
        description="Every video and LIVE session of the chosen product and creator in the chosen dates. A video is listed when it was tagged with the product and posted in these dates (even with no orders), or when it sold in these dates (even if it was posted earlier: it is marked Older Video and is not counted as a new post). Orders and sales are those of the chosen product, from the same order lines as the Products screen."
        actions={<PeriodPicker from={raw.from ?? ""} to={raw.to ?? ""} today={todayKL()} />} />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-6" data-testid="date-kpis">
        <StatTile icon={Clapperboard} label="Videos And LIVE" value={d.totals.videos.toLocaleString("en-MY")} note="listed below" testId="cd-videos" />
        <StatTile icon={CalendarDays} label="New Posts" value={d.totals.newPosts.toLocaleString("en-MY")} note="tagged and posted in the dates" testId="cd-newposts" />
        <StatTile icon={ClipboardList} tone="warn" label="With 0 Orders" value={d.totals.zeroOrders.toLocaleString("en-MY")} note="no orders in the dates" testId="cd-zero" />
        <StatTile icon={Video} label="Older Videos Sold" value={d.totals.older.toLocaleString("en-MY")} note="posted before, sold in the dates" testId="cd-older" />
        <StatTile icon={Wallet} tone="good" label="Orders" value={d.totals.orders.toLocaleString("en-MY")} note="linked to a video or LIVE" testId="cd-orders" />
        <StatTile icon={Wallet} tone="good" label="Sales" value={fmtRM(d.totals.sales)} note="of those orders" testId="cd-sales" />
      </div>

      <Card className="overflow-hidden" data-testid="date-videos">
        <div className="space-y-3 border-b border-line px-5 py-3">
          <nav aria-label="Video lists" className="flex flex-wrap items-center gap-1.5" data-testid="content-tabs">
            <span className={chipClass(true)} aria-current="page" data-testid="tab-dates"><CalendarDays className="size-3.5" aria-hidden />In These Dates<ChipCount n={d.totals.videos} /></span>
            {TABS.map((t) => (
              <Link key={t.key} href={href("/affiliate/content", { tab: t.key === "heating" ? undefined : t.key, product: prod || undefined, creator: cr || undefined })} scroll={false} title={t.help} className={chipClass(false)}>
                {(() => { const I = VIDEO_ICON[t.key]; return I ? <I className="size-3.5" aria-hidden /> : null; })()}{t.label}
              </Link>
            ))}
          </nav>
          <div className="flex flex-wrap items-center gap-2" data-testid="content-filters">
            <ProductPick options={PRODUCTS.map((x) => [x.key, x.name] as const)} value={prod} param="product" label="Product" allLabel="All Products" />
            <UrlSearch placeholder="Find a creator" param="creator" testId="content-creator" />
            {(prod || cr) && <Link href={href("/affiliate/content", { tab: "dates", ...dateQ })} className="text-[12.5px] font-semibold text-brand hover:underline">Clear Filters</Link>}
            <span className="ml-auto text-[12.5px] text-ink-3" data-testid="cd-showing">{prod ? productName(prod) : "All products"}{cr ? ` · @${cr}` : ""}</span>
          </div>
        </div>
        {d.rows.length === 0 ? <EmptyState icon={<Video className="size-5" />} title="No videos here in these dates" description="Choose other dates, or clear the product or creator." /> : (
          <>
            <div className={cn("hidden gap-x-4 border-b border-line bg-surface-2/60 px-5 py-2 text-[11.5px] font-medium tracking-wide text-ink-3 lg:grid", DGRID)} aria-hidden>
              <span>Video</span><span>Creator</span><span>Product</span><span>Posted</span><span>Orders</span><span>Sales</span><span />
            </div>
            <ul data-testid="date-rows">
              {pg.rows.map((v) => (
                <li key={`${v.kind}:${v.id}`} className={cn("grid grid-cols-2 items-center gap-x-4 gap-y-1 border-b border-line px-5 py-2.5 text-[13px] transition-colors last:border-b-0 hover:bg-surface-2/40", DGRID)} data-testid="date-row" data-video={v.id} data-kind={v.kind} data-orders={v.orders} data-sales={v.sales.toFixed(2)}>
                  <div className="col-span-2 min-w-0 lg:col-span-1">
                    <p className="flex min-w-0 items-center gap-1.5">
                      {v.kind === "live" ? <Radio className="size-3.5 shrink-0 text-ink-3" /> : <Clapperboard className="size-3.5 shrink-0 text-ink-3" />}
                      <span className="truncate font-mono text-[12px] text-ink-2" title={v.id}>{v.id}</span>
                      {v.url && <a href={v.url} target="_blank" rel="noopener noreferrer" className="inline-flex shrink-0 items-center gap-0.5 text-[12px] font-medium text-brand hover:underline" aria-label={`Open video ${v.id} on TikTok`}>TikTok<ExternalLink className="size-3" /></a>}
                    </p>
                    {v.title && <p className="mt-0.5 line-clamp-1 text-[12px] text-ink-3">{v.title}</p>}
                  </div>
                  <div className="min-w-0">{v.creator ? <Link href={href("/creators", { q: v.creator, product: prod || undefined, from: period.start, to: period.end })} className="flex items-center gap-1.5 font-medium text-ink hover:text-brand" data-testid="date-creator"><Avatar name={v.creator} size={20} /><span className="truncate">@{v.creator}</span></Link> : "–"}</div>
                  <div className="min-w-0 text-[12.5px] text-ink-2" data-testid="date-product">{v.products.filter((x) => x !== "excluded").slice(0, 2).map((x, i) => <span key={x}>{i > 0 && ", "}<Link href={link(x)} className="hover:text-brand hover:underline">{productName(x)}</Link></span>)}{v.products.length > 2 && <span className="text-ink-3"> +{v.products.length - 2}</span>}</div>
                  <div className="tnum text-ink-2">{v.kind === "live" ? "LIVE" : v.posted ? fmtDayLabel(v.posted) : v.firstSale ? <span className="text-ink-3" title="Not in TikTok's video list: the first sale day is shown instead">sold {fmtDayLabel(v.firstSale)}</span> : "–"}</div>
                  <div className="tnum font-medium text-ink"><span className="mr-1 text-ink-3 lg:hidden">Orders</span>{v.orders.toLocaleString("en-MY")}</div>
                  <div className="tnum font-semibold text-ink">{fmtRM(v.sales)}</div>
                  <div className="col-span-2 flex flex-wrap gap-1 lg:col-span-1">
                    {v.newPost && <Status tone="good" title="Tagged with the product and posted in these dates">New Post</Status>}
                    {v.older && <Status tone="brand" title="Posted before these dates, still selling in them. Not a new post.">Older Video</Status>}
                    {v.newPost && v.orders === 0 && <Status tone="neutral">0 Orders</Status>}
                    {v.kind === "video" && !v.listed && <Status tone="warn" title="Orders name this video, but it is not in the video list TikTok gives us, so its posting day and tags are unknown">Not In Video List</Status>}
                    {v.kind === "video" && v.listed && !v.newPost && !v.older && !v.tagged && <Status tone="neutral" title="Sold the product in these dates, but TikTok's list does not show the product on it">Not Tagged</Status>}
                  </div>
                </li>
              ))}
            </ul>
            <div className="border-t border-line"><Pagination page={pg.page} pages={pg.pages} total={d.rows.length} pageSize={pg.pageSize} size={size} hrefFor={(n) => href("/affiliate/content", { ...keep, page: n > 1 ? n : undefined, size: size === 50 ? undefined : size })} sizeHrefFor={(z) => href("/affiliate/content", { ...keep, size: z === 50 ? undefined : z })} /></div>
          </>
        )}
      </Card>
    </div>
  );
}

export default async function ContentPage({ searchParams }: { searchParams: Promise<SP> }) {
  const { denied } = await gate("aff_content", "Content");
  if (denied) return denied;
  if (!(await hasSyncedData())) {
    return (
      <div className="space-y-6">
        <PageHeader title="Content" />
        <Card><EmptyState icon={<Video className="size-5" />} title="No TikTok data yet" description="Run Data Sync first. Videos appear here as soon as the first orders arrive." action={<Link href="/sync" className={buttonClasses({ variant: "primary" })}>Open Data Sync</Link>} /></Card>
      </div>
    );
  }
  const sp = await searchParams;
  const raw = Object.fromEntries(Object.entries(sp).map(([k, v]) => [k, one(v)]));
  const prodRaw = raw.product ?? "";
  const prod = isProductKey(prodRaw) || prodRaw === UNMAPPED ? prodRaw : "";
  const cf = await creatorFilter(raw.creator);
  const cr = cf?.q ?? "";
  // Arriving from Products or Creators (a product, a creator or dates in the address) opens the videos of those dates; the other lists keep their own 14-day windows.
  const tab = (TABS.find((t) => t.key === raw.tab)?.key ?? "heating") as Tab;
  const dated = raw.tab === "dates" || (!raw.tab && !!(prodRaw || cr || raw.from || raw.to));
  // Make the dates view sticky: later changes of product or creator keep it.
  if (dated && !raw.tab) redirect(href("/affiliate/content", { ...raw, tab: "dates" }));
  if (dated) return <DatedView raw={raw} prod={prod} cf={cf} />;
  // The product and creator filters are applied inside the queries, before the lists are ranked and cut to the top 60.
  const c = await loadContent({ pk: prod || undefined, creator: cf });
  if (!c) return null;
  const list = c.lists[tab];
  const view = one(sp.view) === "grid" ? "grid" : "table";
  const keep = { tab: tab === "heating" ? undefined : tab, product: prod || undefined, creator: cr || undefined };
  const dateLink = href("/affiliate/content", { tab: "dates", product: prod || undefined, creator: cr || undefined });
  const old30 = c.mix.filter((m) => m.key === "d60" || m.key === "d90" || m.key === "old").reduce((n, m) => n + m.share, 0);

  return (
    <div className="space-y-5">
      <PageHeader title="Content" subtitle={`Last 14 days against the 14 days before, ending ${fmtDayLabel(c.ref)}`} description={`Which videos are catching on, fading or finished, judged on their own sales: the last 14 days against the 14 days before, ending ${fmtDayLabel(c.ref)}. Videos GMV Max rates as worth boosting are matched here, so this screen and GMV Max agree.`} />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4" data-testid="content-kpis">
        <StatTile icon={Wallet} tone="good" label="Sales From Videos And LIVE" value={`RM ${fmtCompact(c.sales.now)}`} note="last 28 days" change={<ChangePill now={c.sales.now} before={c.sales.before} />} />
        <StatTile icon={PlayCircle} tone="brand" label="Videos Selling Now" value={c.videosSelling.toLocaleString("en-MY")} note="sold in the last 14 days" />
        <StatTile icon={Flame} tone="good" label="Heating Up" value={c.counts.heating.toLocaleString("en-MY")} note="boost now" href="/affiliate/content" />
        <StatTile icon={TrendingDown} tone="warn" label="Fading" value={c.counts.fading.toLocaleString("en-MY")} note="ask for fresh videos" href="/affiliate/content?tab=fading" />
      </div>

      <Card data-testid="age-mix">
        <CardHeader title="How Old Are The Videos That Sell?" description="Sales of the last 28 days by how old the video is. If most sales come from old videos, sales will fall as they fade, unless new videos replace them." />
        <div className="px-5 pb-5">
          <div className="flex h-3 gap-0.5 overflow-hidden rounded-full" role="img" aria-label="Sales by video age">
            {c.mix.map((m, i) => m.share > 0 && <div key={m.key} className={BAR[i]} style={{ width: `${m.share * 100}%` }} title={`${m.label}: ${Math.round(m.share * 100)}%`} />)}
          </div>
          <ul className="mt-3 grid grid-cols-2 gap-2 text-[13px] sm:grid-cols-5">
            {c.mix.map((m, i) => <li key={m.key} className="flex items-start gap-2"><span className={cn("mt-1 size-2.5 shrink-0 rounded-sm", BAR[i])} /><span><span className="text-ink-2">{m.label}</span><br /><b className="tnum text-ink">{Math.round(m.share * 100)}%</b> <span className="text-ink-3">· RM {fmtCompact(m.sales)}</span></span></li>)}
          </ul>
          <p className="mt-3 border-t border-line pt-3 text-[13.5px] text-ink-2">{Math.round(old30 * 100)}% of video sales come from videos older than 30 days. Video sales RM {fmtCompact(c.split.video.now)} <Change now={c.split.video.now} before={c.split.video.before} /> · LIVE sales RM {fmtCompact(c.split.live.now)} <Change now={c.split.live.now} before={c.split.live.before} /></p>
        </div>
      </Card>

      <Card>
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-5 py-3">
          <nav aria-label="Video lists" className="flex flex-wrap items-center gap-1.5" data-testid="content-tabs">
            <Link href={dateLink} className={chipClass(false)} data-testid="tab-dates" title="Every video and LIVE of a product and creator in the dates you choose, with orders and sales"><CalendarDays className="size-3.5" aria-hidden />In These Dates</Link>
            {TABS.map((t) => (
              <Link key={t.key} href={href("/affiliate/content", { tab: t.key === "heating" ? undefined : t.key, product: prod || undefined, creator: cr || undefined, view: view === "grid" ? "grid" : undefined })} scroll={false} title={t.help} aria-current={t.key === tab ? "page" : undefined}
                className={chipClass(t.key === tab)}>
                {(() => { const I = VIDEO_ICON[t.key]; return I ? <I className="size-3.5" aria-hidden /> : null; })()}{t.label}<ChipCount n={c.counts[t.key]} />
              </Link>
            ))}
            <InfoTip label="About this list">{TABS.find((t) => t.key === tab)!.help}</InfoTip>
          </nav>
          <TabLinks size="sm" label="View" items={[
            { href: href("/affiliate/content", keep), label: "Table", icon: Rows3, active: view === "table", testId: "content-table" },
            { href: href("/affiliate/content", { ...keep, view: "grid" }), label: "Grid", icon: LayoutGrid, active: view === "grid", testId: "content-grid" },
          ]} />
          <div className="flex basis-full flex-wrap items-center gap-2" data-testid="content-filters">
            <ProductPick options={PRODUCTS.map((x) => [x.key, x.name] as const)} value={prod} param="product" label="Product" allLabel="All Products" />
            <UrlSearch placeholder="Find a creator" param="creator" testId="content-creator" />
            {(prod || cr) && <Link href={href("/affiliate/content", { tab: tab === "heating" ? undefined : tab })} className="text-[12.5px] font-semibold text-brand hover:underline">Clear Filters</Link>}
            {(prod || cr) && <span className="text-[12.5px] text-ink-3">Showing {prod ? productName(prod) : "all products"}{cr ? ` · @${cr}` : ""}. The lists below are ranked after this filter.</span>}
          </div>
        </div>
        {list.length === 0 ? <EmptyState icon={<Video className="size-5" />} title="No videos here right now" description="Try another list, or clear the product or creator." /> : view === "grid" ? (
          <ul className="grid grid-cols-1 gap-3 p-4 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4" data-testid="content-cards">
            {list.map((v) => {
              const fresh = v.ageDays != null && v.ageDays <= 15, old = v.ageDays != null && v.ageDays > 60;
              return (
                <li key={v.id} className="flex flex-col overflow-hidden rounded-xl border border-line bg-surface shadow-elev-1 transition-shadow hover:shadow-elev-2" data-testid="content-card">
                  <div className={cn("relative flex h-32 items-end justify-between p-3", fresh ? "bg-gradient-to-br from-accent/25 via-brand-soft to-surface" : old ? "bg-gradient-to-br from-ink/10 via-surface-2 to-surface" : "bg-gradient-to-br from-brand/15 via-brand-soft to-surface")}>
                    <span aria-hidden className="absolute top-1/2 left-1/2 grid size-10 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full bg-surface/80 text-brand shadow-elev-1 backdrop-blur"><PlayCircle className="size-5" /></span>
                    <span className="rounded-md bg-surface/85 px-1.5 text-[11.5px] leading-5 font-medium text-ink-2 backdrop-blur">{v.ageDays != null ? `${v.ageDays} days old` : "Age unknown"}</span>
                    <span className="tnum rounded-md bg-surface/85 px-1.5 text-[11.5px] leading-5 font-semibold text-ink backdrop-blur">{fmtRM(v.s14)} <Change now={v.s14} before={v.p14} /></span>
                  </div>
                  <div className="flex flex-1 flex-col gap-1.5 p-3">
                    <p className="line-clamp-2 text-[13px] font-medium text-ink"><OpenVideoButton id={v.id} label={v.title || "Untitled video"} title={v.title ?? ""} className="text-left hover:text-brand" /></p>
                    <p className="flex items-center gap-1.5 text-[12px] text-ink-3">{v.creator ? <><Avatar name={v.creator} size={18} /><OpenPanelButton username={v.creator} className="truncate font-medium text-ink-2 hover:text-brand" /></> : "unknown creator"}{v.creator && <a href={`https://www.tiktok.com/@${v.creator}/video/${v.id}`} target="_blank" rel="noreferrer" className="ml-auto hover:text-ink" aria-label="Open the video on TikTok"><ExternalLink className="size-3" /></a>}</p>
                    <p className="truncate text-[12px] text-ink-3">{v.product || "–"}</p>
                    <div className="mt-auto flex flex-wrap items-center justify-between gap-2 pt-2">
                      {v.ads ? <Status tone={v.ads.boostNow ? "brand" : v.ads.boosted ? "good" : "neutral"} title={v.ads.why}>{v.ads.boosted ? "Boosting Now" : v.ads.label}</Status> : <span className="text-[12px] text-ink-3">Not in GMV Max</span>}
                      <Act v={v} tab={tab} />
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        ) : (
          <ul data-testid="content-rows">
            <li className="hidden grid-cols-[minmax(220px,1.6fr)_minmax(110px,0.8fr)_130px_minmax(150px,1fr)_minmax(150px,1fr)] gap-x-4 border-b border-line bg-surface-2/60 px-5 py-2 text-[11.5px] font-medium tracking-wide text-ink-3 lg:grid" aria-hidden><span>Video</span><span>Product</span><span>Sales (14 Days)</span><span>GMV Max</span><span /></li>
            {list.map((v) => (
              <li key={v.id} className="grid grid-cols-1 gap-x-4 gap-y-1.5 border-b border-line px-5 py-3 transition-colors last:border-b-0 hover:bg-surface-2/40 lg:grid-cols-[minmax(220px,1.6fr)_minmax(110px,0.8fr)_130px_minmax(150px,1fr)_minmax(150px,1fr)] lg:items-start">
                <div className="min-w-0">
                  <p className="line-clamp-2 text-[13.5px] font-medium text-ink"><OpenVideoButton id={v.id} label={v.title || "Untitled video"} title={v.title ?? ""} className="text-left hover:text-brand" /></p>
                  <p className="mt-0.5 flex flex-wrap items-center gap-x-2 text-[12.5px] text-ink-3">
                    {v.creator ? <OpenPanelButton username={v.creator} className="font-medium text-ink-2 hover:text-brand" /> : "unknown creator"}
                    <span>{v.postedOn ? `posted ${fmtDayLabel(v.postedOn)}${v.ageDays != null ? ` (${v.ageDays} days)` : ""}` : "date unknown"}</span>
                    {v.creator && <a href={`https://www.tiktok.com/@${v.creator}/video/${v.id}`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-0.5 hover:text-ink" aria-label="Open the video on TikTok"><ExternalLink className="size-3" /></a>}
                  </p>
                </div>
                <p className="text-[13px] text-ink-2">{v.pk && v.product ? <OpenProductButton pkey={v.pk} label={v.product} className="text-left hover:text-brand hover:underline" /> : v.product || "–"}</p>
                <div className="tnum text-[13px]"><p className="font-semibold text-ink">{fmtRM(v.s14)} <Change now={v.s14} before={v.p14} /></p><p className="text-ink-3">last 14 days · before {fmtRM(v.p14)}</p></div>
                <div className="text-[13px]">{v.ads ? <><Status tone={v.ads.boostNow ? "brand" : v.ads.boosted ? "good" : "neutral"}>{v.ads.boosted ? "Boosting Now" : v.ads.label}</Status><p className="mt-0.5 text-[12px] leading-snug text-ink-3">{v.ads.why}</p></> : <span className="text-ink-3">Not in GMV Max</span>}</div>
                <div><Act v={v} tab={tab} /></div>
              </li>
            ))}
          </ul>
        )}
        <p className="px-5 py-3 text-[12.5px] text-ink-3">{list.length >= 60 ? "Showing the top 60. " : ""}Sales shown are affiliate video sales that were not returned or cancelled.</p>
      </Card>
    </div>
  );
}
