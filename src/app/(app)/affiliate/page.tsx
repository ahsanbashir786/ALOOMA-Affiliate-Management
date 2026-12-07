import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, Users } from "lucide-react";
import { gate } from "@/lib/gate";
import { hasSyncedData, loadCreatorRows } from "@/lib/creators/load";
import { loadOutreachPeriod } from "@/lib/affiliate/outreach-load";
import { Avatar } from "@/components/creators/avatar";
import { OpenPanelButton } from "@/components/creators/open-panel-button";
import { ProductMark } from "@/components/ui/crm";
import { Dot, type StatusTone } from "@/components/ui/status";
import { loadDashboard } from "@/lib/affiliate/dashboard";
import { parseRange } from "@/lib/creators/params";
import type { StageKey } from "@/lib/affiliate/stages";
import { fmtDayLabel, fmtFullDay, todayKL } from "@/lib/time";
import { one, type SP } from "@/lib/url";
import { Badge, buttonClasses, Card, CardHeader, EmptyState, PageHeader } from "@/components/ui/primitives";
import { DatesPicker } from "@/components/ui/range-picker";
import { AgeStack, Funnel, KpiCard, SalesVideosChart, type FunnelRow } from "@/components/affiliate/charts";
import { fmtCompact, fmtRM } from "@/lib/utils";

export const metadata: Metadata = { title: "Dashboard" };

/** ▲ 12% / ▼ 5% against the 28 days before. */
function Change({ now, before }: { now: number; before: number }) {
  if (before <= 0) return <span className="block text-[11.5px] text-ink-3">new</span>;
  const p = Math.round(((now - before) / before) * 100);
  if (!p) return <span className="block text-[11.5px] text-ink-3">no change</span>;
  return <span className={p > 0 ? "block text-[11.5px] font-semibold text-good" : "block text-[11.5px] font-semibold text-critical"}>{p > 0 ? "▲" : "▼"} {Math.abs(p)}%</span>;
}


export default async function CommandPage({ searchParams }: { searchParams: Promise<SP> }) {
  const { denied } = await gate("aff_dashboard", "Dashboard");
  if (denied) return denied;
  if (!(await hasSyncedData())) {
    return (
      <div className="space-y-6">
        <PageHeader title="Dashboard" />
        <Card><EmptyState icon={<Users className="size-5" />} title="No TikTok data yet" description="Connect TikTok Shop and run Data Sync. This screen fills in as soon as the first orders arrive." action={<Link href="/sync" className={buttonClasses({ variant: "primary" })}>Open Data Sync</Link>} /></Card>
      </div>
    );
  }
  const sp = Object.fromEntries(Object.entries(await searchParams).map(([k, v]) => [k, one(v)]));
  const range = parseRange(sp);
  const d = await loadDashboard(range);
  if (!d) return null;
  const { now, before, weeks, window: w, guard: g, hint } = d;
  const series = (f: (x: (typeof weeks)[number]) => number) => weeks.map(f);
  const st = (k: StageKey) => d.stages[k];
  const funnel: FunnelRow[] = [
    { key: "suggested", label: "Suggested To Invite", count: hint ? hint.eligible : null, href: "/affiliate/outreach", tone: "brand", help: "New creators from TikTok's Creator Marketplace that meet your criteria (level 5 or higher, your categories), including creators who never asked for a sample.", sub: hint ? (hint.own ? `+${hint.own} existing for more samples` : "meet your criteria") : "open Outreach to load" },
    { key: "requested", label: "Sample Requested", count: st("requested").creators, href: "/affiliate/outreach?stage=requested", tone: "brand", help: "Asked for a sample and waiting for your decision.", sub: "waiting for you" },
    { key: "way", label: "Sample On The Way", count: st("way").creators, href: "/affiliate/outreach?stage=shipped", tone: "neutral", help: "Approved and not delivered yet.", sub: st("way").avgDays != null ? `${st("way").avgDays} days on average` : "" },
    { key: "notposted", label: "Delivered, Not Posted", count: st("notposted").creators, href: "/creators?stage=notposted", tone: "critical", help: "The sample arrived, the posting window passed, nothing posted and no sales.", sub: st("notposted").avgDays != null ? `${st("notposted").avgDays} days on average` : "" },
    { key: "nosale", label: "Posted, No Sale", count: st("nosale").creators, href: "/creators?stage=nosale", tone: "warn", help: "Posted for the sample but no sales yet.", sub: st("nosale").avgDays != null ? `${st("nosale").avgDays} days on average` : "" },
    { key: "selling", label: "Selling", count: st("selling").creators, href: "/creators?stage=selling", tone: "good", help: "Sold in the last 28 days.", sub: st("selling").sales28 > 0 ? `RM ${fmtCompact(st("selling").sales28)} in 28 days` : "" },
    { key: "star", label: "Star", count: st("star").creators, href: "/creators?stage=star", tone: "good", help: "Among the top sellers of the last 28 days.", sub: st("star").sales28 > 0 ? `RM ${fmtCompact(st("star").sales28)} in 28 days` : "" },
    { key: "quiet", label: "Went Quiet", count: st("quiet").creators, href: "/creators?stage=quiet", tone: "warn", help: "Sold before, nothing in the last 28 days.", sub: st("quiet").avgDays != null ? `${st("quiet").avgDays} days since last sale` : "" },
  ];

  // Existing data only: the same rows Creators uses (28-day sales per creator and per product line) and Outreach's own funnel.
  const [{ all }, per] = await Promise.all([loadCreatorRows(), loadOutreachPeriod({ start: w.start, end: w.end })]);
  const topCreators = all.filter((r) => (r.extra?.gmv28 ?? 0) > 0).sort((a, b) => (b.extra!.gmv28 - a.extra!.gmv28)).slice(0, 6)
    .map((r) => ({ username: r.username, now: r.extra!.gmv28, prev: r.extra!.prev28, followers: r.extra!.followers }));
  const byProduct = new Map<string, { pid: string; name: string; now: number; prev: number; sellers: number }>();
  for (const r of all) for (const l of r.allLines) {
    if (!l.pid || (l.gmv28 <= 0 && l.prev28 <= 0)) continue;
    const e = byProduct.get(l.pid) ?? { pid: l.pid, name: l.name, now: 0, prev: 0, sellers: 0 };
    e.now += l.gmv28; e.prev += l.prev28; if (l.gmv28 > 0) e.sellers++;
    byProduct.set(l.pid, e);
  }
  const topProducts = [...byProduct.values()].sort((a, b) => b.now - a.now).slice(0, 6);
  const pf = per.funnel, rate = (a: number, b: number) => (b > 0 ? a / b : null);
  const conv = [
    { label: "Sample Requested", n: pf.requested, rate: null as number | null },
    { label: "Approved", n: pf.approved, rate: rate(pf.approved, pf.requested) },
    { label: "Delivered", n: pf.delivered, rate: rate(pf.delivered, pf.approved) },
    { label: "Posted Content", n: pf.posted, rate: rate(pf.posted, pf.delivered) },
    { label: "Generated Sales", n: pf.sold, rate: rate(pf.sold, pf.posted) },
  ];
  const convMax = Math.max(1, pf.requested);
  const attention: { label: string; sub: string; n: number; href: string; tone: StatusTone }[] = [
    { label: "Sample requests waiting", sub: "decide before they expire", n: st("requested").creators, href: "/affiliate/outreach?stage=requested", tone: "warm" },
    { label: "Delivered, not posted", sub: "chase the post", n: g.notPosted, href: "/creators?status=Silent", tone: "critical" },
    { label: "Posted, no sale", sub: "coach or boost the video", n: g.noSale, href: "/creators?status=Posted", tone: "warn" },
    { label: "Went quiet", sub: "sold before, nothing in 28 days", n: st("quiet").creators, href: "/creators?stage=quiet", tone: "neutral" },
  ];

  return (
    <div className="space-y-5">
      <PageHeader
        title="Dashboard"
        description="How your affiliate sales are doing, why, and where to act. Charts show the last 12 weeks. The headline numbers use the dates you choose, compared with the same number of days just before. Creator stages are as of today."
        subtitle={<p data-testid="date-line"><span className="font-medium text-ink-2">{fmtDayLabel(w.start)} – {fmtFullDay(w.end)}</span> · {w.days} day{w.days === 1 ? "" : "s"} · compared with {fmtDayLabel(w.prevStart)} – {fmtDayLabel(w.prevEnd)}{w.moved && <span> · data ends {fmtDayLabel(w.end)}</span>}</p>}
        actions={<DatesPicker from={range?.start ?? ""} to={range?.end ?? ""} today={todayKL()} emptyLabel="Last 28 Days" emptyKey="custom" />}
      />

      {/* Row 1: the sales hero beside the three supporting numbers, with what needs you right now underneath. */}
      <div className="grid grid-cols-1 gap-3 xl:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]" data-testid="kpis">
        <KpiCard hero icon="sales" testId="kpi-sales" label="Affiliate Sales" value={fmtRM(now.sales)} now={now.sales} before={before.sales} values={series((x) => x.sales)} money />
        <div className="grid min-w-0 content-start gap-3">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <KpiCard icon="creators" testId="kpi-creators" label="Active Creators" value={now.creators.toLocaleString("en-MY")} now={now.creators} before={before.creators} values={series((x) => x.creators)} />
            <KpiCard icon="videos" testId="kpi-videos" label="New Videos Posted" value={now.videos.toLocaleString("en-MY")} now={now.videos} before={before.videos} values={series((x) => x.videos)} />
            <KpiCard icon="perVideo" testId="kpi-perVideo" label="Sales Per Video" value={fmtRM(now.videos ? now.sales / now.videos : 0)} now={now.videos ? now.sales / now.videos : 0} before={before.videos ? before.sales / before.videos : 0} values={series((x) => (x.videos ? x.sales / x.videos : 0))} money />
          </div>
          <Card data-testid="attention">
            <CardHeader title="Needs You Now" description="Where acting today moves sales most: requests waiting for a decision, samples that have not paid off, and creators who stopped selling. Each opens exactly those creators." />
            <ul className="grid grid-cols-1 gap-2 px-4 pb-4 sm:grid-cols-2">
              {attention.map((a) => (
                <li key={a.label}>
                  <Link href={a.href} className="group flex items-center gap-3 rounded-lg border border-line bg-surface px-3 py-2.5 transition-colors hover:border-line-strong hover:bg-surface-2">
                    <Dot tone={a.tone} />
                    <span className="min-w-0 flex-1"><span className="block truncate text-[13px] font-medium text-ink">{a.label}</span><span className="block truncate text-[11.5px] text-ink-3">{a.sub}</span></span>
                    <span className="tnum text-[16px] font-semibold text-ink">{a.n.toLocaleString("en-MY")}</span>
                    <ArrowRight className="size-3.5 text-ink-3 group-hover:text-brand" />
                  </Link>
                </li>
              ))}
            </ul>
          </Card>
        </div>
      </div>

      {/* Row 2: the trend, and how outreach converts in the same dates. */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
        <Card className="xl:col-span-8">
          <CardHeader title="Sales vs Content Posted" description="The line is sales each week. The bars are the videos and LIVE sessions creators posted that week. If the bars shrink while the line stays up, sales are living off older videos." />
          <div className="px-5 pb-5"><SalesVideosChart weeks={weeks} shaded={Math.min(12, Math.ceil(w.days / 7))} /></div>
        </Card>
        <Card className="xl:col-span-4" data-testid="dash-conversion">
          <CardHeader title="Outreach Conversion" description="Sample requests made in your chosen dates and how far they got, from your own data. Each rate is against the step before." action={<Link href="/affiliate/outreach" className="text-[12.5px] font-medium text-brand hover:underline">Open Outreach</Link>} />
          <ol className="space-y-3 px-5 pb-5">
            {conv.map((c, i) => (
              <li key={c.label}>
                <p className="flex items-baseline justify-between text-[12.5px]"><span className="font-medium text-ink-2">{c.label}</span><span className="tnum"><b className="text-[14px] text-ink">{c.n.toLocaleString("en-MY")}</b>{i > 0 && <span className="ml-1.5 text-ink-3">{c.rate == null ? "–" : `${Math.round(c.rate * 100)}%`}</span>}</span></p>
                <span className="mt-1 block h-1.5 overflow-hidden rounded-full bg-surface-2"><span className="block h-full rounded-full bg-gradient-to-r from-brand to-accent" style={{ width: `${Math.max(2, Math.round((c.n / convMax) * 100))}%` }} /></span>
              </li>
            ))}
            <li className="flex items-center justify-between border-t border-line pt-3 text-[12.5px]"><span className="text-ink-3">Sales from these samples</span><b className="tnum text-[14px] text-ink">{fmtRM(per.funnel.sales)}</b></li>
          </ol>
        </Card>
      </div>

      {/* Row 3: where creators are, and how fresh the selling content is. */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        <Card>
          <CardHeader title="Creators By Stage" description="From suggested to star. Click a stage to open the creators: the first three go to Outreach, the rest to Creators. Bars use a square-root scale so small stages stay visible." />
          <div className="px-3 pb-4"><Funnel rows={funnel} /></div>
        </Card>
        <Card>
          <CardHeader title="Sales By Video Age" description="Each bar is one week of sales, split by how old the video was when it sold. A growing dark or orange part means sales lean on old videos." />
          <div className="px-5 pb-5"><AgeStack weeks={weeks} /></div>
        </Card>
      </div>

      {/* Row 4: who and what is selling (last 28 days). */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        <Card data-testid="top-creators">
          <CardHeader title="Top Creators" description="Best sellers in the last 28 days, with the change against the 28 days before." action={<Link href="/creators?sort=lately" className="text-[12.5px] font-medium text-brand hover:underline">All Creators</Link>} />
          <ul>
            {topCreators.map((c, i) => (
              <li key={c.username} className="flex items-center gap-3 border-t border-line px-5 py-2.5">
                <span className="tnum w-4 text-[12px] text-ink-3">{i + 1}</span>
                <Avatar name={c.username} size={30} />
                <span className="min-w-0 flex-1"><OpenPanelButton username={c.username} className="block max-w-full truncate text-left text-[13px] font-semibold text-ink hover:text-brand" /><span className="block text-[11.5px] text-ink-3">{c.followers != null ? `${fmtCompact(c.followers)} followers` : "\u00a0"}</span></span>
                <span className="tnum text-right"><b className="block text-[13.5px] text-ink">{fmtRM(c.now)}</b><Change now={c.now} before={c.prev} /></span>
              </li>
            ))}
          </ul>
        </Card>
        <Card data-testid="top-products">
          <CardHeader title="Top Products" description="Products by affiliate sales in the last 28 days, with how many creators sold each." action={<Link href="/affiliate/products" className="text-[12.5px] font-medium text-brand hover:underline">All Products</Link>} />
          <ul>
            {topProducts.map((p, i) => (
              <li key={p.pid} className="flex items-center gap-3 border-t border-line px-5 py-2.5">
                <span className="tnum w-4 text-[12px] text-ink-3">{i + 1}</span>
                <ProductMark name={p.name} size={30} />
                <span className="min-w-0 flex-1"><span className="block truncate text-[13px] font-semibold text-ink">{p.name}</span><span className="tnum block text-[11.5px] text-ink-3">{p.sellers} creator{p.sellers === 1 ? "" : "s"} selling</span></span>
                <span className="tnum text-right"><b className="block text-[13.5px] text-ink">{fmtRM(p.now)}</b><Change now={p.now} before={p.prev} /></span>
              </li>
            ))}
          </ul>
        </Card>
      </div>
    </div>
  );
}
