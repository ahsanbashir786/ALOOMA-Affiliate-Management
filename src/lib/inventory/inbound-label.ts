import type { Source } from "./fifo";

/** What the Inbound Date cell of a sale shows. Pieces with no stock and no In Transit order behind them show nothing (blank). */
export type InboundLine = { date: string | null; order: number | null; qty: number; expected: boolean };

export function inboundLines(from: Source[]): InboundLine[] {
  return from
    .filter((s) => s.day !== null)
    .map((s) => ({ date: s.expected && s.guess ? null : s.day, order: s.order, qty: s.qty, expected: !!s.expected }));
}
