import type { Metadata } from "next";
import { InfoTip } from "@/components/ui/info-tip";
import { Fragment } from "react";
import Link from "next/link";
import { maskPhone } from "@/lib/whatsapp";
import { ExternalLink, MessageCircle, Users } from "lucide-react";
import { can, mayEditContacts } from "@/lib/auth";
import { gate } from "@/lib/gate";
import { AfterContactView } from "@/components/products/after-contact";
import { afterKey, loadAfterContact } from "@/lib/products/after-contact";
import { ACTION_ORDER, getAffiliateDirectory, STATUS_ORDER, type DirLine, type DirRow } from "@/lib/creators/workflow/directory";
import { parseCreatorParams } from "@/lib/creators/params";
import { getStaff, syncFreshness } from "@/lib/creators/meta";
import { hasSyncedData } from "@/lib/creators/load";
import { countsToCompare, recordDailyCounts } from "@/lib/creators/counts";
import { STATUS_HELP, ACTION_HELP, type CreatorStatus } from "@/lib/creators/status";
import { daysInStage, stageOf, STAGES, STRIP_STAGES } from "@/lib/affiliate/stages";
import { fmtDayLabel, todayKL } from "@/lib/time";
import { href, one, type SP } from "@/lib/url";
import { buttonClasses, Card, EmptyState, PageHeader } from "@/components/ui/primitives";
import { DatesPicker } from "@/components/ui/range-picker";
import { statsOf } from "@/lib/creators/action-messages";
import { Pagination } from "@/components/ui/pagination";
import { sizeFrom } from "@/lib/paging";
import { OpenPanelButton } from "@/components/creators/open-panel-button";
import { CreatorFilters } from "@/components/creators/creator-filters";
import { LineAction } from "@/components/creators/line-action";
import { SkuSampled } from "@/components/creators/sku-sampled";
import { ChipCount, chipClass } from "@/components/ui/crm";
import { LIFETIME_FROM } from "@/lib/range";
import { Status } from "@/components/ui/status";
import { Avatar } from "@/components/creators/avatar";
import { TierBadge } from "@/components/creators/tier-badge";
import { OwnerPicker } from "@/components/creators/owner-picker";
import { BulkProvider, RowCheck, SelectAllPage } from "@/components/creators/bulk";
import { Sparkline } from "@/components/viz/sparkline";
import { StatTile, ChangePill } from "@/components/ui/stat-tile";
import { STAGE_ICON } from "@/components/ui/icon-set";
import { ListTodo, TrendingUp, UserX, Wallet } from "lucide-react";
import { cn, fmtCompact, fmtRM } from "@/lib/utils";

function StageIcon({ stage }: { stage: string }) {
  const I = STAGE_ICON[stage];
  return I ? <I className="size-4 opacity-80" aria-hidden /> : null;
}

export const metadata: Metadata = { title: "Creators" };
const SIZE = 50;
const COLS = "lg:grid-cols-[minmax(210px,1.15fr)_minmax(110px,0.9fr)_minmax(130px,1.1fr)_56px_64px_84px_96px_minmax(100px,1.05fr)_minmax(90px,0.9fr)]";
const TONE: Record<CreatorStatus, "good" | "brand" | "warn" | "critical" | "neutral"> = { Winner: "good", Rising: "good", Steady: "neutral", Slipping: "warn", Quiet: "warn", Silent: "critical", Waiting: "neutral", Posted: "brand", New: "brand", Paused: "neutral" };
/** Change between now and before, as a percentage and a number: "▲ 12% (+56)". `good` says whether going up is good news. */
const rmShort = (n: number) => (n <= 0 ? "–" : fmtRM(n));

function Orders({ l }: { l: DirLine }) {
  return (
    <div className="tnum">
      <p className="text-[15px] font-semibold text-ink">{l.orders || "–"}</p>
      {l.orders > 0 && <p className="text-[12px] text-ink-3" title="Orders from videos / from LIVE">V {l.ordersVideo} · L {l.ordersLive}</p>}
    </div>
  );
}
function Gmv({ l }: { l: DirLine }) {
  return (
    <div className="tnum">
      <p className="text-[14.5px] font-semibold text-ink">{rmShort(l.gmv)}</p>
      {l.gmv > 0 && <p className="text-[12px] whitespace-nowrap text-ink-3" title="GMV from videos / from LIVE (RM)">V {Math.round(l.gmvVideo).toLocaleString("en-MY")} · L {Math.round(l.gmvLive).toLocaleString("en-MY")}</p>}
    </div>
  );
}
/** The product on a line: a link to its screen (same dates). A line linked only by a video or a sale says so. */
function ProductName({ l, q }: { l: DirLine; q: { from?: string; to?: string } }) {
  const inner = <span className={cn("text-[13.5px] leading-snug", l.noSample ? "text-ink-3" : "font-medium text-ink")} title={l.name}>{l.name}</span>;
  return (
    <div className="min-w-0">
      {l.pid ? <Link href={href(`/affiliate/products/${encodeURIComponent(l.pid)}`, q)} className="hover:text-brand hover:underline" data-testid="line-product-link" aria-label={`${l.name}: open the product with these dates`}>{inner}</Link> : inner}
      {l.linkedOnly && <span className="mt-0.5 block text-[11.5px] text-ink-3">Also linked</span>}
    </div>
  );
}

function Videos({ l, to }: { l: DirLine; to?: string }) {
  // Videos TIKTOK shows with this product, posted in the dates: the same count as the product screen. Older or untagged videos that sold are counted apart.
  const n = l.videosPosted ?? l.videos, other = l.videosOtherSold ?? 0;
  return (
    <div className="tnum" data-testid="line-videos">
      <p className="text-[15px] font-semibold text-ink">{to && (n > 0 || other > 0) ? <Link href={to} className="hover:text-brand hover:underline" title="Open these videos in Content">{n || "–"}</Link> : n || "–"}</p>
      {n > 0 && l.lastVideoOn && <p className="text-[12px] text-ink-3">last {fmtDayLabel(l.lastVideoOn)}</p>}
      {other > 0 && <p className="text-[12px] text-ink-3" title="Videos that sold this product in these dates but were not tagged with it and posted in them (older videos, or not tagged). They are listed in Content.">+{other} other sold</p>}
    </div>
  );
}
function StatusCell({ l }: { l: DirLine }) {
  return (
    <div>
      <span className="inline-flex items-center gap-1.5">
        <span title={STATUS_HELP[l.status]}><Status tone={TONE[l.status]}>{l.status}</Status></span>
        {l.prev28 > 0 && l.gmv28 !== l.prev28 && (
          <span className={cn("tnum text-[12px] font-semibold", l.gmv28 > l.prev28 ? "text-good" : "text-critical")} title={`Last 28 days RM ${Math.round(l.gmv28).toLocaleString("en-MY")} vs RM ${Math.round(l.prev28).toLocaleString("en-MY")} before`}>
            {l.gmv28 > l.prev28 ? "▲" : "▼"} {Math.abs(Math.round((l.gmv28 / l.prev28 - 1) * 100))}%
          </span>
        )}
      </span>
      <p className="mt-1 text-[12px] leading-snug text-ink-3">{l.reason}</p>
    </div>
  );
}

function CreatorBlock({ r, staff, canAct, dataEnd }: { r: DirRow; staff: { id: string; name: string }[]; canAct: boolean; dataEnd: string | null }) {
  const e = r.extra!;
  const st = stageOf(r);
  const stageDef = STAGES.find((x) => x.key === st)!;
  const inStage = dataEnd ? daysInStage(r, st, dataEnd) : null;
  return (
    <div className="flex min-w-0 gap-3">
      <RowCheck username={r.username} />
      <Avatar name={r.username} size={36} />
      <div className="min-w-0 flex-1">
        <div className="flex items-start gap-1">
          <OpenPanelButton username={r.username} className="block min-w-0 truncate text-left text-[14px] font-semibold text-ink hover:text-brand" />
          <a href={`https://www.tiktok.com/@${encodeURIComponent(r.username)}`} target="_blank" rel="noopener noreferrer" aria-label={`Open @${r.username} on TikTok`} title="Open TikTok profile" className="shrink-0 rounded-md p-0.5 text-ink-3 hover:bg-surface-2 hover:text-brand"><ExternalLink className="size-3.5" /></a>
        </div>
        <p className="tnum flex flex-wrap items-center gap-x-1.5 gap-y-1 text-[12px] text-ink-3">
          <TierBadge tier={e.tier} score={e.score} why={e.scoreWhy} />
          {e.followers != null ? <span>{fmtCompact(e.followers)} followers</span> : <span>{r.type ?? "Type unknown"}</span>}
          {e.followers != null && r.type && <span>· {r.type}</span>}
        </p>
        <p className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-[12px] text-ink-3">
          <OwnerPicker username={r.username} ownerId={e.ownerId} staff={staff} canAct={canAct} />
          <span title={stageDef.help} data-testid="stage-line"><span className="sr-only">Stage: </span><b className="font-medium text-ink-2">{stageDef.label}</b>{inStage != null ? <span className="tnum"> · {inStage} days</span> : null}</span>
        </p>
        <p className="mt-1 flex flex-wrap items-center gap-x-2 text-[11.5px] text-ink-3">
          {r.phone && !canAct ? <span>{maskPhone(r.phone)}</span> : r.phone ? <a href={`https://wa.me/${r.phone.replace(/\D/g, "")}`} target="_blank" rel="noopener noreferrer" title="Opening WhatsApp does not count as contact" className="inline-flex items-center gap-1 hover:text-brand"><MessageCircle className="size-3.5" />{r.phone}</a> : <span>No number</span>}
          <span>· {r.lastContactedOn ? `Contacted ${fmtDayLabel(r.lastContactedOn)}` : "Not contacted"}</span>
        </p>
        {(r.overdue || e.requestsOpen > 0) && (
          <p className="mt-1 flex flex-wrap gap-1.5">
            {r.overdue && <Status tone="critical">Promise overdue</Status>}
            {e.requestsOpen > 0 && <Status tone="brand">{e.requestsOpen} sample request{e.requestsOpen === 1 ? "" : "s"}</Status>}
          </p>
        )}
      </div>
    </div>
  );
}

export default async function CreatorsPage({ searchParams }: PageProps<"/creators">) {
  const { user, denied } = await gate("aff_creators", "Creators");
  if (denied) return denied;
  const canAct = mayEditContacts(user);
  const canExport = can(user, "aff_creators");
  const sp = (await searchParams) as SP;
  const raw = Object.fromEntries(Object.entries(sp).map(([k, v]) => [k, one(v)]));
  const opts = parseCreatorParams(raw);
  const [synced, fresh, staff] = await Promise.all([hasSyncedData(), syncFreshness(), getStaff()]);

  if (!synced) {
    return (
      <div className="space-y-6">
        <PageHeader title="Creators" />
        <Card><EmptyState icon={<Users className="size-5" />} title="No TikTok data yet" description="Connect TikTok Shop and run Data Sync. Your creators appear here as soon as the first orders arrive." action={<Link href="/sync" className={buttonClasses({ variant: "primary" })}>Open Data Sync</Link>} /></Card>
      </div>
    );
  }

  const size = sizeFrom(sp, SIZE);
  const per = size === "all" ? 100_000 : size;
  const dir = await getAffiliateDirectory({ ...opts, size: per, page: size === "all" ? 1 : opts.page });
  const after = await loadAfterContact(dir.rows.flatMap((r) => [...r.lines, ...(r.linked ?? [])].filter((l) => l.pid).map((l) => ({ creator: r.username, pk: l.pid! }))), opts.range ? { start: opts.range.start, end: opts.range.end } : null);
  const ov = dir.overview!;
  const periodLabel = opts.range ? `${fmtDayLabel(opts.range.start)} – ${fmtDayLabel(opts.range.end)}` : "All time";
  const values = { q: opts.q ?? "", samples: opts.samples ?? "all", product: opts.product ?? "", status: opts.status ?? "", stage: opts.stage ?? "", action: opts.action ?? "", type: opts.type ?? "", wa: opts.wa ?? "", contact: opts.contact ?? "", owner: opts.owner ?? "", tier: opts.tier ?? "", sort: opts.sort ?? "gmv", from: opts.from, to: opts.to, sfrom: opts.sent?.start ?? "", sto: opts.sent?.end ?? "" };
  const pageFilters = Object.fromEntries(Object.entries(values).map(([k, v]) => [k, (k === "samples" && v === "all") || (k === "sort" && v === "gmv") ? undefined : v || undefined]));
  const sortHref = (sort: string) => href("/creators", { ...pageFilters, sort: sort === "gmv" ? undefined : sort });
  /** A column heading that sorts: first click high to low, click again for low to high. */
  const head = (label: string, asc: string, desc: string) => {
    const cur = values.sort === desc ? "desc" : values.sort === asc ? "asc" : null;
    return <Link href={sortHref(cur === "desc" ? asc : desc)} scroll={false} aria-label={`Sort by ${label}`} className={cn("inline-flex items-center gap-1 hover:text-ink", cur && "text-ink")}>{label}<span aria-hidden className="text-[11px]">{cur === "desc" ? "▼" : cur === "asc" ? "▲" : "↕"}</span></Link>;
  };
  // The chosen dates travel with every link out of this screen; with no dates chosen (All Time) the links say Lifetime, so the figures stay comparable.
  const dateQ = opts.range ? { from: opts.range.start, to: opts.range.end } : { from: LIFETIME_FROM, to: todayKL() };
  const videosLink = (username: string, l: DirLine) => (l.pid ? href("/affiliate/content", { product: l.pid, creator: username, tab: "dates", ...dateQ }) : undefined);
  const statsAll = (r: DirRow) => r.allLines.filter((l) => (l.sampled ?? !l.noSample)).map(statsOf);
  const page = opts.page ?? 1;
  const pages = Math.max(1, Math.ceil(dir.total / per));
  await recordDailyCounts({ creators: ov.creators, sellers: ov.sellers28, todo: ov.todoLines, unowned: ov.unowned });
  const cmp = await countsToCompare();
  const goldN = ov.tiers.Gold;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Creators"
        description={<span className="inline-flex items-center gap-2"><span className={cn("size-2 rounded-full", fresh.ok ? "bg-good" : "bg-warn")} />{fresh.label} from TikTok Shop</span>}
        actions={<DatesPicker from={pageFilters.from ?? ""} to={pageFilters.to ?? ""} today={todayKL()} emptyLabel="All Time" />}
      />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5" aria-label="Creators at a glance" data-testid="creator-kpis">
        <StatTile icon={Users} label="Creators" value={ov.creators.toLocaleString("en-MY")} note={`${goldN} Gold · ${ov.tiers.Silver} Silver`} change={ov.newCreators28 > 0 ? <span className="tnum rounded-md bg-good-soft px-1.5 text-[11.5px] leading-5 font-semibold text-good">+{ov.newCreators28.toLocaleString("en-MY")} new</span> : undefined} href="/creators?sort=recent" />
        <StatTile icon={TrendingUp} tone="good" label="Selling (28 Days)" value={ov.sellers28.toLocaleString("en-MY")} note="sold in the last 28 days" change={<ChangePill now={ov.sellers28} before={ov.sellersPrev} />} href="/creators?sort=lately" />
        <StatTile icon={Wallet} tone="good" label="Sales (28 Days)" value={`RM ${fmtCompact(ov.gmv28)}`} note="vs the 28 days before" change={<ChangePill now={ov.gmv28} before={ov.prev28 > 0 ? ov.prev28 : null} />} href="/creators?sort=lately" />
        <StatTile icon={ListTodo} tone="warn" label="Actions To Do" value={ov.todoLines.toLocaleString("en-MY")} note={`${ov.todoCreators.toLocaleString("en-MY")} creators · ${ov.silentLines} silent`} change={<ChangePill now={ov.todoLines} before={cmp?.todo ?? null} good="down" />} href="/creators?action=todo" />
        <StatTile icon={UserX} tone="neutral" label="No Owner" value={ov.unowned.toLocaleString("en-MY")} note="no one assigned" change={<ChangePill now={ov.unowned} before={cmp?.unowned ?? null} good="down" />} href="/creators?owner=none" className="col-span-2 lg:col-span-1" />
      </div>

      {opts.sent && (
        <p className="-mb-2 flex items-center gap-2 text-[13px] text-ink-2" data-testid="sent-filter">
          <span className={chipClass(true)}>Samples sent {fmtDayLabel(opts.sent.start)} – {fmtDayLabel(opts.sent.end)}</span>
          <Link href={href("/creators", { ...pageFilters, sfrom: undefined, sto: undefined, page: undefined })} scroll={false} className="text-[12.5px] font-semibold text-ink-3 hover:text-brand">Clear</Link>
        </p>
      )}
      <nav aria-label="Stage" className="flex flex-wrap gap-1.5" data-testid="stage-strip">
        <Link href={href("/creators", { ...pageFilters, stage: undefined, page: undefined })} scroll={false} aria-current={!opts.stage ? "page" : undefined} className={chipClass(!opts.stage)}>All Stages</Link>
        {STAGES.filter((x) => STRIP_STAGES.includes(x.key) || opts.stage === x.key).map((x) => (
          <Link key={x.key} href={href("/creators", { ...pageFilters, stage: x.key, page: undefined })} scroll={false} title={x.help} aria-current={opts.stage === x.key ? "page" : undefined}
            className={chipClass(opts.stage === x.key)}>
            <StageIcon stage={x.key} />{x.label}<ChipCount n={dir.stageCounts[x.key]} />
          </Link>
        ))}
      </nav>

      <BulkProvider canAct={canAct} pageNames={dir.rows.map((r) => r.username)} total={dir.total} params={Object.fromEntries(Object.entries(pageFilters).filter(([, v]) => v !== undefined)) as Record<string, string>} staff={staff}>
      <Card>
        <CreatorFilters
          values={values}
          products={dir.products}
          actions={ACTION_ORDER.map((k) => ({ key: k, count: dir.actionCounts[k] }))}
          todo={dir.actionCounts.todo}
          statuses={STATUS_ORDER.map((k) => ({ key: k, count: dir.statusCounts[k] }))}
          staff={staff}
          canExport={canExport}
          shown={`${dir.total.toLocaleString("en-MY")} creator${dir.total === 1 ? "" : "s"} · ${dir.totalLines.toLocaleString("en-MY")} product line${dir.totalLines === 1 ? "" : "s"} · orders, GMV and videos: ${opts.range ? periodLabel : "all time"}`}
        />

        {dir.rows.length === 0 ? (
          <EmptyState title="No creators match" description="Clear a filter to see more." />
        ) : (
          <>
            <div className={cn("hidden gap-x-3 border-b border-line bg-surface-2/60 px-5 py-2 text-[11.5px] font-medium tracking-wide text-ink-3 lg:grid", COLS)}>
              <span className="flex items-center gap-2"><SelectAllPage />Creator</span><span>Product</span><span>Samples (By Date)</span>{head("Orders", "orders_asc", "orders")}{head("Videos", "videos_all_asc", "videos_all")}{head("GMV", "linegmv_asc", "linegmv")}{head("Total GMV", "gmv_asc", "gmv")}<span>Status</span><span>Action</span>
            </div>
            <ul className="divide-y divide-line">
              {dir.rows.map((r) => (
                <li key={r.username} data-testid={`dir-${r.username}`} className="px-5 py-3.5 transition-colors hover:bg-surface-2/40">
                  <div className={cn("hidden gap-x-3 gap-y-3 lg:grid", COLS)}>
                    <div style={{ gridColumn: 1, gridRow: `1 / span ${Math.max(1, r.lines.length + (r.linked?.length ?? 0))}` }}><CreatorBlock r={r} staff={staff} canAct={canAct} dataEnd={dir.dataEnd} /></div>
                    {[...r.lines, ...(r.linked ?? [])].map((l, i) => (
                      <Fragment key={`${l.pid ?? "n"}${l.linkedOnly ? "-linked" : ""}${i}`}>
                        <div data-testid={l.linkedOnly ? "dir-linked" : "dir-line"} data-product={l.pid ?? ""} className={cn("col-start-2 col-end-7 grid grid-cols-subgrid items-start gap-x-3", i > 0 && "border-t border-dashed border-line pt-3")} style={{ gridRow: i + 1 }}>
                          <div className="min-w-0"><ProductName l={l} q={dateQ} /><AfterContactView a={l.pid ? after.get(afterKey(r.username, l.pid)) : undefined} compact /></div>
                          <div className="min-w-0"><SkuSampled l={l} ranged={!!opts.range} /></div>
                          <Orders l={l} /><Videos l={l} to={videosLink(r.username, l)} /><Gmv l={l} />
                        </div>
                        <div className={cn("col-start-8 col-end-10 grid grid-cols-subgrid items-start gap-x-3", i > 0 && "border-t border-dashed border-line pt-3")} style={{ gridRow: i + 1 }}>
                          {l.linkedOnly ? <p className="col-span-2 text-[12px] leading-snug text-ink-3" data-testid="linked-note">Linked by a video or a sale in these dates. No sample and no recent sale, so no action.</p>
                            : <><StatusCell l={l} /><LineAction username={r.username} line={l} all={statsAll(r)} period={periodLabel} /></>}
                        </div>
                      </Fragment>
                    ))}
                    <div className="tnum min-w-0" style={{ gridColumn: 7, gridRow: `1 / span ${Math.max(1, r.lines.length + (r.linked?.length ?? 0))}` }}>
                      <p className="text-[15px] font-semibold whitespace-nowrap text-ink">{rmShort(r.gmvAll)}</p>
                      <div className="mt-1 w-24" title="Weekly sales, last 8 weeks"><Sparkline values={r.extra!.weeks} tone={r.extra!.gmv28 >= r.extra!.prev28 ? "good" : "critical"} label="Weekly sales, last 8 weeks" /></div>
                    </div>
                  </div>
                  <div className="space-y-3 lg:hidden">
                    <div className="flex items-start justify-between gap-3">
                      <CreatorBlock r={r} staff={staff} canAct={canAct} dataEnd={dir.dataEnd} />
                      <p className="tnum shrink-0 text-right text-[13px] text-ink-3">Total GMV<b className="block text-[16px] text-ink">{rmShort(r.gmvAll)}</b></p>
                    </div>
                    {[...r.lines, ...(r.linked ?? [])].map((l, i) => (
                      <div key={`${l.pid ?? `m${i}`}${l.linkedOnly ? "-linked" : ""}`} data-testid="dir-line-m" className="rounded-xl bg-surface-2 p-3.5">
                        <ProductName l={l} q={dateQ} />
                        <AfterContactView a={l.pid ? after.get(afterKey(r.username, l.pid)) : undefined} compact />
                        {((l.samplesIn?.length ?? 0) + (l.samplesOut?.length ?? 0)) > 0 && <div className="mt-1"><p className="text-[12px] text-ink-3">Samples</p><SkuSampled l={l} ranged={!!opts.range} /></div>}
                        <div className="mt-2.5 grid grid-cols-3 gap-2 text-[13px]">
                          <div><p className="text-ink-3">Orders</p><Orders l={l} /></div>
                          <div><p className="text-ink-3">Videos</p><Videos l={l} to={videosLink(r.username, l)} /></div>
                          <div><p className="text-ink-3">GMV</p><Gmv l={l} /></div>
                        </div>
                        <div className="mt-3 grid grid-cols-2 gap-3 border-t border-line pt-3">
                          {l.linkedOnly ? <p className="col-span-2 text-[12px] text-ink-3">Linked by a video or a sale in these dates. No sample and no recent sale, so no action.</p> : <><StatusCell l={l} /><LineAction username={r.username} line={l} all={statsAll(r)} period={periodLabel} /></>}
                        </div>
                      </div>
                    ))}
                  </div>
                </li>
              ))}
            </ul>
          </>
        )}
        <div className="border-t border-line p-3"><Pagination page={Math.min(page, pages)} pages={pages} total={dir.total} pageSize={per} size={size} hrefFor={(p) => href("/creators", { ...pageFilters, size: size === SIZE ? undefined : size, page: p })} sizeHrefFor={(s) => href("/creators", { ...pageFilters, size: s === SIZE ? undefined : s })} /></div>
      </Card>
      </BulkProvider>

      <div className="flex items-center gap-1.5 px-1 text-[15px] font-medium text-ink">How Status, Action And Score Work<InfoTip side="top" width={440} label="How Status, Action And Score Work"><div className="space-y-3 text-[13px] text-ink-2">
          <dl className="space-y-1.5"><dt className="font-semibold text-ink">Status</dt>{STATUS_ORDER.map((s) => <dd key={s}><b className="text-ink">{s}</b> – {STATUS_HELP[s]}</dd>)}</dl>
          <dl className="space-y-1.5"><dt className="font-semibold text-ink">Action</dt>{(Object.keys(ACTION_HELP) as (keyof typeof ACTION_HELP)[]).map((a) => <dd key={a}><b className="text-ink">{a}</b> – {ACTION_HELP[a]}</dd>)}</dl>
          <p className="text-[13px] text-ink-3 sm:col-span-2">Score (0–100) = Sales 35 + Posting 25 + Reliability 15 + Consistency 15 + Reach 10. Gold 70+, Silver 45+, Bronze 20+. Posting = videos and LIVE sessions in the last 28 days (8 = full); Reliability = samples that ended in a post; Consistency = weeks with a sale out of the last 8; Reach = followers. Status and action are worked out for each product line on its own. “Lately” = the 28 days ending at the latest order. Sales exclude cancelled and fully returned orders. V = from videos, L = from LIVE.</p>
        </div></InfoTip></div>
    </div>
  );
}
