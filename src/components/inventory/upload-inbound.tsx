"use client";

import { useRef, useState, useTransition } from "react";
import { Upload } from "lucide-react";
import { uploadInbound, type UploadResult } from "@/app/actions/inventory";
import { InfoTip } from "@/components/ui/info-tip";

/** Upload Purchases: the Excel with one row per SKU per purchase order. */
export function UploadInbound({ readOnly }: { readOnly: boolean }) {
  const ref = useRef<HTMLInputElement>(null);
  const [res, setRes] = useState<UploadResult | null>(null);
  const [busy, start] = useTransition();
  if (readOnly) return null;
  const go = (f: File | undefined) => {
    if (!f) return;
    const fd = new FormData(); fd.set("file", f);
    start(async () => { setRes(await uploadInbound(fd)); if (ref.current) ref.current.value = ""; });
  };
  return (
    <div className="flex flex-col items-end gap-1">
      <div className="flex items-center gap-1.5">
        <input ref={ref} type="file" accept=".xlsx" className="hidden" data-testid="inv-file" onChange={(e) => go(e.target.files?.[0])} />
        <button type="button" disabled={busy} onClick={() => ref.current?.click()} data-testid="inv-upload"
          className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-line-strong bg-surface px-3 text-[13px] font-medium text-ink hover:bg-surface-2 disabled:opacity-50">
          <Upload className="size-4" />{busy ? "Uploading…" : "Upload Purchases"}
        </button>
        <InfoTip>Excel (.xlsx), first sheet, with these columns: Order No, Inbound Date, Product Name, Variation, SKU, Inbound Qty, Landing Cost (RM). Uploading an Order No that is already saved replaces that order, so the same file is safe to upload again.</InfoTip>
      </div>
      {res && ("error" in res
        ? <p className="max-w-sm text-right text-[12px] text-critical" data-testid="inv-result">{res.error}</p>
        : <div className="max-w-sm text-right text-[12px] text-ink-2" data-testid="inv-result">
            <p className="font-medium text-good">Saved {res.rows.toLocaleString("en-MY")} rows ({res.pieces.toLocaleString("en-MY")} pcs) from {res.orders.length} orders{res.replaced ? `, replacing ${res.replaced} old rows` : ""}.</p>
            {res.skipped.length > 0 && <p className="text-warn">Skipped {res.skipped.length}: {res.skipped.slice(0, 4).map((s) => `row ${s.row} (${s.why})`).join("; ")}{res.skipped.length > 4 ? "…" : ""}</p>}
          </div>)}
    </div>
  );
}
