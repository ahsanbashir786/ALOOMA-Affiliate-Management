"use client";

import { Fragment, useState } from "react";
import { ChevronRight } from "lucide-react";
import { Td, Th } from "@/components/ui/primitives";
import { TransitDate } from "./transit-row-actions";

type Item = { sku: string; product: string; variation: string; qty: number; unit: number; cost: number };
export type TransitRow = { order: number; skus: number; pieces: number; cost: number; date: string; counted: string; countedLabel: string; items: Item[] };
const int = (n: number) => n.toLocaleString("en-MY", { maximumFractionDigits: 0 });

/** Inventory In Transit: one row per order; click an order to see its lines (Product, Variation, SKU, Quantity, Unit Cost). */
export function TransitTable({ rows, readOnly }: { rows: TransitRow[]; readOnly: boolean }) {
  const [open, setOpen] = useState<number | null>(null);
  return (
    <table className="w-full min-w-[640px] border-collapse" data-testid="tr-table">
      <thead><tr><Th>Order No</Th><Th align="right">SKUs</Th><Th align="right">Pieces</Th><Th align="right">Cost (RM)</Th><Th>Expected Inbound Date</Th></tr></thead>
      <tbody>
        {rows.map((t) => (
          <Fragment key={t.order}>
            <tr data-testid="tr-row" data-order={t.order}>
              <Td><button type="button" onClick={() => setOpen(open === t.order ? null : t.order)} aria-expanded={open === t.order} data-testid={`tr-open-${t.order}`} className="inline-flex items-center gap-1 font-medium hover:text-brand"><ChevronRight className={`size-4 transition-transform ${open === t.order ? "rotate-90" : ""}`} />Order {t.order}</button></Td>
              <Td align="right">{int(t.skus)}</Td>
              <Td align="right" data-k="pcs">{int(t.pieces)}</Td>
              <Td align="right">RM {int(t.cost)}</Td>
              <Td><div className="flex items-center gap-2"><TransitDate order={t.order} value={t.date} readOnly={readOnly} />{!t.date && <span className="text-[12px] text-warn" data-testid="tr-nodate">Not chosen: counted from {t.countedLabel}</span>}</div></Td>
            </tr>
            {open === t.order && (
              <tr data-testid="tr-detail"><td colSpan={5} className="bg-surface-2 px-5 py-3">
                <table className="w-full border-collapse text-[13px]">
                  <thead><tr><Th>Product</Th><Th>Variation</Th><Th>SKU</Th><Th align="right">Quantity</Th><Th align="right">Unit Cost (RM)</Th></tr></thead>
                  <tbody>{t.items.map((i, k) => <tr key={k} data-testid="tr-line"><Td>{i.product}</Td><Td>{i.variation}</Td><Td className="font-mono text-[12px]">{i.sku}</Td><Td align="right">{int(i.qty)}</Td><Td align="right">{i.unit.toFixed(2)}</Td></tr>)}</tbody>
                </table>
              </td></tr>
            )}
          </Fragment>
        ))}
        {!rows.length && <tr><Td colSpan={5} className="py-8 text-center text-ink-3">Nothing in transit.</Td></tr>}
      </tbody>
    </table>
  );
}
