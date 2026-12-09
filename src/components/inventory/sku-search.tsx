"use client";

import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { ChevronDown, Search } from "lucide-react";
import { href } from "@/lib/url";

/**
 * Type, or open the list and pick: nothing loads until the search icon (or Enter) is pressed.
 * `param` is the address key the text is kept in; `keep` is everything else in the address that stays as it is.
 */
export function SkuSearch({ value, param = "q", keep, options, placeholder = "Search Or Choose SKU / Product", testId = "sm-search" }: {
  value: string; param?: string; keep: Record<string, string | undefined>; options?: { sku: string; label: string }[]; placeholder?: string; testId?: string;
}) {
  const router = useRouter();
  const [v, setV] = useState(value), [open, setOpen] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const go = () => { setOpen(false); input.current?.blur(); router.push(href("/inventory/stock-movement", { ...keep, [param]: v.trim() || undefined })); };
  const t = v.trim().toLowerCase();
  const list = options ?? [];
  const shown = !t || v === value ? list : list.filter((o) => `${o.sku} ${o.label}`.toLowerCase().includes(t));
  return (
    <form onSubmit={(e) => { e.preventDefault(); go(); }} className="relative flex items-center gap-1.5">
      <div className="relative">
        <input ref={input} name={param} value={v} autoComplete="off" placeholder={placeholder} data-testid={testId} role={options ? "combobox" : undefined} aria-expanded={options ? open : undefined}
          onFocus={() => options && setOpen(true)} onBlur={() => setTimeout(() => setOpen(false), 120)} onChange={(e) => { setV(e.target.value); if (options) setOpen(true); }}
          className={`h-9 w-72 rounded-lg border border-line-strong bg-surface pl-3 text-[13px] ${options ? "pr-8" : "pr-3"}`} />
        {options && <button type="button" tabIndex={-1} aria-label="Show all SKUs" onMouseDown={(e) => { e.preventDefault(); setOpen((o) => !o); input.current?.focus(); }} className="absolute top-0 right-0 flex h-9 w-8 items-center justify-center text-ink-3"><ChevronDown className="size-4" /></button>}
        {options && open && (
          <ul role="listbox" data-testid={`${testId}-list`} className="absolute top-10 left-0 z-30 max-h-72 w-[26rem] max-w-[90vw] overflow-auto rounded-xl border border-line bg-surface p-1 shadow-lg">
            {shown.length === 0 && <li className="px-3 py-2 text-[13px] text-ink-3">No SKU matches. Press the search icon to search the text.</li>}
            {shown.map((o) => (
              <li key={o.sku} role="option" aria-selected={o.sku === v} data-testid={`${testId}-opt`} onMouseDown={(e) => { e.preventDefault(); setV(o.sku); setOpen(false); }}
                className={`flex cursor-pointer items-baseline justify-between gap-3 rounded-lg px-3 py-1.5 text-[13px] hover:bg-surface-2 ${o.sku === v ? "bg-brand-soft text-brand" : "text-ink"}`}>
                <span className="font-mono text-[12px]">{o.sku}</span><span className="truncate text-[12px] text-ink-3" title={o.label}>{o.label}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
      <button type="submit" aria-label="Search" data-testid={`${testId}-go`} className="inline-flex size-9 cursor-pointer items-center justify-center rounded-lg border border-line-strong text-ink-2 transition-transform duration-75 hover:bg-surface-2 active:scale-90 active:border-brand active:bg-brand-soft active:text-brand focus-visible:ring-2 focus-visible:ring-brand/40 focus-visible:outline-none"><Search className="size-4" /></button>
      {value && <button type="button" onClick={() => { setV(""); router.push(href("/inventory/stock-movement", { ...keep, [param]: undefined })); }} className="text-[12px] text-ink-3 hover:text-ink">Clear</button>}
    </form>
  );
}
