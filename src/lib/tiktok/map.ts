// Pure mappers: TikTok API records → rows for our tt_* tables. Only whitelisted fields are read, so customer personal data
// (names, phones, emails, addresses) can never reach the database. No network, no database here.
type R = Record<string, unknown>;
const obj = (v: unknown): R => (v && typeof v === "object" && !Array.isArray(v) ? (v as R) : {});
const arr = (v: unknown): R[] => (Array.isArray(v) ? (v as R[]) : []);

/** A number from a number, a numeric string, or a money object such as { amount: "12.5", currency: "MYR" }. */
export function num(v: unknown): number | null {
  if (v == null || v === "") return null;
  if (typeof v === "object") return num(obj(v).amount);
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}
export const int = (v: unknown): number | null => { const n = num(v); return n == null ? null : Math.round(n); };
export const str = (v: unknown): string | null => (v == null || v === "" ? null : String(v));
export const cur = (v: unknown): string | null => str(obj(v).currency);
/** Unix seconds, unix milliseconds or a date text → ISO text. */
export function ts(v: unknown): string | null {
  if (v == null || v === "") return null;
  const n = typeof v === "number" ? v : /^\d+$/.test(String(v)) ? Number(v) : NaN;
  const d = Number.isFinite(n) ? new Date(n > 1e12 ? n : n * 1000) : new Date(String(v));
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}
export const day = (v: unknown): string | null => { const t = ts(v); return t ? t.slice(0, 10) : str(v)?.slice(0, 10) ?? null; };

/** TikTok writes the order number of a sample that has not shipped as "0" (or leaves it empty): that is no order. */
export const realOrderId = (v: unknown): string | null => { const t = str(v); return t && !/^0+$/.test(t) ? t : null; };

export type Row = Record<string, unknown>;

export function affiliateOrderLines(o: R): Row[] {
  return arr(o.skus).map((s) => ({
    order_id: str(o.id),
    sku_id: str(s.sku_id) ?? str(s.id) ?? "",
    created_at: ts(o.create_time),
    delivery_at: ts(o.delivery_time),
    creator: str(s.creator_username),
    content_id: str(s.content_id),
    content_type: str(s.content_type),
    product_id: str(s.product_id),
    seller_sku: str(s.seller_sku),
    sku_name: str(s.sku_name),
    quantity: int(s.quantity),
    price: num(s.price),
    currency: cur(s.price),
    commission_rate: num(s.commission_rate),
    est_commission: num(s.estimated_paid_commission),
    paid_commission: num(s.actual_paid_commission),
    settlement_status: str(s.settlement_status),
    fully_return: typeof s.fully_return === "boolean" ? s.fully_return : null,
    open_collab_id: str(s.open_collaboration_id),
    target_collab_id: str(s.target_collaboration_id),
    campaign_id: str(s.campaign_id),
  }));
}

export function video(v: R, window: { start: string; end: string }): Row {
  return {
    video_id: str(v.id),
    creator: str(v.username),
    title: str(v.title),
    posted_at: ts(v.video_post_time),
    views: int(v.views),
    gmv: num(v.gmv),
    units_sold: int(v.units_sold),
    click_through_rate: num(v.click_through_rate),
    products: JSON.stringify(arr(v.products).map((p) => ({ id: str(p.id), name: str(p.name) }))),
    window_start: window.start,
    window_end: window.end,
  };
}

/** The same video's figures for one window (kept per window so lifetime totals can be added up). */
export function videoWindow(v: R, window: { start: string; end: string }): Row {
  return { video_id: str(v.id), window_start: window.start, window_end: window.end, views: int(v.views), gmv: num(v.gmv), units_sold: int(v.units_sold), click_through_rate: num(v.click_through_rate) };
}

export function live(v: R): Row {
  const i = obj(v.interaction_performance);
  const s = obj(v.sales_performance);
  return {
    live_id: str(v.id),
    creator: str(v.username),
    title: str(v.title),
    started_at: ts(v.start_time),
    ended_at: ts(v.end_time),
    gmv: num(s.gmv),
    items_sold: int(s.items_sold),
    sku_orders: int(s.sku_orders),
    customers: int(s.customers),
    viewers: int(i.viewers),
    views: int(i.views),
    avg_viewing_seconds: num(i.avg_viewing_duration),
    new_followers: int(i.new_followers),
    likes: int(i.likes),
    comments: int(i.comments),
    shares: int(i.shares),
    product_clicks: int(i.product_clicks),
    click_through_rate: num(i.click_through_rate),
    click_to_order_rate: num(s.click_to_order_rate),
  };
}

export function sampleRequest(v: R): Row {
  const c = obj(v.creator);
  const p = obj(v.product);
  return {
    id: str(v.id),
    status: str(v.status),
    creator_id: str(c.creator_open_id ?? c.user_id),
    creator: str(c.username),
    nickname: str(c.nickname),
    followers: int(c.follower_count),
    creator_gmv: num(c.gmv),
    creator_videos: int(c.content_count),
    creator_video_views: int(c.ec_video_view),
    fulfilment_pct: num(c.fulfillment_percentage),
    product_id: str(p.id),
    sku_id: str(p.sku_id),
    product_title: str(p.title),
    sku_name: str(p.sku_name),
    commission_rate: num(v.commission_rate),
    order_id: realOrderId(v.order_id),
    is_approvable: typeof v.is_approvable === "boolean" ? v.is_approvable : null,
    expires_at: ts(v.approve_expiration_time),
    available_quantity: int(v.available_quantity),
  };
}

export function skus(p: R): Row[] {
  return arr(p.skus).map((s) => ({
    sku_id: str(s.id),
    product_id: str(p.id),
    product_title: str(p.title),
    seller_sku: str(s.seller_sku),
    price: num(obj(s.price).tax_exclusive_price ?? s.price),
    currency: cur(s.price) ?? str(obj(s.price).currency),
    stock: arr(s.inventory).reduce((a, w) => a + (int(w.quantity) ?? 0), 0),
    product_status: str(p.status),
    updated_at: ts(p.update_time),
  }));
}

export function returnRow(v: R): Row {
  return {
    return_id: str(v.return_id) ?? str(v.id),
    order_id: str(v.order_id),
    status: str(v.return_status),
    return_type: str(v.return_type),
    reason: str(v.return_reason_text) ?? str(v.return_reason),
    refund_amount: num(obj(v.refund_amount).refund_total ?? v.refund_amount),
    currency: cur(v.refund_amount),
    skus: JSON.stringify(arr(v.return_line_items).map((l) => ({ sku_id: str(l.sku_id), seller_sku: str(l.seller_sku) }))),
    created_at: ts(v.create_time),
    updated_at: ts(v.update_time),
  };
}

export function cancellation(v: R): Row {
  return {
    cancel_id: str(v.cancel_id) ?? str(v.id),
    order_id: str(v.order_id),
    status: str(v.cancel_status),
    cancel_type: str(v.cancel_type),
    reason: str(v.cancel_reason_text) ?? str(v.cancel_reason),
    skus: JSON.stringify(arr(v.cancel_line_items).map((l) => ({ sku_id: str(l.sku_id), seller_sku: str(l.seller_sku) }))),
    created_at: ts(v.create_time),
    updated_at: ts(v.update_time),
  };
}

export function shopDay(v: R): Row {
  return {
    day: day(v.start_date),
    gmv: num(v.gmv),
    orders: int(v.orders),
    buyers: int(v.buyers),
    units_sold: int(v.units_sold),
    refunds: num(v.refunds),
    returns_cancellations: int(v.cancellations_and_returns),
    page_views: int(v.product_page_views),
    impressions: int(v.product_impressions),
    avg_order_value: num(v.avg_order_value),
  };
}

export function shopDays(d: R): Row[] {
  // The daily figures sit inside "performance" for the real endpoint; also accept them at the top.
  const perf = obj(d.performance);
  const list = Array.isArray(perf.intervals) ? perf.intervals : Array.isArray(d.intervals) ? d.intervals : [];
  return (list as R[]).map(shopDay);
}

const FINAL_ORDER = new Set(["COMPLETED", "CANCELLED"]);
/** A shop order, reduced to shipping facts. Buyer, recipient, address and payment-method details are never read. */
export function order(o: R): Row {
  const status = str(o.status);
  return {
    order_id: str(o.id),
    status,
    is_sample: typeof o.is_sample_order === "boolean" ? o.is_sample_order : null,
    created_at: ts(o.create_time),
    paid_at: ts(o.paid_time),
    updated_at: ts(o.update_time),
    delivered_at: ts(o.delivery_time),
    total_amount: num(obj(o.payment).total_amount),
    currency: str(obj(o.payment).currency),
    tracking_number: str(o.tracking_number),
    shipping_provider: str(o.shipping_provider),
    lines: JSON.stringify(arr(o.line_items).map((l) => ({ sku_id: str(l.sku_id), product_id: str(l.product_id), seller_sku: str(l.seller_sku), status: str(l.display_status), package_status: str(l.package_status), tracking_number: str(l.tracking_number), sale_price: num(l.sale_price), sku_type: str(l.sku_type) }))),
    is_final: status ? FINAL_ORDER.has(status) : false,
  };
}

export function openCollab(v: R): Row {
  const p = obj(v.product);
  const c = obj(v.current_commission);
  const price = obj(p.original_price);
  return {
    id: str(v.id),
    product_id: str(p.id),
    title: str(p.title),
    status: str(v.status),
    commission_rate: num(c.rate),
    commission_start: ts(c.start_time),
    commission_end: ts(c.end_time),
    creators: int(v.content_creator_count),
    showcasing: int(v.showcase_creator_count),
    needs_approval: typeof v.require_seller_approve_creator === "boolean" ? v.require_seller_approve_creator : null,
    stock: int(p.inventory),
    price_min: num(price.minimum_amount),
    price_max: num(price.maximum_amount),
  };
}

// ───────── Finance (scope seller.finance.info) ─────────
// Amounts are kept exactly as TikTok sends them: money TikTok takes away (fees, shipping) is a negative number.

const at = (o: unknown, ...path: string[]): unknown => path.reduce<unknown>((a, k) => obj(a)[k], o);
const sumNums = (o: unknown): number => Object.values(obj(o)).reduce<number>((a, v) => a + (typeof v === "object" ? 0 : (num(v) ?? 0)), 0);
const round2 = (n: number) => Math.round(n * 100) / 100;
/** A time, but 0 (TikTok's way of saying "not yet") is no time. */
const tsPos = (v: unknown): string | null => (num(v) === 0 ? null : ts(v));

/** One daily statement: what TikTok settled for the day and whether it has paid it out. */
export function finStatement(s: R): Row {
  return {
    id: str(s.id), statement_time: ts(s.statement_time), settlement_amount: num(s.settlement_amount), currency: str(s.currency),
    revenue_amount: num(s.revenue_amount), fee_amount: num(s.fee_amount), adjustment_amount: num(s.adjustment_amount),
    shipping_cost_amount: num(s.shipping_cost_amount), net_sales_amount: num(s.net_sales_amount),
    payment_status: str(s.payment_status), payment_id: str(s.payment_id), payment_time: tsPos(s.payment_time), raw: JSON.stringify(s),
  };
}

/**
 * One order (or adjustment) inside a statement, with the fee breakdown. The fee columns are the ones that matter for profit; "other_fees" is whatever
 * is left of TikTok's own fee and tax total, so the lines always add up to what TikTok says.
 */
export function finTransaction(t: R, statementId: string): Row {
  const fee = at(t, "fee_tax_breakdown", "fee"), tax = at(t, "fee_tax_breakdown", "tax");
  const named = {
    platform_commission: num(at(fee, "platform_commission_amount")), affiliate_commission: num(at(fee, "affiliate_commission_amount")), transaction_fee: num(at(fee, "transaction_fee_amount")),
    sfp_service_fee: num(at(fee, "sfp_service_fee_amount")), gmv_max_ad_fee: num(at(fee, "gmv_max_ad_fee_amount")), gmv_max_coupon_fee: num(at(fee, "gmv_max_coupon_fee")),
  };
  const taxAmount = sumNums(tax);
  const feeTax = num(t.fee_tax_amount);
  const namedSum = Object.values(named).reduce<number>((a, v) => a + (v ?? 0), 0);
  return {
    statement_id: statementId, id: str(t.id) ?? str(t.adjustment_id) ?? str(t.order_id), type: str(t.type), order_id: str(t.order_id) ?? str(t.adjustment_order_id), order_create_time: ts(t.order_create_time),
    adjustment_id: str(t.adjustment_id), adjustment_order_id: str(t.adjustment_order_id),
    settlement_amount: num(t.settlement_amount), revenue_amount: num(t.revenue_amount), shipping_cost_amount: num(t.shipping_cost_amount), fee_tax_amount: feeTax, adjustment_amount: num(t.adjustment_amount),
    subtotal_before_discount: num(at(t, "revenue_breakdown", "subtotal_before_discount_amount")), refund_subtotal: num(at(t, "revenue_breakdown", "refund_subtotal_before_discount_amount")),
    seller_discount: num(at(t, "revenue_breakdown", "seller_discount_amount")), seller_discount_refund: num(at(t, "revenue_breakdown", "seller_discount_refund_amount")),
    ...named, tax_amount: tax && Object.keys(obj(tax)).length ? round2(taxAmount) : null,
    other_fees: feeTax == null ? null : round2(feeTax - namedSum - taxAmount),
    actual_shipping_fee: num(at(t, "shipping_cost_breakdown", "actual_shipping_fee_amount")), customer_paid_shipping: num(at(t, "shipping_cost_breakdown", "customer_paid_shipping_fee_amount")),
    shipping_discount: num(at(t, "shipping_cost_breakdown", "shipping_fee_discount_amount")), raw: JSON.stringify(t),
  };
}

/** One order or adjustment that TikTok has not paid yet, with its estimate. */
export function finUnsettled(t: R): Row {
  return {
    id: str(t.id) ?? str(t.order_id) ?? str(t.adjustment_id), type: str(t.type), order_id: str(t.order_id) ?? str(t.adjustment_order_id), order_create_time: ts(t.order_create_time), order_delivery_time: tsPos(t.order_delivery_time),
    status: str(t.status), unsettled_reason: str(t.unsettled_reason), currency: str(t.currency),
    est_settlement_amount: num(t.est_settlement_amount) ?? num(t.estimated_settlement), est_revenue_amount: num(t.est_revenue_amount), est_shipping_cost_amount: num(t.est_shipping_cost_amount),
    est_fee_tax_amount: num(t.est_fee_tax_amount), est_adjustment_amount: num(t.est_adjustment_amount), raw: JSON.stringify(t),
  };
}
