"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Undo2 } from "lucide-react";
import { undoContact } from "@/app/actions/follow-ups";

/** Undo Contact: restores the asks, removes the checks it scheduled. Refused (nothing changed) if a check was worked or an ask would be duplicated. */
export function UndoContact({ contactId }: { contactId: number }) {
  const router = useRouter();
  const [err, setErr] = useState("");
  const [pending, start] = useTransition();
  return (
    <span className="mt-0.5 block text-[12px]">
      <button type="button" disabled={pending} data-testid="fu-undo-contact" className="inline-flex items-center gap-1 font-medium text-brand hover:underline disabled:opacity-50"
        onClick={() => start(async () => { const r = await undoContact({ contactId }); if ("error" in r) setErr(r.error); else { setErr(""); router.refresh(); } })}><Undo2 className="size-3" />Undo Contact</button>
      {err && <span className="ml-2 text-critical" role="alert" data-testid="fu-undo-error">{err}</span>}
    </span>
  );
}
