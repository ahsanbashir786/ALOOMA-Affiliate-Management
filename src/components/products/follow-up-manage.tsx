"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Check, ExternalLink, MessageCircle, Pencil, X } from "lucide-react";
import { closeFollowUp, logContact, updateFollowUp } from "@/app/actions/follow-ups";
import { buttonClasses } from "@/components/ui/primitives";
import { cn } from "@/lib/utils";

export type Sibling = { id: number; label: string; ask: string };
type Props = { id: number; ask: string; ownerId: string | null; dueOn: string; staff: { id: string; name: string }[]; username: string; label: string; siblings: Sibling[]; checkDefault: string };
const newKey = () => (typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID().replace(/-/g, "") : `k${Date.now()}${Math.random().toString(36).slice(2)}`);

/** Compact controls on one open follow-up: Edit (ask, owner, due date), Complete, Cancel. No notes are asked for. */
export function FollowUpManage({ id, ask: ask0, ownerId, dueOn, staff, username, label, siblings, checkDefault }: Props) {
  const router = useRouter();
  const [edit, setEdit] = useState(false);
  const [ask, setAsk] = useState(ask0);
  const [owner, setOwner] = useState(ownerId ?? "");
  const [due, setDue] = useState(dueOn);
  const [err, setErr] = useState("");
  const [pending, start] = useTransition();
  // Log contact: one key per opened form, so saving the same form twice can only record one contact.
  const [logging, setLogging] = useState(false);
  const [key, setKey] = useState("");
  const [channel, setChannel] = useState<"whatsapp" | "tiktok">("whatsapp");
  const [note, setNote] = useState("");
  const [picked, setPicked] = useState<Record<number, { on: boolean; date: string; none: boolean }>>({});
  const all = [{ id, label, ask: ask0 }, ...siblings];
  const st = (i: number) => picked[i] ?? { on: i === id, date: checkDefault, none: false };
  const patch = (i: number, v: Partial<{ on: boolean; date: string; none: boolean }>) => setPicked((m) => ({ ...m, [i]: { ...st(i), ...v } }));
  const chosen = all.filter((a) => a.id === id || st(a.id).on);
  const openLog = () => { setKey(newKey()); setLogging(true); setEdit(false); };
  const record = () => start(async () => {
    const r = await logContact({ requestKey: key, askIds: chosen.map((a) => a.id), channel, note: note || undefined, checks: chosen.map((a) => ({ askId: a.id, on: st(a.id).none || !st(a.id).date ? null : st(a.id).date })) });
    if (r.error) { setErr(r.error); return; }
    setLogging(false); done();
  });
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
        <button type="button" disabled={pending} onClick={() => (logging ? setLogging(false) : openLog())} className={cn(buttonClasses({ size: "sm", variant: "primary" }), "h-7 px-2 text-[12px]")} data-testid="fu-log" aria-expanded={logging} title="Record a message you already sent"><MessageCircle className="size-3.5" />Log Contact</button>
        <button type="button" disabled={pending} onClick={() => close("completed")} className={cn(buttonClasses({ size: "sm" }), "h-7 px-2 text-[12px] text-good")} data-testid="fu-complete" title="Done without contacting the creator (records no contact)"><Check className="size-3.5" />Complete</button>
        <button type="button" disabled={pending} onClick={() => setEdit((v) => !v)} className={cn(buttonClasses({ size: "sm" }), "h-7 px-2 text-[12px]")} data-testid="fu-edit" aria-expanded={edit}><Pencil className="size-3.5" />Edit</button>
        <button type="button" disabled={pending} onClick={() => close("cancelled")} className={cn(buttonClasses({ size: "sm", variant: "ghost" }), "h-7 px-2 text-[12px]")} data-testid="fu-cancel" title="Not going to do this"><X className="size-3.5" />Cancel</button>
      </div>
      {logging && (
        <form className="space-y-2.5 rounded-lg border border-line bg-surface-2/50 p-3 text-[12.5px]" data-testid="fu-log-form" onSubmit={(e) => { e.preventDefault(); record(); }}>
          <p className="text-ink-2">Send your message yourself, then record it here. <a href={`https://www.tiktok.com/@${encodeURIComponent(username)}`} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-0.5 font-medium text-brand hover:underline" data-testid="fu-open-chat">Open TikTok<ExternalLink className="size-3" /></a> <span className="text-ink-3">(opening a chat is not recorded)</span></p>
          <div className="flex flex-wrap items-center gap-3">
            <span className="font-medium text-ink-2">Sent by</span>
            {(["whatsapp", "tiktok"] as const).map((c) => <label key={c} className="inline-flex items-center gap-1"><input type="radio" name={`ch-${id}`} checked={channel === c} onChange={() => setChannel(c)} data-testid={`fu-channel-${c}`} />{c === "whatsapp" ? "WhatsApp" : "TikTok"}</label>)}
          </div>
          <div>
            <p className="mb-1 font-medium text-ink-2">{all.length > 1 ? "This message covers" : "This message covers the ask"}</p>
            <ul className="space-y-1.5">
              {all.map((a) => (
                <li key={a.id} className="rounded-md border border-line bg-surface px-2.5 py-1.5" data-testid="fu-cover" data-id={a.id}>
                  <label className="flex items-start gap-2"><input type="checkbox" checked={a.id === id || st(a.id).on} disabled={a.id === id} onChange={(e) => patch(a.id, { on: e.target.checked })} data-testid="fu-cover-tick" className="mt-0.5" /><span><b className="font-semibold text-ink">{a.label}</b><span className="block text-ink-3">{a.ask.length > 110 ? `${a.ask.slice(0, 107)}…` : a.ask}</span></span></label>
                  {(a.id === id || st(a.id).on) && (
                    <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 pl-6 text-ink-2">
                      <span>Check progress on</span>
                      <input type="date" value={st(a.id).date} disabled={st(a.id).none} onChange={(e) => patch(a.id, { date: e.target.value })} data-testid="fu-check-date" className="h-7 rounded-md border border-line-strong bg-surface px-1.5 text-[12.5px] text-ink outline-none focus:border-brand disabled:opacity-40" />
                      <label className="inline-flex items-center gap-1"><input type="checkbox" checked={st(a.id).none} onChange={(e) => patch(a.id, { none: e.target.checked })} data-testid="fu-check-none" />No further check</label>
                    </div>
                  )}
                </li>
              ))}
            </ul>
          </div>
          <input value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} placeholder="Note (optional)" aria-label="Note" data-testid="fu-log-note" className="h-8 w-full rounded-lg border border-line-strong bg-surface px-2.5 text-[12.5px] text-ink outline-none focus:border-brand" />
          <div className="flex gap-2">
            <button type="submit" disabled={pending || !key || chosen.some((a) => !st(a.id).none && !st(a.id).date)} className={buttonClasses({ variant: "primary", size: "sm" })} data-testid="fu-log-save">{pending ? "Saving…" : "Record Contact"}</button>
            <button type="button" onClick={() => setLogging(false)} className={buttonClasses({ variant: "ghost", size: "sm" })}>Close</button>
          </div>
          <p className="text-[11.5px] text-ink-3">Saves one contact{chosen.length > 1 ? ` for ${chosen.length} asks` : ""}, completes {chosen.length > 1 ? "them" : "the ask"} and schedules the checks above (owner and product stay the same).</p>
        </form>
      )}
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
