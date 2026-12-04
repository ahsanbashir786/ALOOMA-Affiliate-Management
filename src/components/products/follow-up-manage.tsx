"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Check, Pencil, X } from "lucide-react";
import { closeFollowUp, updateFollowUp } from "@/app/actions/follow-ups";
import { buttonClasses } from "@/components/ui/primitives";
import { cn } from "@/lib/utils";

type Props = { id: number; ask: string; ownerId: string | null; dueOn: string; staff: { id: string; name: string }[] };

/** Compact controls on one open follow-up: Edit (ask, owner, due date), Complete, Cancel. No notes are asked for. */
export function FollowUpManage({ id, ask: ask0, ownerId, dueOn, staff }: Props) {
  const router = useRouter();
  const [edit, setEdit] = useState(false);
  const [ask, setAsk] = useState(ask0);
  const [owner, setOwner] = useState(ownerId ?? "");
  const [due, setDue] = useState(dueOn);
  const [err, setErr] = useState("");
  const [pending, start] = useTransition();
  const done = () => { setErr(""); router.refresh(); };

  const close = (status: "completed" | "cancelled") => start(async () => {
    const r = await closeFollowUp(id, status);
    if (r.error) setErr(r.error); else done();
  });
  const save = () => start(async () => {
    const r = await updateFollowUp({ id, ask, ownerId: owner, dueOn: due });
    if (r.error) { setErr(r.error); return; }
    setEdit(false); done();
  });

  return (
    <div className="mt-2 space-y-2" data-testid="fu-manage">
      <div className="flex flex-wrap gap-1.5">
        <button type="button" disabled={pending} onClick={() => close("completed")} className={cn(buttonClasses({ size: "sm" }), "h-7 px-2 text-[12px] text-good")} data-testid="fu-complete" title="The ask was carried out"><Check className="size-3.5" />Complete</button>
        <button type="button" disabled={pending} onClick={() => setEdit((v) => !v)} className={cn(buttonClasses({ size: "sm" }), "h-7 px-2 text-[12px]")} data-testid="fu-edit" aria-expanded={edit}><Pencil className="size-3.5" />Edit</button>
        <button type="button" disabled={pending} onClick={() => close("cancelled")} className={cn(buttonClasses({ size: "sm", variant: "ghost" }), "h-7 px-2 text-[12px]")} data-testid="fu-cancel" title="Not going to do this"><X className="size-3.5" />Cancel</button>
      </div>
      {edit && (
        <form className="space-y-2 rounded-lg border border-line bg-surface-2/50 p-3 text-[12.5px]" data-testid="fu-edit-form" onSubmit={(e) => { e.preventDefault(); save(); }}>
          <textarea value={ask} onChange={(e) => setAsk(e.target.value)} rows={3} maxLength={600} required aria-label="Ask" data-testid="fu-edit-ask" className="w-full rounded-lg border border-line-strong bg-surface px-2.5 py-1.5 text-[12.5px] text-ink outline-none focus:border-brand focus:ring-3 focus:ring-brand/15" />
          <div className="flex flex-wrap items-end gap-3">
            <label className="flex flex-col"><span className="mb-1 font-medium text-ink-2">Owner</span>
              <select value={owner} onChange={(e) => setOwner(e.target.value)} required data-testid="fu-edit-owner" className="h-8 rounded-lg border border-line-strong bg-surface px-2 text-[12.5px] text-ink outline-none focus:border-brand">
                {!owner && <option value="">Choose…</option>}
                {staff.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select></label>
            <label className="flex flex-col"><span className="mb-1 font-medium text-ink-2">Due</span>
              <input type="date" value={due} onChange={(e) => setDue(e.target.value)} required data-testid="fu-edit-due" className="h-8 rounded-lg border border-line-strong bg-surface px-2 text-[12.5px] text-ink outline-none focus:border-brand" /></label>
            <button type="submit" disabled={pending || !owner || !due || ask.trim().length < 3} className={buttonClasses({ variant: "primary", size: "sm" })} data-testid="fu-edit-save">{pending ? "Saving…" : "Save"}</button>
            <button type="button" onClick={() => { setEdit(false); setAsk(ask0); setOwner(ownerId ?? ""); setDue(dueOn); setErr(""); }} className={buttonClasses({ variant: "ghost", size: "sm" })}>Close</button>
          </div>
        </form>
      )}
      {err && <p className="text-[12px] text-critical" role="alert" data-testid="fu-manage-error">{err}</p>}
    </div>
  );
}
