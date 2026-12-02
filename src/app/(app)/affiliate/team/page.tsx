import type { Metadata } from "next";
import Link from "next/link";
import { CalendarDays, CheckCircle2, Hourglass, PhoneCall, Target, Users } from "lucide-react";
import { StatTile } from "@/components/ui/stat-tile";
import { ACTION_ICON } from "@/components/ui/icon-set";
import { gate } from "@/lib/gate";
import { hasSyncedData } from "@/lib/creators/load";
import { loadTeam } from "@/lib/affiliate/team";
import { WINDOW } from "@/lib/affiliate/outcomes";
import { fmtDateTimeKL, fmtDayLabel } from "@/lib/time";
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

export default async function TeamPage() {
  const { denied } = await gate("creators", "Team");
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
