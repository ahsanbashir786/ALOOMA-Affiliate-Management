// Stock Movement engine. Pure: no database, so it can be tested on its own.
//
// One SKU at a time, day by day, first in first out:
//  - Inbound stock is a layer (date, quantity, landed unit cost). Layers are used oldest first.
//  - A sale takes units out of the oldest layers (and remembers what they cost).
//  - Goods that come back are put into a layer of their own, at the cost they left with, dated the day they came back:
//      restock = an order cancelled before it shipped (plain Stock again),
//      fd      = a parcel that was shipped but delivery failed and it came back (Failed Delivery),
//      cr      = a customer return that came back (Returned).
//    lost = goods lost on the way back: never put back, only counted (Lost).
//    They are sellable again, and are used oldest first together with everything else.
//  - On the same day: inbound first, then returns, then sales.
//  - If a sale finds no stock (orders older than the first inbound), the stock shows negative until stock arrives; the missing units are cost RM 0 and are counted, never hidden.

export type Inbound = { sku: string; day: string; qty: number; unit: number; order: number };
export type Kind = "sale" | "restock" | "fd" | "cr" | "lost";
export type Move = { sku: string; day: string; qty: number; kind: Kind; ref: string; /** When it happened (ms). Inside one day, movements are counted in this order (a cancel after its own sale). */ at?: number; /** TikTok marks the order as a pre-order. */ pre?: boolean };
export type SkuState = { stock: number; fd: number; cr: number; stockValue: number; fdValue: number; crValue: number; short: number; lost: number; lostValue: number };
export type SkuResult = SkuState & { sold: number; lastUnit: number | null };

type Layer = { day: string; qty: number; unit: number; kind: "stock" | "fd" | "cr"; seq: number };
type EvLike = { day: string; rank: number; ord: number; at?: number };
/** Day by day; purchases first on their day; then by time when both movements have one, otherwise returns before sales. */
const byTime = (a: EvLike, b: EvLike) => (a.day < b.day ? -1 : a.day > b.day ? 1 : a.rank === 0 || b.rank === 0 ? a.rank - b.rank : (a.at != null && b.at != null && a.at !== b.at ? a.at - b.at : a.at != null && b.at != null ? 0 : a.rank - b.rank)) || a.ord - b.ord;
const RANK: Record<Kind | "in", number> = { in: 0, restock: 1, fd: 1, cr: 1, lost: 1, sale: 2 };

/**
 * Stock of one SKU at the end of `asOf`. `window` is the days whose sales make Sales/Day: units sold on those days that did not later come back.
 */
export function stockOf(sku: string, inbound: Inbound[], moves: Move[], asOf: string, window?: { from: string; to: string }): SkuResult {
  type Ev = { day: string; rank: number; ord: number; at?: number; in?: Inbound; mv?: Move };
  const evs: Ev[] = [];
  inbound.forEach((i, n) => { if (i.sku === sku && i.day <= asOf) evs.push({ day: i.day, rank: RANK.in, ord: i.order * 100000 + n, in: i }); });
  moves.forEach((m, n) => { if (m.sku === sku && m.day <= asOf) evs.push({ day: m.day, rank: RANK[m.kind], ord: n, at: m.at, mv: m }); });
  evs.sort(byTime);
  const layers: Layer[] = [];
  let seq = 0, short = 0, lastUnit: number | null = null;
  const took = new Map<string, { q: number; cost: number }>(); // what each order's units cost when they left
  const saleDay = new Map<string, { day: string; qty: number }>();
  const back = new Map<string, number>();
  let sold = 0, lost = 0, lostValue = 0;
  for (const e of evs) {
    if (e.in) {
      const i = e.in; lastUnit = i.unit;
      let q = i.qty;
      if (short > 0) { const pay = Math.min(short, q); short -= pay; q -= pay; }
      if (q > 0) layers.push({ day: i.day, qty: q, unit: i.unit, kind: "stock", seq: seq++ });
      continue;
    }
    const m = e.mv!;
    if (m.kind === "sale") {
      let need = m.qty, cost = 0;
      layers.sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : a.seq - b.seq));
      for (const l of layers) { if (!need) break; const t = Math.min(l.qty, need); l.qty -= t; need -= t; cost += t * l.unit; }
      for (let k = layers.length - 1; k >= 0; k--) if (layers[k].qty === 0) layers.splice(k, 1);
      if (need > 0) short += need;
      const prev = took.get(m.ref) ?? { q: 0, cost: 0 }; took.set(m.ref, { q: prev.q + m.qty, cost: prev.cost + cost });
      const sd = saleDay.get(m.ref); saleDay.set(m.ref, { day: m.day, qty: (sd?.qty ?? 0) + m.qty });
    } else if (m.kind === "lost") {
      // Lost on the way back (failed delivery or customer return): it stays out of stock and is only counted here.
      const t = took.get(m.ref);
      lost += m.qty; lostValue += m.qty * (t && t.q > 0 ? t.cost / t.q : lastUnit ?? 0);
    } else {
      const t = took.get(m.ref);
      const unit = t && t.q > 0 ? t.cost / t.q : lastUnit ?? 0;
      layers.push({ day: m.day, qty: m.qty, unit, kind: m.kind === "restock" ? "stock" : m.kind, seq: seq++ });
      back.set(m.ref, (back.get(m.ref) ?? 0) + m.qty);
    }
  }
  for (const [ref, s] of saleDay) if (window && s.day >= window.from && s.day <= window.to) sold += Math.max(0, s.qty - (back.get(ref) ?? 0));
  const sum = (k: Layer["kind"]) => layers.filter((l) => l.kind === k).reduce((a, l) => ({ q: a.q + l.qty, v: a.v + l.qty * l.unit }), { q: 0, v: 0 });
  const s = sum("stock"), f = sum("fd"), c = sum("cr");
  return { stock: s.q - short, fd: f.q, cr: c.q, stockValue: s.v, fdValue: f.v, crValue: c.v, short, lost, lostValue, sold, lastUnit };
}

/** Days of cover and whether to order: Yes when the stock lasts fewer than 60 days. No sales = no cover figure and No. */
export const COVER_LIMIT = 60;
export function cover(sellable: number, perDay: number): { days: number | null; order: boolean } {
  if (!(perDay > 0)) return { days: null, order: false };
  const days = Math.max(0, sellable) / perDay;
  return { days, order: days < COVER_LIMIT };
}

/** Where the pieces of a sale came from: the purchase they were taken from (first in first out). day/order are null for pieces sold before any stock was recorded. */
export type Source = { day: string | null; order: number | null; qty: number; /** Landing cost per piece of that purchase. */ unit?: number; /** The pieces come from an In Transit order that has not arrived yet (day = its expected day). */ expected?: boolean; /** With expected: the day was not chosen yet (it is only a guess), so it is not shown. */ guess?: boolean };
export type TransitIn = { order: number; day: string; qty: number; unit: number; guess?: boolean };
/** What a sale cost: real (from a purchase), provisional (from an In Transit order), and pieces still without any cost (pending). Never RM 0 for pending pieces. */
export type SaleCost = { real: number; provisional: number; pending: number };
export type Trace = { inbound: Map<Inbound, { closing: number; /** Position in the order the stock was counted. */ idx: number }>; moves: Map<Move, { closing: number; idx: number; from?: Source[]; cost?: SaleCost }> };

/** The same day-by-day run as stockOf, but it remembers for every purchase and movement the closing stock (sellable, after it) and, for sales, the purchases the pieces came from. */
export function traceSku(sku: string, inbound: Inbound[], moves: Move[], asOf: string, transit: TransitIn[] = []): Trace {
  type Ev = { day: string; rank: number; ord: number; at?: number; in?: Inbound; mv?: Move };
  const evs: Ev[] = [];
  inbound.forEach((i, n) => { if (i.sku === sku && i.day <= asOf) evs.push({ day: i.day, rank: RANK.in, ord: i.order * 100000 + n, in: i }); });
  moves.forEach((m, n) => { if (m.sku === sku && m.day <= asOf) evs.push({ day: m.day, rank: RANK[m.kind], ord: n, at: m.at, mv: m }); });
  evs.sort(byTime);
  type L = { day: string; qty: number; seq: number; src: Source[] };
  const layers: L[] = [];
  const took = new Map<string, Source[]>();
  const out: Trace = { inbound: new Map(), moves: new Map() };
  let seq = 0, short = 0, total = 0;
  const queue: { m: Move; left: number }[] = []; // sales that had no stock, oldest first
  const covers = new Map<Move, Source[]>();
  const closing = () => total; // pieces in minus purchases: already includes the pieces sold with no stock
  const takeFrom = (src: Source[], n: number) => { const got: Source[] = []; while (n > 0 && src.length) { const s = src[0], t = Math.min(s.qty, n); got.push({ ...s, qty: t }); n -= t; if (t === s.qty) src.shift(); else s.qty -= t; } return got; };
  const copyFirst = (src: Source[], n: number) => { const got: Source[] = []; for (const s of src) { if (n <= 0) break; const t = Math.min(s.qty, n); got.push({ ...s, qty: t }); n -= t; } return got; };
  const merge = (a: Source[]) => { const m = new Map<string, Source>(); for (const s of a) { const k = `${s.day}|${s.order}|${s.expected ? 1 : 0}`; const p = m.get(k); if (p) p.qty += s.qty; else m.set(k, { ...s }); } return [...m.values()]; };
  for (const [idx, e] of evs.entries()) {
    if (e.in) {
      const i = e.in; let q = i.qty;
      total += q;
      if (short > 0) {
        const pay = Math.min(short, q); short -= pay; q -= pay;
        let rest = pay;
        for (const w of queue) { if (!rest) break; const t = Math.min(w.left, rest); if (t <= 0) continue; w.left -= t; rest -= t; (covers.get(w.m) ?? covers.set(w.m, []).get(w.m)!).push({ day: i.day, order: i.order, qty: t, unit: i.unit }); }
      }
      if (q > 0) layers.push({ day: i.day, qty: q, seq: seq++, src: [{ day: i.day, order: i.order, qty: q, unit: i.unit }] });
      out.inbound.set(i, { closing: closing(), idx });
      continue;
    }
    const m = e.mv!;
    if (m.kind === "sale") {
      let need = m.qty; const got: Source[] = [];
      layers.sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : a.seq - b.seq));
      for (const l of layers) { if (!need) break; const t = Math.min(l.qty, need); l.qty -= t; need -= t; got.push(...takeFrom(l.src, t)); }
      for (let k = layers.length - 1; k >= 0; k--) if (layers[k].qty === 0) layers.splice(k, 1);
      if (need > 0) { short += need; got.push({ day: null, order: null, qty: need }); queue.push({ m, left: need }); }
      total -= m.qty;
      took.set(m.ref, merge([...(took.get(m.ref) ?? []), ...got]));
      out.moves.set(m, { idx, closing: closing(), from: merge(got) });
    } else if (m.kind === "lost") {
      out.moves.set(m, { idx, closing: closing() });
    } else {
      const src = copyFirst(took.get(m.ref) ?? [], m.qty);
      layers.push({ day: m.day, qty: m.qty, seq: seq++, src });
      total += m.qty;
      out.moves.set(m, { idx, closing: closing() });
    }
  }
  // Later stock covers the earlier sales that had none, oldest first: real purchases first, then In Transit orders by expected day.
  const room = transit.filter((t) => t.qty > 0).map((t) => ({ ...t })).sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : a.order - b.order));
  const viaTransit = new Map<Move, Source[]>(), still = new Map<Move, number>();
  for (const w of queue) {
    let left = w.left;
    for (const t of room) { if (left <= 0) break; const x = Math.min(t.qty, left); if (x <= 0) continue; t.qty -= x; left -= x; (viaTransit.get(w.m) ?? viaTransit.set(w.m, []).get(w.m)!).push({ day: t.day, order: t.order, qty: x, unit: t.unit, expected: true, ...(t.guess ? { guess: true } : {}) }); }
    if (left > 0) still.set(w.m, left);
  }
  for (const [m, t] of out.moves) {
    if (!t.from) continue;
    const none = t.from.find((x) => x.day === null);
    if (none) {
      const rest = still.get(m) ?? 0;
      t.from = merge([...t.from.filter((x) => x.day !== null), ...(covers.get(m) ?? []), ...(viaTransit.get(m) ?? []), ...(rest > 0 ? [{ day: null, order: null, qty: rest }] : [])]);
    }
    if (m.kind === "sale") t.cost = t.from.reduce((c, x) => (x.day === null ? { ...c, pending: c.pending + x.qty } : x.expected ? { ...c, provisional: c.provisional + x.qty * (x.unit ?? 0) } : { ...c, real: c.real + x.qty * (x.unit ?? 0) }), { real: 0, provisional: 0, pending: 0 });
  }
  return out;
}
