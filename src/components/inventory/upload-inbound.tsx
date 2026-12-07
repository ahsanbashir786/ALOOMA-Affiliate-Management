"use client";

import { useRef, useState, useTransition } from "react";
import { Upload, X } from "lucide-react";
import { uploadAlternates, uploadBundles, uploadInbound, uploadOrderFormat, uploadTransit, type TransitResult, type AltResult, type BundleResult, type FormatResult, type UploadResult } from "@/app/actions/inventory";

const base = "inline-flex h-9 items-center gap-1.5 rounded-lg px-3 text-[13px] font-medium disabled:opacity-50";

/** One upload: choose the file, see its name, then press Upload. Only this box goes grey while it uploads. */
function Box<R extends { error: string } | { ok: true }>({ label, id, send, done }: { label: string; id: string; send: (fd: FormData) => Promise<R>; done: (r: Exclude<R, { error: string }>) => React.ReactNode }) {
  const ref = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [res, setRes] = useState<R | null>(null);
  const [busy, start] = useTransition();
  const clear = () => { setFile(null); if (ref.current) ref.current.value = ""; };
  const go = () => {
    if (!file) return;
    const fd = new FormData(); fd.set("file", file);
    start(async () => { setRes(await send(fd)); clear(); });
  };
  return (
    <div className="flex flex-col items-end gap-1">
      <div className="flex items-center gap-1.5">
        <input ref={ref} type="file" accept=".xlsx" className="hidden" data-testid={`${id}-file`} onChange={(e) => { setFile(e.target.files?.[0] ?? null); setRes(null); }} />
        {!file ? (
          <button type="button" disabled={busy} onClick={() => ref.current?.click()} data-testid={`${id}-choose`} className={`${base} border border-line-strong bg-surface text-ink hover:bg-surface-2`}>
            <Upload className="size-4" />{label}
          </button>
        ) : (
          <>
            <span className="inline-flex h-9 max-w-[200px] items-center gap-1.5 rounded-lg border border-line-strong bg-surface-2 pl-3 pr-1.5 text-[12.5px] text-ink-2" data-testid={`${id}-name`}>
              <span className="truncate">{file.name}</span>
              <button type="button" disabled={busy} onClick={clear} aria-label="Remove file" className="rounded p-0.5 hover:bg-surface"><X className="size-3.5" /></button>
            </span>
            <button type="button" disabled={busy} onClick={go} data-testid={`${id}-go`} className={`${base} bg-brand text-white hover:opacity-90`}>
              <Upload className="size-4" />{busy ? "Uploading…" : "Upload"}
            </button>
          </>
        )}
      </div>
      {res && ("error" in res
        ? <p className="max-w-xs text-right text-[12px] text-critical" data-testid={`${id}-result`}>{res.error}</p>
        : <div className="max-w-xs text-right text-[12px] text-ink-2" data-testid={`${id}-result`}>{done(res as Exclude<R, { error: string }>)}</div>)}
    </div>
  );
}

export function UploadInbound({ readOnly }: { readOnly: boolean }) {
  if (readOnly) return null;
  return (
    <div className="flex flex-wrap items-start gap-3">
      <Box<UploadResult> id="inv" label="Upload New Inventory"
        send={uploadInbound}
        done={(r) => { const x = r as Extract<UploadResult, { ok: true }>; return (<>
          <p className="font-medium text-good">Saved {x.rows.toLocaleString("en-MY")} rows ({x.pieces.toLocaleString("en-MY")} pcs) from {x.orders.length} orders{x.replaced ? `, replacing ${x.replaced} old rows` : ""}.</p>
          {x.cleared.length > 0 && <p>In transit order{x.cleared.length > 1 ? "s" : ""} {x.cleared.join(", ")} arrived, so removed from Inventory In Transit.</p>}
          {x.skipped.length > 0 && <p className="text-warn">Skipped {x.skipped.length}: {x.skipped.slice(0, 4).map((s) => `row ${s.row} (${s.why})`).join("; ")}{x.skipped.length > 4 ? "…" : ""}</p>}</>); }} />
      <Box<BundleResult> id="inv-b" label="Upload Bundle SKU"
        send={uploadBundles}
        done={(r) => { const x = r as Extract<BundleResult, { ok: true }>; return (<>
          <p className="font-medium text-good">Saved {x.sets} bundles ({x.rows} part lines, {x.sheets} sheets).</p>
          {x.skipped.length > 0 && <p className="text-warn">Skipped {x.skipped.length}: {x.skipped.slice(0, 3).map((k) => `${k.sheet} row ${k.row} (${k.why})`).join("; ")}</p>}</>); }} />
      <Box<AltResult> id="inv-a" label="Upload Alternate SKU"
        send={uploadAlternates}
        done={(r) => { const x = r as Extract<AltResult, { ok: true }>; return (<>
          <p className="font-medium text-good">Saved {x.count} alternate SKUs.{x.builtIn ? ` (${x.builtIn} FBS-/SH- ones are already covered.)` : ""}</p>
          {x.skipped.length > 0 && <p className="text-warn">Skipped {x.skipped.length}: {x.skipped.slice(0, 3).map((k) => `row ${k.row} (${k.why})`).join("; ")}</p>}</>); }} />
      <Box<FormatResult> id="inv-f" label="Upload Inventory Order Format"
        send={uploadOrderFormat}
        done={(r) => { const x = r as Extract<FormatResult, { ok: true }>; return (<>
          <p className="font-medium text-good">Saved {x.count} SKUs.</p>
          {x.skipped.length > 0 && <p className="text-warn">Skipped {x.skipped.length}: {x.skipped.slice(0, 3).map((k) => `row ${k.row} (${k.why})`).join("; ")}</p>}</>); }} />
    </div>
  );
}

/** Upload Inventory In Transit: the purchase file with the Inbound Date column empty. */
export function UploadTransit({ readOnly }: { readOnly: boolean }) {
  if (readOnly) return null;
  return (
    <Box<TransitResult> id="tr" label="Upload Inventory In Transit"
      send={uploadTransit}
      done={(r) => { const x = r as Extract<TransitResult, { ok: true }>; return (<>
        <p className="font-medium text-good">Saved {x.rows.toLocaleString("en-MY")} rows ({x.pieces.toLocaleString("en-MY")} pcs) for order {x.orders.join(", ")}{x.replaced ? `, replacing ${x.replaced} old rows` : ""}. Now choose its expected inbound date.</p>
        {x.alreadyInbound.length > 0 && <p className="text-warn">Order {x.alreadyInbound.join(", ")} is already inbound, left out.</p>}
        {x.skipped.length > 0 && <p className="text-warn">Skipped {x.skipped.length}: {x.skipped.slice(0, 3).map((k) => `row ${k.row} (${k.why})`).join("; ")}</p>}</>); }} />
  );
}
