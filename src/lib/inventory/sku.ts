// SKU rules for Stock Movement. Pure.
//  1. Alternate SKU: a SKU that starts with FBS- or SH- is the same SKU without that start (FBS-QUILT-C-WH = QUILT-C-WH).
//  2. Bundle SKU: a set made of other SKUs; selling one takes every part out of stock (WP-PP-WH-2PCS = 2 x WP-PP-WH).
//  3. Alternate SKU list (uploaded): another way of writing a SKU or a bundle SKU (NWP-Q-WH-ST = NMP-Q-WH-ST).
//  Order: FBS-/SH- off first, then the alternate list, then the bundle is looked up (FBS-WP-PP-WH-2PCS = WP-PP-WH-2PCS = 2 x WP-PP-WH).
export const ALTERNATE_PREFIXES = ["FBS-", "SH-"] as const;
export const norm = (s: unknown) => String(s ?? "").trim().toUpperCase().replace(/\s+/g, "");

export function baseSku(s: unknown): string {
  let x = norm(s);
  for (let again = true; again; ) { again = false; for (const p of ALTERNATE_PREFIXES) if (x.startsWith(p) && x.length > p.length) { x = x.slice(p.length); again = true; } }
  return x;
}

export type Alternates = Map<string, string>;

/** The real SKU: FBS-/SH- off, then the alternate list (up to 3 steps, in case an alternate points to another alternate). */
export function resolveSku(raw: unknown, alts?: Alternates): string {
  let x = baseSku(raw);
  for (let i = 0; i < 3 && alts; i++) { const p = alts.get(x); if (!p || p === x) break; x = baseSku(p); }
  return x;
}

export type Bundles = Map<string, { part: string; qty: number }[]>;

/** One SKU on an order, n pieces → the real SKUs and pieces to take out of stock. A bundle inside a bundle is opened too (3 levels at most). */
export function expandSku(raw: unknown, n: number, bundles: Bundles, alts?: Alternates, depth = 0): { sku: string; qty: number; bundle: boolean }[] {
  const sku = resolveSku(raw, alts);
  if (!sku) return [];
  const parts = depth < 3 ? bundles.get(sku) : undefined;
  if (!parts) return [{ sku, qty: n, bundle: false }];
  const out = new Map<string, number>();
  for (const p of parts) for (const e of expandSku(p.part, p.qty * n, bundles, alts, depth + 1)) out.set(e.sku, (out.get(e.sku) ?? 0) + e.qty);
  return [...out].map(([s, q]) => ({ sku: s, qty: q, bundle: true }));
}
