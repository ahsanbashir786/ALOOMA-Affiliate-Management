import type { Point } from "@/lib/portal/product";
import { fmtDayLabel } from "@/lib/time";
import { fmtRM } from "@/lib/utils";

/** Sales over the chosen dates (line), with the content posted in the same days as a strip of bars underneath (its own scale, never a second axis). */
export function SalesChart({ points, step }: { points: Point[]; step: number }) {
  const W = 1000, H = 170, CH = 46, padL = 56, padR = 12, gap = 18;
  if (!points.length) return null;
  const maxS = Math.max(1, ...points.map((p) => p.sales)), maxC = Math.max(1, ...points.map((p) => p.content));
  const nice = (m: number) => { const e = 10 ** Math.floor(Math.log10(m)); return Math.ceil(m / e / (m / e > 5 ? 2 : 1)) * e * (m / e > 5 ? 2 : 1); };
  const top = nice(maxS);
  const x = (i: number) => padL + (points.length === 1 ? (W - padL - padR) / 2 : (i * (W - padL - padR)) / (points.length - 1));
  const y = (v: number) => 8 + (H - 16) * (1 - v / top);
  const line = points.map((p, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(p.sales).toFixed(1)}`).join(" ");
  const area = `${line} L${x(points.length - 1).toFixed(1)},${y(0)} L${x(0).toFixed(1)},${y(0)} Z`;
  const bw = Math.max(2, Math.min(14, ((W - padL - padR) / points.length) * 0.6));
  const lbl = (p: Point) => (step === 1 ? fmtDayLabel(p.from) : `${step === 7 ? "Week of" : "Month from"} ${fmtDayLabel(p.from)}`);
  const ticks = [0, 0.5, 1].map((t) => top * t);
  const every = Math.max(1, Math.ceil(points.length / 8));
  return (
    <div className="w-full overflow-x-auto" data-testid="pp-chart">
      <svg viewBox={`0 0 ${W} ${H + gap + CH + 22}`} className="h-auto w-full min-w-[560px]" role="img" aria-label="Sales and content posted over the chosen dates">
        {ticks.map((t) => <g key={t}><line x1={padL} x2={W - padR} y1={y(t)} y2={y(t)} className="stroke-line" strokeWidth={1} /><text x={padL - 8} y={y(t) + 4} textAnchor="end" className="fill-ink-3 text-[11px]">{t >= 1000 ? `${Math.round(t / 1000)}k` : Math.round(t)}</text></g>)}
        <path d={area} className="fill-brand/10" />
        <path d={line} fill="none" className="stroke-brand" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
        {points.map((p, i) => <circle key={p.from} cx={x(i)} cy={y(p.sales)} r={points.length > 40 ? 0 : 3} className="fill-brand" />)}
        <text x={padL} y={H + gap - 4} className="fill-ink-3 text-[11px]">Content posted</text>
        {points.map((p, i) => { const h = p.content ? Math.max(2, (p.content / maxC) * CH) : 0; return h ? <rect key={p.from} x={x(i) - bw / 2} y={H + gap + CH - h} width={bw} height={h} rx={2} className="fill-ink-3/50" /> : null; })}
        <line x1={padL} x2={W - padR} y1={H + gap + CH} y2={H + gap + CH} className="stroke-line" />
        {points.map((p, i) => (i % every === 0 || i === points.length - 1) && <text key={p.from} x={x(i)} y={H + gap + CH + 16} textAnchor="middle" className="fill-ink-3 text-[11px]">{fmtDayLabel(p.from)}</text>)}
        {points.map((p, i) => <rect key={`h${p.from}`} x={x(i) - (W - padL - padR) / Math.max(1, points.length) / 2} y={0} width={(W - padL - padR) / Math.max(1, points.length)} height={H + gap + CH} fill="transparent"><title>{`${lbl(p)}: ${fmtRM(p.sales)} sales · ${p.content} content posted`}</title></rect>)}
      </svg>
    </div>
  );
}
