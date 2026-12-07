"use client";

import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { ChevronDown, Search } from "lucide-react";
import { href } from "@/lib/url";

/** Type to search (Enter), or open the list and pick a SKU: picking one shows just that SKU. */
export function SkuSearch({ q, from, to, need, options }: { q: string; from?: string; to?: string; need: boolean; options: { sku: string; label: string }[] }) {
  const router = useRouter();
  const [v, setV] = useState(q), [open, setOpen] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const go = (x: string) => { setOpen(false); input.current?.blur(); router.push(href("/inventory/stock-movement", { from, to, q: x.trim() || undefined, need: need ? "yes" : undefined })); };
  const t = v.trim().toLowerCase();
  const shown = !t || v === q ? options : options.filter((o) => `${o.sku} ${o.label}`.toLowerCase().includes(t));
  return (
    <form onSubmit={(e) => { e.preventDefault(); go(v); }} className="relative flex items-center gap-1.5">
      <div className="relative">
        <input ref={input} name="q" value={v} autoComplete="off" placeholder="Search Or Choose SKU / Product" data-testid="sm-search" role="combobox" aria-expanded={open} aria-controls="sm-list"
          onFocus={() => setOpen(true)} onBlur={() => setTimeout(() => setOpen(false), 120)} onChange={(e) => { setV(e.target.value); setOpen(true); }}
          className="h-9 w-72 rounded-lg border border-line-strong bg-surface pl-3 pr-8 text-[13px]" />
        <button type="button" tabIndex={-1} aria-label="Show all SKUs" onMouseDown={(e) => { e.preventDefault(); setV(""); setOpen((o) => !o); input.current?.focus(); }} className="absolute top-0 right-0 flex h-9 w-8 items-center justify-center text-ink-3"><ChevronDown className="size-4" /></button>
        {open && (
          <ul id="sm-list" role="listbox" data-testid="sm-list" className="absolute top-10 left-0 z-30 max-h-72 w-[26rem] max-w-[90vw] overflow-auto rounded-xl border border-line bg-surface p-1 shadow-lg">
            {shown.length === 0 && <li className="px-3 py-2 text-[13px] text-ink-3">No SKU matches. Press Enter to search the text.</li>}
            {shown.map((o) => (
              <li key={o.sku} role="option" aria-selected={o.sku === q} data-testid="sm-opt" onMouseDown={(e) => { e.preventDefault(); setV(o.sku); go(o.sku); }}
                className={`flex cursor-pointer items-baseline justify-between gap-3 rounded-lg px-3 py-1.5 text-[13px] hover:bg-surface-2 ${o.sku === q ? "bg-brand-soft text-brand" : "text-ink"}`}>
                <span className="font-mono text-[12px]">{o.sku}</span><span className="truncate text-[12px] text-ink-3">{o.label}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
      <button type="submit" aria-label="Search" data-testid="sm-search-go" className="inline-flex size-9 items-center justify-center rounded-lg border border-line-strong text-ink-2 hover:bg-surface-2"><Search className="size-4" /></button>
      {q && <button type="button" onClick={() => { setV(""); go(""); }} className="text-[12px] text-ink-3 hover:text-ink">Clear</button>}
    </form>
  );
}
