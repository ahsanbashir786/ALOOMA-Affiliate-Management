import { fmtFullDay } from "@/lib/time";
import type { DirLine, SampleRec } from "@/lib/creators/workflow/directory";

/** One SKU with every day it was given ("shipped" when not delivered yet). The same SKU sent twice shows x2 with both dates. */
function group(list: SampleRec[]): { sku: string; times: { on: string; delivered: boolean }[] }[] {
  const out: { sku: string; times: { on: string; delivered: boolean }[] }[] = [];
  for (const s of list) {
    const k = s.sku ?? "SKU not known";
    (out.find((x) => x.sku === k) ?? (out.push({ sku: k, times: [] }), out[out.length - 1])).times.push({ on: s.on, delivered: s.delivered });
  }
  return out;
}
const when = (t: { on: string; delivered: boolean }) => `${t.delivered ? "given" : "shipped"} ${fmtFullDay(t.on)}`;

/**
 * The samples of THIS product, with the day each was given. Samples given inside the chosen dates come first; samples outside them
 * (earlier history, or later) are kept visible but apart, and a sample of any other product is never shown here.
 * A product she only sells, with no sample, shows a dash. `ranged` says whether dates were chosen (otherwise everything is "in" the dates).
 */
export function SkuSampled({ l, ranged = false }: { l: DirLine; ranged?: boolean }) {
  const inn = l.samplesIn ?? [], out = l.samplesOut ?? [];
  if (!inn.length && !out.length) return ranged ? <p className="text-[12px] font-medium text-ink-3" data-testid="samples-none-in">None in these dates</p> : <span className="text-ink-3">–</span>;
  const block = (list: SampleRec[], testId: string, label?: string) =>
    list.length > 0 && (
      <div className="space-y-1" data-testid={testId}>
        {label && <p className="text-[10.5px] font-semibold tracking-wide text-ink-3 uppercase">{label}</p>}
        {group(list).map((s) => (
          <div key={s.sku}>
            <p className="text-[13px] leading-snug font-medium break-words text-ink" title={s.sku}>{s.sku}{s.times.length > 1 && <span className="ml-1 font-normal text-ink-3">×{s.times.length}</span>}</p>
            <p className="text-[11.5px] leading-snug text-ink-3">{s.times.map(when).join(" · ")}</p>
          </div>
        ))}
      </div>
    );
  return (
    <div className="space-y-2" data-testid="sku-sampled">
      {ranged && inn.length === 0 && <p className="text-[12px] font-medium text-ink-3" data-testid="samples-none-in">None in these dates</p>}
      {block(inn, "samples-in", ranged ? "In these dates" : undefined)}
      {out.length > 0 && <div className={inn.length || ranged ? "border-t border-dashed border-line pt-1.5" : undefined}>{block(out, "samples-out", "Earlier or later")}</div>}
    </div>
  );
}
