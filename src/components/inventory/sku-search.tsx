"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { href } from "@/lib/url";

/** Type to search, or pick a SKU from the list: choosing one opens just that SKU. */
export function SkuSearch({ q, from, to, need, options }: { q: string; from?: string; to?: string; need: boolean; options: { sku: string; label: string }[] }) {
  const router = useRouter();
  const [v, setV] = useState(q);
  const go = (x: string) => router.push(href("/inventory/stock-movement", { from, to, q: x.trim() || undefined, need: need ? "yes" : undefined }));
  return (
    <form onSubmit={(e) => { e.preventDefault(); go(v); }} className="flex items-center gap-1.5">
      <input name="q" value={v} list="sm-skus" autoComplete="off" placeholder="Search Or Choose SKU / Product" data-testid="sm-search"
        onChange={(e) => { setV(e.target.value); if (options.some((o) => o.sku === e.target.value)) go(e.target.value); }}
        className="h-9 w-64 rounded-lg border border-line-strong bg-surface px-3 text-[13px]" />
      <datalist id="sm-skus">{options.map((o) => <option key={o.sku} value={o.sku}>{o.label}</option>)}</datalist>
      {q && <button type="button" onClick={() => { setV(""); go(""); }} className="text-[12px] text-ink-3 hover:text-ink">Clear</button>}
    </form>
  );
}
