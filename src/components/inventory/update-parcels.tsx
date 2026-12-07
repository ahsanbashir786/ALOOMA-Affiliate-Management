"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { RefreshCw } from "lucide-react";

/** Asks TikTok and Shopee for the latest parcel status of cancelled orders and returns; press again while some are left. */
export function UpdateParcels({ label = "Update Return Status Now" }: { label?: string }) {
  const router = useRouter();
  const [msg, setMsg] = useState<string | null>(null), [busy, start] = useTransition();
  const go = () => start(async () => {
    setMsg(null);
    const r = await fetch("/api/inventory/parcels", { method: "POST" });
    const j = (await r.json().catch(() => null)) as { tiktok?: number; shopee?: number; left?: number; note?: string | null; error?: string } | null;
    if (!r.ok || !j) { setMsg(j?.error ?? "Could not update."); return; }
    setMsg(`Checked ${j.tiktok ?? 0} TikTok and ${j.shopee ?? 0} Shopee orders and returns.${j.left ? ` ${j.left} more are waiting; press again.` : " All are up to date."}${j.note ? ` (${j.note})` : ""}`);
    router.refresh();
  });
  return (
    <div className="mt-2 flex flex-wrap items-center gap-3">
      <button type="button" disabled={busy} onClick={go} data-testid="sm-parcels-update" className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-line-strong bg-surface px-3 text-[13px] font-medium text-ink hover:bg-surface-2 disabled:opacity-50"><RefreshCw className={`size-4 ${busy ? "animate-spin" : ""}`} />{busy ? "Updating… (up to a minute)" : label}</button>
      {msg && <span className="text-[12.5px] text-ink-2" data-testid="sm-parcels-msg">{msg}</span>}
    </div>
  );
}
