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
export type Move = { sku: string; day: string; qty: number; kind: Kind; ref: string };
export type SkuState = { stock: number; fd: number; cr: number; stockValue: number; fdValue: number; crValue: number; short: number; lost: number; lostValue: number };
export type SkuResult = SkuState & { sold: number; lastUnit: number | null };

type Layer = { day: string; qty: number; unit: number; kind: "stock" | "fd" | "cr"; seq: number };
const RANK: Record<Kind | "in", number> = { in: 0, restock: 1, fd: 1, cr: 1, lost: 1, sale: 2 };

/**
 * Stock of one SKU at the end of `asOf`. `window` is the days whose sales make Sales/Day: units sold on those days that did not later come back.
 */
export function stockOf(sku: string, inbound: Inbound[], moves: Move[], asOf: string, window?: { from: string; to: string }): SkuResult {
  type Ev = { day: string; rank: number; ord: number; in?: Inbound; mv?: Move };
  const evs: Ev[] = [];
  inbound.forEach((i, n) => { if (i.sku === sku && i.day <= asOf) evs.push({ day: i.day, rank: RANK.in, ord: i.order * 100000 + n, in: i }); });
  moves.forEach((m, n) => { if (m.sku === sku && m.day <= asOf) evs.push({ day: m.day, rank: RANK[m.kind], ord: n, mv: m }); });
  evs.sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : a.rank - b.rank || a.ord - b.ord));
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
export type Source = { day: string | null; order: number | null; qty: number };
export type Trace = { inbound: Map<Inbound, { closing: number }>; moves: Map<Move, { closing: number; from?: Source[] }> };

/** The same day-by-day run as stockOf, but it remembers for every purchase and movement the closing stock (sellable, after it) and, for sales, the purchases the pieces came from. */
export function traceSku(sku: string, inbound: Inbound[], moves: Move[], asOf: string): Trace {
  type Ev = { day: string; rank: number; ord: number; in?: Inbound; mv?: Move };
  const evs: Ev[] = [];
  inbound.forEach((i, n) => { if (i.sku === sku && i.day <= asOf) evs.push({ day: i.day, rank: RANK.in, ord: i.order * 100000 + n, in: i }); });
  moves.forEach((m, n) => { if (m.sku === sku && m.day <= asOf) evs.push({ day: m.day, rank: RANK[m.kind], ord: n, mv: m }); });
  evs.sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : a.rank - b.rank || a.ord - b.ord));
  type L = { day: string; qty: number; seq: number; src: Source[] };
  const layers: L[] = [];
  const took = new Map<string, Source[]>();
  const out: Trace = { inbound: new Map(), moves: new Map() };
  let seq = 0, short = 0, total = 0;
  const closing = () => total - short;
  const takeFrom = (src: Source[], n: number) => { const got: Source[] = []; while (n > 0 && src.length) { const s = src[0], t = Math.min(s.qty, n); got.push({ ...s, qty: t }); n -= t; if (t === s.qty) src.shift(); else s.qty -= t; } return got; };
  const copyFirst = (src: Source[], n: number) => { const got: Source[] = []; for (const s of src) { if (n <= 0) break; const t = Math.min(s.qty, n); got.push({ ...s, qty: t }); n -= t; } return got; };
  const merge = (a: Source[]) => { const m = new Map<string, Source>(); for (const s of a) { const k = `${s.day}|${s.order}`; const p = m.get(k); if (p) p.qty += s.qty; else m.set(k, { ...s }); } return [...m.values()]; };
  for (const e of evs) {
    if (e.in) {
      const i = e.in; let q = i.qty;
      total += q;
      if (short > 0) { const pay = Math.min(short, q); short -= pay; q -= pay; }
      if (q > 0) layers.push({ day: i.day, qty: q, seq: seq++, src: [{ day: i.day, order: i.order, qty: q }] });
      out.inbound.set(i, { closing: closing() });
      continue;
    }
    const m = e.mv!;
    if (m.kind === "sale") {
      let need = m.qty; const got: Source[] = [];
      layers.sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : a.seq - b.seq));
      for (const l of layers) { if (!need) break; const t = Math.min(l.qty, need); l.qty -= t; need -= t; got.push(...takeFrom(l.src, t)); }
      for (let k = layers.length - 1; k >= 0; k--) if (layers[k].qty === 0) layers.splice(k, 1);
      if (need > 0) { short += need; got.push({ day: null, order: null, qty: need }); }
      total -= m.qty;
      took.set(m.ref, merge([...(took.get(m.ref) ?? []), ...got]));
      out.moves.set(m, { closing: closing(), from: merge(got) });
    } else if (m.kind === "lost") {
      out.moves.set(m, { closing: closing() });
    } else {
      const src = copyFirst(took.get(m.ref) ?? [], m.qty);
      layers.push({ day: m.day, qty: m.qty, seq: seq++, src });
      total += m.qty;
      out.moves.set(m, { closing: closing() });
    }
  }
  return out;
}
