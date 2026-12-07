"use client";

import { useState, useTransition } from "react";
import { Trash2 } from "lucide-react";
import { removeTransit, setTransitDate } from "@/app/actions/inventory";

/** The expected inbound date of an in-transit order: a calendar; it saves as soon as a date is chosen. */
export function TransitDate({ order, value, readOnly }: { order: number; value: string; readOnly: boolean }) {
  const [v, setV] = useState(value), [busy, start] = useTransition(), [err, setErr] = useState("");
  return (
    <span className="inline-flex flex-col items-start">
      <input type="date" value={v} disabled={readOnly || busy} data-testid={`tr-date-${order}`} min="2020-01-01" max="2035-12-31"
        onChange={(e) => { const d = e.target.value; setV(d); setErr(""); start(async () => { const r = await setTransitDate(order, d); if ("error" in r) setErr(r.error); }); }}
        className="h-9 rounded-lg border border-line-strong bg-surface px-2.5 text-[13px] text-ink disabled:opacity-60" />
      {err && <span className="text-[12px] text-critical">{err}</span>}
    </span>
  );
}

/** One remove control for the whole section: choose an order (or all orders) and press Remove. */
export function TransitRemove({ orders, readOnly }: { orders: number[]; readOnly: boolean }) {
  const [busy, start] = useTransition(), [pick, setPick] = useState("");
  if (readOnly || !orders.length) return null;
  const go = () => {
    const n = pick === "all" ? null : Number(pick);
    if (!pick || !window.confirm(n === null ? "Remove every order from Inventory In Transit?" : `Remove order ${n} from Inventory In Transit?`)) return;
    start(async () => { await removeTransit(n); setPick(""); });
  };
  return (
    <div className="flex items-center gap-2">
      <select value={pick} onChange={(e) => setPick(e.target.value)} disabled={busy} data-testid="tr-remove-pick" className="h-9 rounded-lg border border-line-strong bg-surface px-2.5 text-[13px] text-ink">
        <option value="">Choose Order To Remove</option>
        {orders.map((o) => <option key={o} value={o}>Order {o}</option>)}
        {orders.length > 1 && <option value="all">All Orders</option>}
      </select>
      <button type="button" disabled={busy || !pick} onClick={go} data-testid="tr-remove-go" className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-line-strong px-3 text-[13px] text-ink-2 hover:bg-surface-2 disabled:opacity-50"><Trash2 className="size-4" />Remove</button>
    </div>
  );
}
