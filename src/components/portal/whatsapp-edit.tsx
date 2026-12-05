"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { MessageCircle } from "lucide-react";
import { setWhatsApp } from "@/app/actions/portal";
import { cn } from "@/lib/utils";

/** The small WhatsApp sign next to a creator: green when a number is saved. Click to see, open or change the number. */
export function WhatsAppEdit({ username, phone, canEdit }: { username: string; phone: string | null; canEdit: boolean }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [v, setV] = useState(phone ?? "");
  const [err, setErr] = useState("");
  const [pending, start] = useTransition();
  const stop = (e: React.SyntheticEvent) => { e.stopPropagation(); };
  const save = () => start(async () => { const r = await setWhatsApp(username, v); if ("error" in r) setErr(r.error); else { setErr(""); setOpen(false); router.refresh(); } });
  return (
    <span className="relative inline-flex" onClick={stop}>
      <button type="button" onClick={(e) => { e.preventDefault(); e.stopPropagation(); setOpen((o) => !o); }} aria-label={phone ? `WhatsApp ${phone}` : "Add WhatsApp number"} title={phone ? `WhatsApp ${phone}` : "No WhatsApp number"}
        className={cn("inline-flex size-5 items-center justify-center rounded-full", phone ? "bg-good-soft text-good" : "bg-surface-2 text-ink-3")} data-testid="pp-wa"><MessageCircle className="size-3" /></button>
      {open && (
        <span className="absolute top-6 left-0 z-20 w-64 rounded-lg border border-line bg-surface p-2.5 text-[12.5px] shadow-elev-2" data-testid="pp-wa-box">
          {canEdit ? (
            <form className="flex flex-col gap-2" onSubmit={(e) => { e.preventDefault(); save(); }}>
              <input value={v} onChange={(e) => setV(e.target.value)} placeholder="60123456789" aria-label="WhatsApp number" data-testid="pp-wa-input" className="h-8 rounded-md border border-line-strong bg-surface px-2 text-[12.5px] text-ink outline-none focus:border-brand" />
              <span className="flex items-center gap-2">
                <button type="submit" disabled={pending} className="rounded-md bg-brand px-2.5 py-1 font-medium text-white disabled:opacity-50" data-testid="pp-wa-save">{pending ? "Saving…" : "Save"}</button>
                {phone && <a href={`https://wa.me/${phone.replace(/\D/g, "")}`} target="_blank" rel="noopener noreferrer" className="font-medium text-brand hover:underline">Open chat</a>}
                <button type="button" onClick={() => setOpen(false)} className="ml-auto text-ink-3 hover:text-ink">Close</button>
              </span>
              {err && <span className="text-critical" role="alert">{err}</span>}
            </form>
          ) : <span className="text-ink-2">{phone ?? "No WhatsApp number saved."}</span>}
        </span>
      )}
    </span>
  );
}
