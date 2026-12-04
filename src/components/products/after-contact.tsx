import { ExternalLink, MessageCircle } from "lucide-react";
import type { AfterContact, AfterVideo } from "@/lib/products/after-contact";
import { fmtDateTimeKL, fmtDayLabel } from "@/lib/time";
import { fmtRM } from "@/lib/utils";

const CHANNEL: Record<string, string> = { whatsapp: "WhatsApp", tiktok: "TikTok" };
const n = (x: number, w: string) => `${x.toLocaleString("en-MY")} ${w}${x === 1 ? "" : "s"}`;

function Video({ v, compact }: { v: AfterVideo; compact: boolean }) {
  return (
    <li className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5" data-testid="ac-video" data-video={v.id} data-orders={v.orders} data-uncertain={v.uncertain ? "1" : "0"}>
      <a href={v.url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-0.5 font-mono text-[11.5px] font-medium text-brand hover:underline" aria-label={`Open video ${v.id} on TikTok`}>{v.id}<ExternalLink className="size-3" /></a>
      <span className="tnum text-ink-3" title={`Posted ${fmtDayLabel(v.postedDay)}`}>{compact ? fmtDayLabel(v.postedDay) : `posted ${fmtDayLabel(v.postedDay)}`}</span>
      {v.uncertain && <span className="rounded-full bg-warn-soft px-1.5 text-[11px] font-medium text-warn" data-testid="ac-uncertain" title="Posted the same day as the contact, but not after the time it was logged. The message may have been sent before it was logged, so this is not counted as after the contact.">{compact ? "Uncertain" : "Uncertain: same day"}</span>}
      <span className="tnum text-ink-2"><b className="font-semibold text-ink">{compact ? `${v.orders} ord` : n(v.orders, "order")}</b> · {fmtRM(v.sales)}</span>
    </li>
  );
}

/** The latest contact for one creator and product, and what synced data shows after it. `compact` is the one-line form used in lists. */
export function AfterContactView({ a, compact = false }: { a: AfterContact | undefined; compact?: boolean }) {
  if (!a) return null;
  const shown = [...a.videos, ...a.uncertain];
  const lead = (
    <p className="flex flex-wrap items-center gap-x-1.5 text-[12px] text-ink-2" data-testid="ac-contact" data-contact={a.contactId}>
      <MessageCircle className="size-3.5 text-brand" /><span className="font-medium">{compact ? `Contacted ${fmtDayLabel(a.day)}` : `Last contact ${fmtDateTimeKL(a.at)}`}</span>
      <span className="text-ink-3" title={`Last contact ${fmtDateTimeKL(a.at)}`}>· {CHANNEL[a.channel] ?? a.channel}{a.by && !compact ? ` · ${a.by}` : ""}</span>
    </p>
  );
  const through = a.awaitingSync
    ? <p className="text-[12px] font-medium text-warn" data-testid="ac-awaiting" title="Our synced videos and orders do not reach the day of this contact yet. Nothing can be said about what followed until the next sync.">Awaiting sync{a.checkedThrough ? ` · our data only reaches ${fmtDayLabel(a.checkedThrough)}` : ""}</p>
    : <p className="text-[11.5px] text-ink-3" data-testid="ac-through" data-through={a.checkedThrough ?? ""} title="The last day both our synced videos and orders reach. Later activity is not in yet.">Checked through {fmtDayLabel(a.checkedThrough!)}</p>;
  const totals = a.awaitingSync ? null : (
    <p className="text-[12px] text-ink-2" data-testid="ac-totals" data-videos={a.videos.length} data-orders={a.orders} data-sales={a.sales.toFixed(2)}>
      <b className="font-semibold text-ink">After contact:</b> {a.videos.length ? <>{n(a.videos.length, "new video")} · <b className="font-semibold text-ink" data-testid="ac-orders">{n(a.orders, "order")}</b> · <b className="font-semibold text-ink" data-testid="ac-sales">{fmtRM(a.sales)}</b> for this product</> : "no new video for this product yet"}
      {a.uncertain.length > 0 && <span className="text-warn"> · +{n(a.uncertain.length, "same-day video")} uncertain</span>}
    </p>
  );
  return (
    <div className={compact ? "mt-1 space-y-0.5" : "mb-2 space-y-1 rounded-lg border border-line bg-surface px-3 py-2"} data-testid="ac" data-creator={a.creator} data-product={a.pk}>
      {lead}{through}{totals}
      {shown.length > 0 && <ul className={compact ? "space-y-0.5 text-[12px]" : "space-y-1 text-[12.5px]"}>{(compact ? shown.slice(0, 3) : shown).map((v) => <Video key={v.id} v={v} compact={compact} />)}{compact && shown.length > 3 && <li className="text-ink-3">+{shown.length - 3} more</li>}</ul>}
      {!compact && <p className="text-[11.5px] text-ink-3">Since the contact, not limited to the chosen dates. Only videos tagged with this product count; older videos that still sell are not included.</p>}
    </div>
  );
}
