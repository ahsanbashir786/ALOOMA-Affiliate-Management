"use client";

import { useState, useTransition } from "react";
import { CheckCircle2, Loader2, PackageSearch, XCircle } from "lucide-react";

type Step = { name: string; ok: boolean; message: string; fields: string[]; words: { key: string; values: string[] }[]; last: string | null };

/** Asks the platform, for a few real cases, what it says about failed deliveries, returns and parcel status. Read-only, nothing saved. */
export function ParcelCheck({ src, label }: { src: "tiktok" | "shopee"; label: string }) {
  const [ids, setIds] = useState("");
  const [steps, setSteps] = useState<Step[] | null>(null), [err, setErr] = useState<string | null>(null), [pending, start] = useTransition();
  const run = () => start(async () => {
    setErr(null); setSteps(null);
    const r = await fetch(`/api/parcel-check?src=${src}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ ids }) });
    const j = (await r.json().catch(() => null)) as { steps?: Step[]; error?: string } | null;
    if (!r.ok || !j?.steps) setErr(j?.error ?? "The check could not run."); else setSteps(j.steps);
  });
  return (
    <div className="space-y-3" data-testid={`parcel-${src}`}>
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" disabled={pending} onClick={run} data-testid={`parcel-${src}-run`} className="inline-flex h-10 items-center gap-2 rounded-lg border border-line-strong bg-surface px-4 text-[14px] font-medium text-ink hover:bg-surface-2 disabled:opacity-50">
          {pending ? <Loader2 className="size-4 animate-spin" /> : <PackageSearch className="size-4" />}{pending ? "Asking…" : `Check Failed Delivery And Return Status (${label})`}
        </button>
        <p className="text-[13px] text-ink-3">Asks {label} about a few real cases. Only looks, saves nothing, shows no customer details.</p>
      </div>
      <input value={ids} onChange={(e) => setIds(e.target.value)} placeholder="Optional: type up to 5 order IDs of failed deliveries or returns to test those exact orders" data-testid={`parcel-${src}-ids`} className="h-10 w-full max-w-2xl rounded-lg border border-line-strong bg-surface px-3 text-[13px]" />
      {err && <p role="alert" className="rounded-lg bg-critical-soft px-3.5 py-2.5 text-[13.5px] text-critical">{err}</p>}
      {steps && (
        <ul className="divide-y divide-line overflow-hidden rounded-xl border border-line text-[13px]" data-testid={`parcel-${src}-steps`}>
          {steps.map((s, i) => (
            <li key={i} className="space-y-1.5 px-4 py-3">
              <p className="flex items-center gap-2 font-semibold text-ink">{s.ok ? <CheckCircle2 className="size-4 text-good" /> : <XCircle className="size-4 text-critical" />}{s.name}</p>
              {!s.ok && <p className="text-critical">{label} said: {s.message}</p>}
              {s.ok && s.words.length === 0 && <p className="text-ink-3">Answered, but no status words in it (no matching cases found).</p>}
              {s.words.map((w) => <p key={w.key} className="text-ink-2"><span className="font-mono text-[12px] text-ink-3">{w.key}</span>: {w.values.join(" · ")}</p>)}
              {s.last && <p className="text-ink-2"><span className="text-ink-3">Courier steps (newest first):</span> {s.last}</p>}
              {s.ok && s.fields.length > 0 && <details className="text-ink-3"><summary className="cursor-pointer">Fields that came back</summary><p className="mt-1 font-mono text-[12px]">{s.fields.join(", ")}</p></details>}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
