// Pure helpers for the failed delivery / returns check: which status words an answer contains. No names, addresses or tracking numbers are ever kept.
const SHOWN = /status|reason|type|solution|logistics|state|stage|result|compensation|role|shipment/i;
const HIDDEN = /name|address|phone|email|buyer|user|recipient|tracking_number|_id$|^id$|sn$|url|image|cipher|token/i;

/** Collects the status-like words found anywhere in the answer (short text only), by field name. */
export function wordsOf(x: unknown, out = new Map<string, Map<string, number>>(), depth = 0): Map<string, Map<string, number>> {
  if (depth > 5 || x == null) return out;
  if (Array.isArray(x)) { for (const v of x.slice(0, 50)) wordsOf(v, out, depth + 1); return out; }
  if (typeof x !== "object") return out;
  for (const [k, v] of Object.entries(x as Record<string, unknown>)) {
    if (v && typeof v === "object") wordsOf(v, out, depth + 1);
    else if ((typeof v === "string" || typeof v === "boolean") && SHOWN.test(k) && !HIDDEN.test(k) && String(v).length > 0 && String(v).length <= 90) {
      const m = out.get(k) ?? out.set(k, new Map()).get(k)!; m.set(String(v), (m.get(String(v)) ?? 0) + 1);
    }
  }
  return out;
}
export const wordList = (m: Map<string, Map<string, number>>) => [...m].slice(0, 14).map(([key, v]) => ({ key, values: [...v].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([w, n]) => (n > 1 ? `${w} (${n})` : w)) }));
export const keysOf = (x: unknown): string[] => {
  const o = Array.isArray(x) ? x[0] : x;
  return o && typeof o === "object" ? Object.keys(o as object).filter((k) => !HIDDEN.test(k) || /status|reason|type/i.test(k)).slice(0, 45) : [];
};
export const lastEvent = (x: unknown): string | null => {
  const found: string[] = [];
  const walk = (v: unknown, d: number) => { if (d > 5 || v == null || found.length >= 3) return; if (Array.isArray(v)) { for (const e of v) walk(e, d + 1); return; } if (typeof v === "object") { const o = v as Record<string, unknown>; if (typeof o.description === "string") { found.push(o.description.slice(0, 160)); return; } for (const e of Object.values(o)) walk(e, d + 1); } };
  walk(x, 0); return found.length ? found.join("  →  ") : null;
};
  walk(x, 0); return found;
};
