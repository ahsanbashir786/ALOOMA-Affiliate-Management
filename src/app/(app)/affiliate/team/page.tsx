import type { Metadata } from "next";
import Link from "next/link";
import { CalendarDays, CheckCircle2, Hourglass, PhoneCall, Target, Users } from "lucide-react";
import { StatTile } from "@/components/ui/stat-tile";
import { ACTION_ICON } from "@/components/ui/icon-set";
import { gate } from "@/lib/gate";
import { hasSyncedData } from "@/lib/creators/load";
import { loadTeam } from "@/lib/affiliate/team";
import { loadTeamProgress, type StaffRow, type TeamTask } from "@/lib/affiliate/team-progress";
import { parseRange } from "@/lib/creators/params";
import { PeriodPicker } from "@/components/products/period-picker";
import { ExternalLink } from "lucide-react";
import { WINDOW } from "@/lib/affiliate/outcomes";
import { fmtDateTimeKL, fmtDayLabel, todayKL } from "@/lib/time";
import { buttonClasses, Card, CardHeader, EmptyState, PageHeader } from "@/components/ui/primitives";
import { Status } from "@/components/ui/status";
import { Person } from "@/components/execution/ui";
import { OpenPanelButton } from "@/components/creators/open-panel-button";
import { cn, fmtRM } from "@/lib/utils";

export const metadata: Metadata = { title: "Team" };
const sign = (n: number) => (n > 0 ? "+" : n < 0 ? "−" : "");
const pp = (n: number | null) => (n == null ? "–" : `${sign(n)}${Math.abs(Math.round(n))} points`);
const pc = (n: number | null) => (n == null ? "–" : `${sign(n)}${Math.abs(Math.round(n))}%`);
const LOG_ICON: Record<string, React.ComponentType<{ className?: string }>> = { task_done: CheckCircle2, contacted: PhoneCall, promised: CalendarDays, needs_help: Target, paused: Hourglass, note: Users };
const KIND: Record<string, string> = { contacted: "Contacted", task_done: "Product Action Done", promised: "Promise Recorded", rescheduled: "Moved A Date", needs_help: "Needs Help", paused: "Paused", resumed: "Resumed", note: "Note" };

const num = (n: number) => n.toLocaleString("en-MY");
const CH: Record<string, string> = { whatsapp: "WhatsApp", tiktok: "TikTok" };
const KINDLBL: Record<string, string> = { fresh_video: "Fresh Video", reconnect: "Reconnect", review_video: "Review Video", check_progress: "Check Progress" };
const GRID = "grid grid-cols-[minmax(150px,1.4fr)_repeat(6,minmax(64px,1fr))] items-center gap-x-2";

function Links({ t }: { t: { creator: string; pk: string; productName: string } }) {
  return <><Link href={`/creators/${encodeURIComponent(t.creator)}`} className="font-semibold text-ink hover:text-brand" data-testid="tp-creator">@{t.creator}</Link><span className="text-ink-3"> · </span><Link href={`/affiliate/products/${encodeURIComponent(t.pk)}`} className="text-ink-2 hover:text-brand" data-testid="tp-product">{t.productName}</Link></>;
}
function Tasks({ title, list, say }: { title: string; list: TeamTask[]; say: (t: TeamTask) => string }) {
  if (!list.length) return null;
  return (
    <div><p className="mb-1 text-[12px] font-semibold text-ink-2">{title}</p>
      <ul className="space-y-0.5 text-[12.5px]">{list.slice(0, 20).map((t) => <li key={t.id} data-testid="tp-task" data-task={t.id}><Links t={t} /><span className="text-ink-3"> · {KINDLBL[t.kind] ?? t.kind} · {say(t)}</span></li>)}</ul>
      {list.length > 20 && <p className="mt-0.5 text-[11.5px] text-ink-3">and {list.length - 20} more</p>}
    </div>
  );
}
function StaffLine({ r, awaitingAll }: { r: StaffRow; awaitingAll: boolean }) {
  const aw = <span className="text-[12px] font-medium text-warn" data-testid="tp-awaiting">Awaiting sync</span>;
  return (
    <details className="group border-t border-line" data-testid="tp-row" data-staff={r.id} data-name={r.name}>
      <summary className={cn(GRID, "cursor-pointer list-none px-5 py-2.5 text-[13px] hover:bg-surface-2/50 [&::-webkit-details-marker]:hidden")}>
        <span className="flex min-w-0 items-center gap-2 font-semibold text-ink"><Person name={r.name} size={24} /><span className="truncate">{r.name}</span></span>
        <span className={cn("tnum text-right", r.overdue ? "font-semibold text-critical" : "text-ink-2")} data-testid="tp-overdue">{num(r.overdue)}</span>
        <span className="tnum text-right text-ink-2" data-testid="tp-today">{num(r.dueToday)}</span>
        <span className="tnum text-right text-ink-2" data-testid="tp-completed">{num(r.completed)}</span>
        <span className="tnum text-right text-ink-2" data-testid="tp-videos">{awaitingAll ? aw : num(r.videos)}</span>
        <span className="tnum text-right text-ink-2" data-testid="tp-orders">{awaitingAll ? "–" : num(r.orders)}</span>
        <span className="tnum text-right font-medium text-ink" data-testid="tp-sales">{awaitingAll ? "–" : fmtRM(r.sales)}</span>
      </summary>
      <div className="space-y-3 bg-surface-2/40 px-5 py-3" data-testid="tp-evidence">
        {r.evidence.length > 0 ? (
          <div>
            <p className="mb-1 text-[12px] font-semibold text-ink-2">After contact · contacts in these dates{r.awaiting ? ` · ${r.awaiting} awaiting sync` : ""}</p>
            <ul className="space-y-1.5 text-[12.5px]">
              {r.evidence.map((c) => (
                <li key={`${c.contactId}|${c.pk}`} data-testid="tp-contact" data-contact={c.contactId} data-awaiting={c.awaiting ? "1" : "0"}>
                  <Links t={c} /><span className="text-ink-3"> · contacted {fmtDateTimeKL(c.at)} via {CH[c.channel] ?? c.channel}</span>
                  {c.awaiting ? <span className="ml-2 font-medium text-warn">Awaiting sync</span> : c.videos.length === 0 ? <span className="ml-2 text-ink-3">no new video yet</span> : (
                    <ul className="mt-0.5 space-y-0.5 pl-4">
                      {c.videos.map((v) => (
                        <li key={v.id} className="flex flex-wrap items-center gap-x-2.5" data-testid="tp-video" data-video={v.id} data-orders={v.orders} data-sales={v.sales.toFixed(2)} data-uncertain={v.uncertain ? "1" : "0"}>
                          <a href={v.url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-0.5 font-mono text-[11.5px] font-medium text-brand hover:underline" aria-label={`Open video ${v.id} on TikTok`}>{v.id}<ExternalLink className="size-3" /></a>
                          <span className="text-ink-3">posted {fmtDayLabel(v.postedDay)}</span>
                          {v.uncertain ? <span className="text-warn">Uncertain: same day, not counted</span> : <span className="tnum text-ink-2">{v.orders} {v.orders === 1 ? "order" : "orders"} · {fmtRM(v.sales)}</span>}
                        </li>
                      ))}
                    </ul>
                  )}
                </li>
              ))}
            </ul>
          </div>
        ) : <p className="text-[12.5px] text-ink-3">No contacts recorded by {r.name} in these dates.</p>}
        <div className="grid gap-3 md:grid-cols-3">
          <Tasks title="Overdue Now" list={r.overdueTasks} say={(t) => `was due ${fmtDayLabel(t.on)}`} />
          <Tasks title="Due Today" list={r.dueTodayTasks} say={() => "due today"} />
          <Tasks title="Completed In These Dates" list={r.completedTasks} say={(t) => `done ${fmtDayLabel(t.on)}`} />
        </div>
      </div>
    </details>
  );
}

export default async function TeamPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const raw = await searchParams;
  const { denied } = await gate("aff_team", "Team");
  if (denied) return denied;
  if (!(await hasSyncedData())) {
    return (
      <div className="space-y-6">
        <PageHeader title="Team" />
        <Card><EmptyState icon={<Users className="size-5" />} title="No TikTok data yet" description="Run Data Sync first." action={<Link href="/sync" className={buttonClasses({ variant: "primary" })}>Open Data Sync</Link>} /></Card>
      </div>
    );
  }
  const t = await loadTeam();
  if (!t) return null;
  const o = t.overall;
  const prog = await loadTeamProgress(parseRange(raw));

  return (
    <div className="space-y-6">
      <PageHeader title="Team" description={`What the team is doing, live, and whether it brings sales. Each contact is judged ${WINDOW} days later: the creator's sales in the ${WINDOW} days from the contact against the ${WINDOW} days before, set against creators nobody contacted over the same days. Work done shows at once; results fill in as the days pass.`} />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5" data-testid="team-kpis">
        <StatTile icon={PhoneCall} tone="brand" label="Contacted Today" value={String(t.activity.today)} note="live" />
        <StatTile icon={CalendarDays} tone="brand" label="Contacted This Week" value={String(t.activity.week)} note="last 7 days" />
        <StatTile icon={CheckCircle2} tone="good" label="Actions Done This Week" value={String(t.activity.actionsDoneWeek)} note={`${t.activity.actionsDoneToday} today`} />
        <StatTile icon={Hourglass} tone="neutral" label="Waiting For Result" value={String(t.activity.waiting)} note={`inside the ${WINDOW} days`} />
        <StatTile icon={Target} tone={o.lift == null ? "neutral" : o.lift >= 0 ? "good" : "critical"} valueTone={o.lift == null ? undefined : o.lift >= 0 ? "good" : "critical"} label="Effect Of The Work" value={o.lift == null ? "Not yet" : pp(o.lift)} note={o.lift == null ? `after ${WINDOW} days` : "vs creators not contacted"} />
      </div>

      <Card data-testid="team-progress">
        <CardHeader title="Staff Progress" description={`${fmtDayLabel(prog.range.start)} – ${fmtDayLabel(prog.range.end)}. Overdue and Due Today are current workload, by owner. Completed counts tasks the person finished in these dates (cancelled ones are left out). After Contact: new videos tagged with the product, the orders and sales they brought, from the creator's most recent contact before each video.${prog.checkedThrough ? ` Checked through ${fmtDayLabel(prog.checkedThrough)}.` : ""}`}
          action={<PeriodPicker from={raw.from ?? ""} to={raw.to ?? ""} today={todayKL()} />} />
        <div className={cn(GRID, "border-t border-line px-5 pt-2 text-right text-[11px] font-medium text-ink-3")}>
          <span />
          <span className="col-span-2 text-center text-ink-2" data-testid="tp-group-workload">Current Workload</span>
          <span />
          <span className="col-span-3 text-center text-ink-2">After Contact</span>
        </div>
        <div className={cn(GRID, "px-5 pb-1.5 text-right text-[11.5px] font-medium text-ink-3")}>
          <span className="text-left">Staff</span><span>Overdue Now</span><span>Due Today</span><span>Completed</span><span>New Videos</span><span>Orders</span><span>Sales</span>
        </div>
        {prog.rows.length === 0 ? <p className="border-t border-line px-5 py-5 text-[14px] text-ink-3">No staff yet.</p> : prog.rows.map((r) => <StaffLine key={r.id} r={r} awaitingAll={r.contacts > 0 && r.awaiting === r.contacts} />)}
      </Card>

      <Card data-testid="team-people">
        <CardHeader title="Per Person" description="Contacts recorded (from Actions and from product actions) and product actions marked Done. For the finished contacts (older than 14 days) how the creators' sales moved compared with creators nobody contacted." />
        {t.people.length === 0 ? <p className="px-5 pb-6 text-[14px] text-ink-3">Nothing recorded yet. When someone records a contact in Actions, it shows here at once.</p> : (
          <ul className="grid grid-cols-1 gap-3 px-5 pb-5 md:grid-cols-2 xl:grid-cols-3">
            {t.people.map((p) => (
              <li key={p.id} className="rounded-xl border border-line bg-surface p-4 shadow-elev-1" data-testid="team-person">
                <div className="flex items-center gap-3">
                  <Person name={p.name} size={38} />
                  <div className="min-w-0 flex-1"><p className="truncate text-[14px] font-semibold text-ink">{p.name}</p><p className="text-[12px] text-ink-3">{p.contacts.toLocaleString("en-MY")} contacts recorded</p></div>
                  <span className={cn("tnum rounded-md px-1.5 text-[12px] leading-5 font-semibold", p.lift == null ? "bg-surface-2 text-ink-3" : p.lift >= 0 ? "bg-good-soft text-good" : "bg-critical-soft text-critical")} title="Their creators' sales against creators nobody contacted">{pp(p.lift)}</span>
                </div>
                <dl className="mt-3 grid grid-cols-3 gap-2 text-center">
                  {([["Today", p.today], ["This Week", p.week], ["Actions Done", p.actionsDone]] as const).map(([k, n]) => (
                    <div key={k} className="rounded-lg bg-surface-2/70 px-2 py-2"><dt className="text-[11.5px] text-ink-3">{k}</dt><dd className="tnum mt-0.5 text-[16px] font-semibold text-ink">{n}</dd></div>
                  ))}
                </dl>
                <p className="mt-3 flex items-center justify-between border-t border-line pt-2.5 text-[12px] text-ink-3"><span>Finished <b className="tnum font-semibold text-ink-2">{p.finished}</b></span><span>Their creators&apos; sales <b className="tnum font-semibold text-ink-2">{pc(p.changePct)}</b></span></p>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Card data-testid="team-methods">
        <CardHeader title="Which Methods Work" description="The same comparison for each type of action, so you see which kind of contact lifts sales and which does not. Only finished contacts count (14 days passed) and only creators who were selling before." />
        {t.byAction.length === 0 ? <p className="px-5 pb-6 text-[14px] text-ink-3">No contact is {WINDOW} days old yet. The first results appear {WINDOW} days after the first recorded contact.</p> : (
          <ul className="px-5 pb-4">
            {t.byAction.map((a) => (
              <li key={a.action} className="grid grid-cols-2 items-center gap-2 border-t border-line py-2.5 text-[13px] sm:grid-cols-4">
                <span className="font-semibold text-ink">{a.action}</span>
                <span className="text-ink-3">{a.events} finished</span>
                <span className="tnum text-ink-2">their sales {pc(a.changePct)}</span>
                <span className={cn("tnum font-semibold", a.lift == null ? "text-ink-3" : a.lift >= 0 ? "text-good" : "text-critical")}>{pp(a.lift)} against others</span>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Card data-testid="team-log">
        <CardHeader title="Activity Log" description="Every recorded action, newest first, with its result once it is known. Undone items stay in the log, crossed out." />
        {t.log.length === 0 ? <p className="px-5 pb-6 text-[14px] text-ink-3">No activity in the last 90 days.</p> : (
          <ul className="px-5 pb-4">
            {t.log.map((l) => (
              <li key={l.key} className={cn("grid grid-cols-[1fr_auto] items-center gap-x-4 gap-y-0.5 border-t border-line py-2.5 text-[13px] sm:grid-cols-[110px_170px_1fr_220px]", l.reverted && "text-ink-3 line-through")}>
                <span className="tnum text-ink-3" title={fmtDateTimeKL(l.at)}>{fmtDayLabel(l.day)}</span>
                <span className="flex min-w-0 items-center gap-2 font-medium text-ink"><Person name={l.who} size={20} /><span className="truncate">{l.who}</span></span>
                <span className="min-w-0 truncate"><span className="inline-flex items-center gap-1 text-ink-2">{(() => { const I = LOG_ICON[l.kind] ?? (l.action ? ACTION_ICON[l.action] : undefined); return I ? <I className="size-3.5 shrink-0" aria-hidden /> : null; })()}{KIND[l.kind] ?? l.kind}{l.action ? ` · ${l.action}` : ""}</span> {l.creator ? <OpenPanelButton username={l.creator} className="font-semibold text-ink hover:text-brand" /> : null}{l.product ? <span className="text-ink-3"> · {l.product}</span> : null}</span>
                <span className="tnum text-right text-[12.5px] sm:text-left">
                  {l.reverted ? <Status tone="neutral">Undone</Status> : l.before == null ? "" : l.complete ? <span className="text-ink-2">{fmtRM(l.before)} → <b className="text-ink">{fmtRM(l.after ?? 0)}</b></span> : <span className="text-ink-3">{(l.seen ?? 0) <= 0 ? "just contacted, results follow" : `day ${l.seen} of ${WINDOW}: ${fmtRM(l.after ?? 0)} so far`}</span>}
                </span>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}
