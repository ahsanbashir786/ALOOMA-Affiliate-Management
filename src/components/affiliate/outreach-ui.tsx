import Link from "next/link";
import { ArrowRight, BellRing, ChevronRight } from "lucide-react";
import { cn } from "@/lib/utils";
import { InfoTip } from "@/components/ui/info-tip";
import { Dot, type StatusTone } from "@/components/ui/status";

/* ───────── workflow navigator ───────── */

export type FlowStage = { key: string; label: string; count: number; href: string; active: boolean; help: string; icon: React.ComponentType<{ className?: string; strokeWidth?: number }>; tone: StatusTone; caption: string };

/**
 * The outreach stages as one connected strip (Suggested → … → Posted), each with its count, a status dot and a
 * one-line caption. The chosen stage is raised; Approval History sits apart at the end.
 */
export function WorkflowNav({ stages, history }: { stages: FlowStage[]; history: { href: string; active: boolean; count: number; icon: FlowStage["icon"] } }) {
  return (
    <nav aria-label="Pipeline" data-testid="pipeline" className="-mx-1 overflow-x-auto px-1 pb-1">
      <div className="flex min-w-[880px] items-stretch gap-2">
        <ol className="flex flex-1 items-stretch rounded-xl border border-line bg-surface p-1 shadow-elev-1">
          {stages.map((s, i) => {
            const Icon = s.icon;
            return (
              <li key={s.key} className="flex min-w-fit flex-1 items-stretch">
                <Link href={s.href} title={s.help} aria-current={s.active ? "page" : undefined} scroll={false}
                  className={cn("group relative flex min-w-0 flex-1 flex-col justify-between rounded-lg px-3 py-2.5 transition-colors outline-none focus-visible:ring-2 focus-visible:ring-accent/50",
                    s.active ? "bg-gradient-to-b from-brand-soft to-surface ring-1 ring-brand/15" : "hover:bg-surface-2")}>
                  {s.active && <span aria-hidden className="absolute inset-x-3 top-0 h-0.5 rounded-full bg-gradient-to-r from-accent to-brand" />}
                  <span className="flex items-center gap-1.5 text-[12px] font-medium text-ink-3">
                    <Icon strokeWidth={1.75} className={cn("size-3.5 shrink-0", s.active ? "text-brand" : "text-ink-3")} />
                    <span className={cn("whitespace-nowrap", s.active && "text-brand")}>{s.label}</span>
                  </span>
                  <span className="mt-1.5 flex items-baseline gap-2">
                    <span className={cn("tnum text-[22px] leading-none font-semibold tracking-tight", s.active ? "text-brand-strong" : "text-ink")}>{s.count.toLocaleString("en-MY")}</span>
                    {s.count > 0 && <Dot tone={s.tone} className="size-1.5 -translate-y-0.5" />}
                  </span>
                  <span className="mt-1 truncate text-[11.5px] text-ink-3">{s.caption}</span>
                </Link>
                {i < stages.length - 1 && <span aria-hidden className="grid w-4 shrink-0 place-items-center text-line-strong"><ChevronRight className="size-3.5" /></span>}
              </li>
            );
          })}
        </ol>
        <Link href={history.href} aria-current={history.active ? "page" : undefined} data-testid="history-tab" scroll={false}
          className={cn("flex w-36 shrink-0 flex-col justify-between rounded-xl border px-3.5 py-3 shadow-elev-1 transition-colors outline-none focus-visible:ring-2 focus-visible:ring-accent/50",
            history.active ? "border-brand/25 bg-gradient-to-b from-brand-soft to-surface" : "border-line bg-surface hover:bg-surface-2")}>
          <span className={cn("flex items-center gap-1.5 text-[12px] font-medium", history.active ? "text-brand" : "text-ink-3")}><history.icon strokeWidth={1.75} className="size-3.5" />Approval History</span>
          <span className={cn("tnum mt-1.5 text-[22px] leading-none font-semibold tracking-tight", history.active ? "text-brand-strong" : "text-ink")}>{history.count.toLocaleString("en-MY")}</span>
          <span className="mt-1 text-[11.5px] text-ink-3">decisions in these dates</span>
        </Link>
      </div>
    </nav>
  );
}

/* ───────── conversion chart ───────── */

export type FunnelStep = { k: string; label: string; n: number; r: number | null; was: number | null; rateLabel: string };

/**
 * Requests → Approved → Delivered → Posted → Sold as columns, with the step-to-step rate between them and how it
 * compares with the same number of days before ("was 96%"). A plain table of the same numbers is there for screen readers.
 */
export function ConversionChart({ steps, compareLabel }: { steps: FunnelStep[]; compareLabel: string | null }) {
  const max = Math.max(1, ...steps.map((s) => s.n));
  return (
    <>
    {/* Phone: the same steps top to bottom, each with its bar and the rate from the step before. */}
    <ol className="space-y-2.5 sm:hidden" aria-hidden>
      {steps.map((s) => (
        <li key={s.k}>
          <p className="flex items-baseline justify-between gap-2 text-[12.5px]">
            <span className="font-medium text-ink-2">{s.label}</span>
            <span className="tnum"><b className="text-[14px] text-ink">{s.n.toLocaleString("en-MY")}</b>{s.r != null && <span className="ml-1.5 text-ink-3">{Math.round(s.r * 100)}%{s.was != null && Math.round((s.r - s.was) * 100) !== 0 && <span className={s.r > s.was ? "text-good" : "text-critical"}> {s.r > s.was ? "▲" : "▼"}</span>}</span>}</span>
          </p>
          <span className="mt-1 block h-2 overflow-hidden rounded-full bg-surface-2"><span className="block h-full rounded-full bg-gradient-to-r from-brand to-accent" style={{ width: `${Math.max(3, Math.round((s.n / max) * 100))}%` }} /></span>
        </li>
      ))}
    </ol>
    <div className="hidden overflow-x-auto sm:block">
      <div className="flex min-w-[640px] items-stretch" data-testid="funnel" role="img" aria-label={steps.map((s) => `${s.label} ${s.n}`).join(", ")}>
        {steps.map((s, i) => {
          const h = Math.max(4, Math.round((s.n / max) * 100));
          const next = steps[i + 1];
          const delta = next && next.r != null && next.was != null ? Math.round((next.r - next.was) * 100) : null;
          return (
            <div key={s.k} className="contents">
              <div className="flex min-w-0 flex-1 flex-col items-center">
                <div className="flex h-44 w-full flex-col items-center justify-end border-b border-line-strong/70 bg-[repeating-linear-gradient(to_top,var(--grid)_0,var(--grid)_1px,transparent_1px,transparent_44px)]">
                  <span className="tnum mb-1.5 text-[16px] leading-none font-semibold text-ink">{s.n.toLocaleString("en-MY")}</span>
                  <div className="w-[58%] max-w-24 rounded-t-md bg-gradient-to-t from-brand to-accent" style={{ height: `${h * 0.82}%` }} />
                </div>
                <span className="mt-2 h-8 text-center text-[12px] leading-4 font-medium text-ink-2">{s.label}</span>
              </div>
              {next && (
                <div className="flex w-[100px] shrink-0 flex-col items-center self-center pb-10" data-testid="funnel-rate" title={compareLabel ? `Compared with ${compareLabel}` : undefined}>
                  <span className="text-[10.5px] font-medium tracking-wide text-ink-3">{next.rateLabel}</span>
                  <span className="mt-0.5 inline-flex items-center gap-1 rounded-full border border-line bg-surface px-2 py-0.5 shadow-elev-1">
                    <b className="tnum text-[13.5px] text-ink">{next.r == null ? "–" : `${Math.round(next.r * 100)}%`}</b>
                    <ArrowRight className="size-3 text-ink-3" />
                  </span>
                  {next.was != null && (delta ? <span className={cn("tnum mt-1 text-[11px] font-semibold", delta > 0 ? "text-good" : "text-critical")}>{delta > 0 ? "▲" : "▼"} was {Math.round(next.was * 100)}%</span> : <span className="mt-1 text-[11px] text-ink-3">same</span>)}
                </div>
              )}
            </div>
          );
        })}
      </div>
      <table className="sr-only">
        <caption>Outreach conversion</caption>
        <tbody>{steps.map((s) => <tr key={s.k}><th>{s.label}</th><td>{s.n}</td><td>{s.r == null ? "" : `${Math.round(s.r * 100)}%`}</td></tr>)}</tbody>
      </table>
    </div>
    </>
  );
}

/* ───────── insight ───────── */

/** A compact, actionable note: what is wrong, how big, and one link per part of it (each with its share). */
export function Insight({ title, text, parts, help, testId }: { title: string; text: string; parts: { label: string; n: number; href: string; testId: string; tone: StatusTone }[]; help: React.ReactNode; testId?: string }) {
  const total = Math.max(1, parts.reduce((a, p) => a + p.n, 0));
  return (
    <div className="flex flex-wrap items-center gap-x-5 gap-y-3 rounded-xl border border-warn/25 bg-gradient-to-r from-warn-soft to-surface px-4 py-3 shadow-elev-1" data-testid={testId}>
      <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-warn/12 text-warn"><BellRing strokeWidth={1.75} className="size-[18px]" /></span>
      <div className="min-w-0 flex-1 basis-64">
        <p className="flex items-center gap-1.5 text-[13.5px] font-semibold text-ink">{title}<InfoTip label="How this is counted">{help}</InfoTip></p>
        <p className="text-[12.5px] text-ink-2">{text}</p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {parts.map((p) => (
          <Link key={p.testId} href={p.href} data-testid={p.testId}
            className="group flex min-w-44 flex-col gap-1.5 rounded-lg border border-line bg-surface px-3 py-2 transition-colors hover:border-line-strong hover:bg-surface-2">
            <span className="flex items-center justify-between gap-3 text-[12.5px]">
              <span className="font-semibold text-ink group-hover:text-brand">{p.n.toLocaleString("en-MY")} {p.label}</span>
              <ArrowRight className="size-3.5 text-ink-3 group-hover:text-brand" />
            </span>
            <span className="h-1 overflow-hidden rounded-full bg-surface-2"><span className={cn("block h-full rounded-full", p.tone === "critical" ? "bg-critical" : p.tone === "warn" ? "bg-warn" : "bg-serious")} style={{ width: `${Math.round((p.n / total) * 100)}%` }} /></span>
          </Link>
        ))}
      </div>
    </div>
  );
}
