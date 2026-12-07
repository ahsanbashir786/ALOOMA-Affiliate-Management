// Reads what the platforms say about a parcel and decides what it means for stock. Pure (no database, no network).
//  returned    = the parcel is back with us (stock can be sold again, from back_at)
//  lost        = the courier lost it (nothing comes back)
//  not_picked  = the courier never took it; it never left (back to normal stock when the order was cancelled)
//  in_progress = on its way, or not clear yet (nothing comes back until the platform says "returned")
//  none        = nothing comes back (a cancelled or rejected return)
export type Outcome = "returned" | "lost" | "not_picked" | "in_progress" | "none";
export type Verdict = { outcome: Outcome; backAt: string | null; last: string };

/** Any way a courier says a parcel is gone: lost, missing, cannot be found. */
const LOST_WORDS = /\blost\b|\bmissing\b|misplaced|unable to (locate|find)|cannot be (found|located)|could not be (found|located)/i;
const iso = (ms: number | null | undefined) => (ms && Number.isFinite(ms) ? new Date(ms).toISOString() : null);

/** TikTok: the courier's steps of a cancelled order. Words seen on real orders: "Your package has been returned to the seller in …", "Your package was lost …". */
export function classifyTikTok(steps: { description?: string | null; ms?: number | null }[]): Verdict {
  const ev = steps.map((s) => ({ d: String(s.description ?? ""), ms: s.ms ?? null })).sort((a, b) => (b.ms ?? 0) - (a.ms ?? 0));
  const last = (ev[0]?.d ?? "").slice(0, 160);
  const back = ev.find((e) => /returned to (the )?seller/i.test(e.d));
  if (back) return { outcome: "returned", backAt: iso(back.ms), last };
  if (ev.some((e) => LOST_WORDS.test(e.d))) return { outcome: "lost", backAt: null, last };
  // Never left the seller: only these steps ever appeared. Any other step might mean the parcel is out, so it is left "in progress" (nothing comes back yet).
  const before = /preparing your package|on the way to pick up|delivery was cancel+ed|label (was )?created|order (has been )?created/i;
  if (ev.length > 0 && ev.every((e) => before.test(e.d))) return { outcome: "not_picked", backAt: null, last };
  return { outcome: "in_progress", backAt: null, last };
}

/** Shopee: the courier's steps of a cancelled order (get_tracking_info). Words seen: RETURNED, RETURN_INITIATED, LOGISTICS_DELIVERY_FAILED, PICKED_UP, ORDER_CREATED. */
export function classifyShopee(top: string | null | undefined, steps: { description?: string | null; status?: string | null; sec?: number | null }[]): Verdict {
  const ev = steps.map((s) => ({ d: String(s.description ?? ""), st: String(s.status ?? "").toUpperCase(), ms: s.sec ? s.sec * 1000 : null })).sort((a, b) => (b.ms ?? 0) - (a.ms ?? 0));
  const topS = String(top ?? "").toUpperCase();
  const last = (ev[0]?.d ?? topS).slice(0, 160);
  const back = ev.find((e) => e.st === "RETURNED" || /returned to (the )?(sender|seller)/i.test(e.d));
  if (back || topS === "RETURNED") return { outcome: "returned", backAt: iso(back?.ms ?? ev[0]?.ms), last };
  if (topS.includes("LOST") || ev.some((e) => e.st.includes("LOST") || LOST_WORDS.test(e.d))) return { outcome: "lost", backAt: null, last };
  const before = new Set(["ORDER_CREATED", "LOGISTICS_PENDING_ARRANGE", "LOGISTICS_REQUEST_CREATED", "LOGISTICS_READY", "LOGISTICS_INVALID", "LOGISTICS_REQUEST_CANCELED", ""]);
  if (before.has(topS) && ev.every((e) => before.has(e.st))) return { outcome: "not_picked", backAt: null, last };
  return { outcome: "in_progress", backAt: null, last };
}

/** Shopee customer return: back with us when the return parcel is delivered (to us or the warehouse) and the return was not cancelled or rejected. */
export function classifyShopeeReturn(r: { status?: string | null; logistics_status?: string | null; reverse_logistics_status?: string | null; update_time?: number | null }): Verdict {
  const st = String(r.status ?? "").toUpperCase(), lg = String(r.reverse_logistics_status || r.logistics_status || "").toUpperCase();
  if (/CANCEL|REJECT/.test(st)) return { outcome: "none", backAt: null, last: st };
  if (/LOST/.test(lg) || /LOST/.test(st)) return { outcome: "lost", backAt: iso(r.update_time ? r.update_time * 1000 : null), last: lg || st };
  if (lg === "LOGISTICS_DELIVERY_DONE") return { outcome: "returned", backAt: iso(r.update_time ? r.update_time * 1000 : null), last: lg };
  return { outcome: "in_progress", backAt: null, last: lg || st };
}

/** Cancelled before shipping = the courier never collected it. Decided from the order itself, no courier steps needed. */
export function ttBeforeShip(o: { collection_time?: number | string | null }): boolean {
  return !Number(o.collection_time ?? 0);
}
const SHOPEE_BEFORE = new Set(["LOGISTICS_NOT_START", "LOGISTICS_PENDING_ARRANGE", "LOGISTICS_READY", "LOGISTICS_REQUEST_CREATED", ""]);
export function spBeforeShip(o: { package_list?: { logistics_status?: string }[] | null }): boolean {
  const pk = Array.isArray(o.package_list) ? o.package_list : [];
  return pk.every((p) => SHOPEE_BEFORE.has(String(p.logistics_status ?? "").toUpperCase()));
}

/** An order split into several parcels: one answer for the order. Still moving if any parcel is; lost if any is lost; back when every parcel is back or never left. */
export function mergeVerdicts(vs: Verdict[]): Verdict {
  if (!vs.length) return { outcome: "in_progress", backAt: null, last: "no parcel listed yet" };
  const last = vs.map((v) => v.last).filter(Boolean).join(" / ").slice(0, 160);
  const latest = (o: Outcome) => vs.filter((v) => v.outcome === o).map((v) => v.backAt).filter(Boolean).sort().pop() ?? null;
  if (vs.some((v) => v.outcome === "in_progress")) return { outcome: "in_progress", backAt: null, last };
  if (vs.some((v) => v.outcome === "lost")) return { outcome: "lost", backAt: latest("lost"), last };
  if (vs.some((v) => v.outcome === "returned")) return { outcome: "returned", backAt: latest("returned"), last };
  if (vs.every((v) => v.outcome === "not_picked")) return { outcome: "not_picked", backAt: null, last };
  return { outcome: vs.some((v) => v.outcome === "not_picked") ? "not_picked" : "none", backAt: null, last };
}
