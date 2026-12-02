import type { Metadata } from "next";
import Link from "next/link";
import { ExternalLink, LayoutGrid, Rocket, Rows3, Video } from "lucide-react";
import { gate } from "@/lib/gate";
import { hasSyncedData } from "@/lib/creators/load";
import { loadContent, type VideoRow } from "@/lib/affiliate/content-load";
import { CLASSES } from "@/lib/affiliate/content";
import { fmtDayLabel } from "@/lib/time";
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

export default async function ContentPage({ searchParams }: { searchParams: Promise<SP> }) {
  const { denied } = await gate("creators", "Content");
  if (denied) return denied;
  if (!(await hasSyncedData())) {
    return (
      <div className="space-y-6">
        <PageHeader title="Content" />
        <Card><EmptyState icon={<Video className="size-5" />} title="No TikTok data yet" description="Run Data Sync first. Videos appear here as soon as the first orders arrive." action={<Link href="/sync" className={buttonClasses({ variant: "primary" })}>Open Data Sync</Link>} /></Card>
      </div>
    );
  }
  const c = await loadContent();
  if (!c) return null;
  const sp = await searchParams;
  const tab = (TABS.find((t) => t.key === one(sp.tab))?.key ?? "heating") as Tab;
  const prod = one(sp.product) ?? "";
  const cr = one(sp.creator) ?? "";
  const list = c.lists[tab].filter((v) => (!prod || v.pk === prod) && (!cr || v.creator === cr));
  const view = one(sp.view) === "grid" ? "grid" : "table";
  const keep = { tab: tab === "heating" ? undefined : tab, product: prod || undefined, creator: cr || undefined };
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
          <p className="basis-full text-[12.5px] text-ink-3 empty:hidden">{prod ? <>Showing one product. <Link href={href("/affiliate/content", { tab: tab === "heating" ? undefined : tab, creator: cr || undefined })} className="font-semibold text-brand hover:underline">Show all products</Link>. </> : null}{cr ? <>Showing @{cr} only. <Link href={href("/affiliate/content", { tab: tab === "heating" ? undefined : tab, product: prod || undefined })} className="font-semibold text-brand hover:underline">Show all creators</Link>. </> : null}</p>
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
