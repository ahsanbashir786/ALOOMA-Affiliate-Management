"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { CalendarClock, CheckCircle2, ExternalLink, ListPlus, UserRound } from "lucide-react";
import { createFollowUp } from "@/app/actions/follow-ups";
import type { OPP_KINDS } from "@/lib/follow-up-kinds";
import type { LastStatus } from "@/lib/follow-ups";
import { buttonClasses } from "@/components/ui/primitives";
import { cn } from "@/lib/utils";

export type Assigned = { id: number; owner: string | null; dueOn: string };
type Props = {
  kind: (typeof OPP_KINDS)[number]; username: string; productKey: string; productName: string; ask: string;
  videoId: string | null; videoUrl: string | null; evidence: string; periodFrom: string | null; periodTo: string | null;
  staff: { id: string; name: string }[]; ownerId: string | null; ownerWhy: string; dueOn: string;
  assigned: Assigned | null; last: LastStatus | null; canAct: boolean;
};

const workHref = (id: number) => `/affiliate/actions?fu=${id}#fu-${id}`;
const day = (d: string) => new Date(d + "T12:00:00Z").toLocaleDateString("en-MY", { day: "numeric", month: "short", timeZone: "UTC" });

/** "Create Follow-Up" on one opportunity: a short form, pre-filled, that saves one piece of assigned work. */
export function FollowUpButton(p: Props) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [ask, setAsk] = useState(p.ask);
  const [owner, setOwner] = useState(p.ownerId ?? "");
  const [due, setDue] = useState(p.dueOn);
  const [err, setErr] = useState("");
  const [saved, setSaved] = useState<(Assigned & { existing: boolean }) | null>(null);
  const [pending, start] = useTransition();
  const done = saved ?? (p.assigned ? { ...p.assigned, existing: true } : null);

  if (done) {
    return (
      <p className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-[12px]" data-testid="fu-assigned" data-id={done.id}>
        <span className="inline-flex items-center gap-1 rounded-full bg-good-soft px-2 py-0.5 font-medium text-good"><CheckCircle2 className="size-3.5" />{saved && !saved.existing ? "Follow-Up Saved" : "Already Assigned"}</span>
        <span className="text-ink-3">{done.owner ?? "No owner"} · due {day(done.dueOn)}</span>
        <Link href={workHref(done.id)} className="font-medium text-brand hover:underline" data-testid="fu-open">Open In Today&apos;s Work</Link>
      </p>
    );
  }
  // Nothing open: the last closed follow-up (if any) is shown, and staff can deliberately start a new one.
  const lastLine = p.last && (
    <p className="mt-1.5 text-[12px] text-ink-3" data-testid="fu-last" data-status={p.last.status} data-id={p.last.id}>
      <span className={cn("font-medium", p.last.status === "completed" ? "text-good" : "text-ink-2")}>{p.last.status === "completed" ? "Last Follow-Up Completed" : "Last Follow-Up Cancelled"}</span> · {day(p.last.on)}{p.last.by ? ` · ${p.last.by}` : ""} · <Link href="/affiliate/actions" className="font-medium text-brand hover:underline" data-testid="fu-history-link">History</Link>
    </p>
  );
  if (!p.canAct) return lastLine || null;
  if (!open) return <>{lastLine}<button type="button" onClick={() => setOpen(true)} className={cn(buttonClasses({ size: "sm" }), "mt-1.5 h-7 px-2 text-[12px]")} data-testid="fu-create"><ListPlus className="size-3.5" />{p.last ? "Create New Follow-Up" : "Create Follow-Up"}</button></>;

  const save = () => {
    setErr("");
    start(async () => {
      const r = await createFollowUp({ kind: p.kind, username: p.username, productKey: p.productKey, ask, videoId: p.videoId, ownerId: owner, dueOn: due, evidence: p.evidence, periodFrom: p.periodFrom, periodTo: p.periodTo });
      if (r.error || !r.id) { setErr(r.error ?? "Could not save."); return; }
      setSaved({ id: r.id, owner: r.owner ?? null, dueOn: r.dueOn ?? due, existing: !!r.existing });
      setOpen(false);
      router.refresh();
    });
  };
  return (
    <form className="mt-2 space-y-2 rounded-lg border border-line bg-surface-2/50 p-3 text-[12.5px]" data-testid="fu-form" onSubmit={(e) => { e.preventDefault(); save(); }}>
      <dl className="grid grid-cols-[72px_1fr] gap-x-2 gap-y-1 text-ink-2">
        <dt className="text-ink-3">Creator</dt><dd className="font-medium text-ink" data-testid="fu-creator">@{p.username}</dd>
        <dt className="text-ink-3">Product</dt><dd data-testid="fu-product" data-key={p.productKey}>{p.productName}</dd>
        <dt className="text-ink-3">Video</dt><dd data-testid="fu-video">{p.videoUrl ? <a href={p.videoUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-0.5 font-mono text-[11.5px] text-brand hover:underline">{p.videoId}<ExternalLink className="size-3" /></a> : <span className="text-ink-3">None for this ask</span>}</dd>
      </dl>
      <label className="block">
        <span className="mb-1 block font-medium text-ink-2">Ask</span>
        <textarea value={ask} onChange={(e) => setAsk(e.target.value)} rows={3} maxLength={600} required data-testid="fu-ask" className="w-full rounded-lg border border-line-strong bg-surface px-2.5 py-1.5 text-[12.5px] text-ink outline-none focus:border-brand focus:ring-3 focus:ring-brand/15" />
      </label>
      <div className="flex flex-wrap gap-3">
        <label className="flex flex-col">
          <span className="mb-1 inline-flex items-center gap-1 font-medium text-ink-2"><UserRound className="size-3.5" />Owner</span>
          <select value={owner} onChange={(e) => setOwner(e.target.value)} required data-testid="fu-owner" className="h-8 rounded-lg border border-line-strong bg-surface px-2 text-[12.5px] text-ink outline-none focus:border-brand">
            <option value="">Choose…</option>
            {p.staff.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
          <span className="mt-0.5 text-[11px] text-ink-3" data-testid="fu-owner-why">{p.ownerWhy}</span>
        </label>
        <label className="flex flex-col">
          <span className="mb-1 inline-flex items-center gap-1 font-medium text-ink-2"><CalendarClock className="size-3.5" />Due</span>
          <input type="date" value={due} onChange={(e) => setDue(e.target.value)} required data-testid="fu-due" className="h-8 rounded-lg border border-line-strong bg-surface px-2 text-[12.5px] text-ink outline-none focus:border-brand" />
        </label>
      </div>
      {err && <p className="text-[12px] text-critical" role="alert" data-testid="fu-error">{err}</p>}
      <div className="flex gap-2">
        <button type="submit" disabled={pending || !owner || !due || ask.trim().length < 3} className={buttonClasses({ variant: "primary", size: "sm" })} data-testid="fu-save">{pending ? "Saving…" : "Save Follow-Up"}</button>
        <button type="button" onClick={() => setOpen(false)} className={buttonClasses({ variant: "ghost", size: "sm" })}>Cancel</button>
      </div>
    </form>
  );
}
