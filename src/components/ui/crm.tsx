import { cn } from "@/lib/utils";

/**
 * The shared CRM pieces every Affiliate Management screen uses, so a filter, a row action or a toolbar looks and behaves
 * the same everywhere.
 */

/** A filter chip (All 13 · Growing 2 …). The chosen one is raised and blue. */
export const chipClass = (active: boolean, className?: string) =>
  cn("inline-flex h-8 items-center gap-1.5 rounded-lg border px-2.5 text-[13px] font-medium whitespace-nowrap transition-colors outline-none focus-visible:ring-2 focus-visible:ring-accent/50",
    active ? "border-brand/25 bg-brand-soft text-brand shadow-elev-1" : "border-line bg-surface text-ink-2 hover:border-line-strong hover:text-ink", className);

/** The count inside a chip. */
export function ChipCount({ n }: { n: number | string }) {
  return <span className="tnum text-[12px] font-normal opacity-70">{typeof n === "number" ? n.toLocaleString("en-MY") : n}</span>;
}

/** The small action at the end of a row (Actions, Boost In GMV Max, Open The Action). */
export const rowActionClass = (className?: string) =>
  cn("inline-flex h-8 items-center gap-1 rounded-lg border border-line bg-surface px-2.5 text-[12.5px] font-medium whitespace-nowrap text-ink-2 shadow-elev-1 transition-colors hover:border-brand/30 hover:text-brand outline-none focus-visible:ring-2 focus-visible:ring-accent/50", className);

/** One bar holding a screen's search, filters, sort and view controls. */
export function Toolbar({ children, className, testId }: { children: React.ReactNode; className?: string; testId?: string }) {
  return <div className={cn("flex flex-wrap items-center gap-2 rounded-xl border border-line bg-surface p-2 shadow-elev-1", className)} data-testid={testId}>{children}</div>;
}

/** A thin vertical divider between groups in a toolbar. */
export function ToolbarDivider() {
  return <span aria-hidden className="mx-0.5 hidden h-5 w-px bg-line sm:block" />;
}

/** The header row of a list laid out as a grid (columns given by `grid`). */
export function ListHead({ grid, children, className }: { grid: string; children: React.ReactNode; className?: string }) {
  return <div aria-hidden className={cn("hidden gap-x-4 border-b border-line bg-surface-2/60 px-5 py-2 text-[11.5px] font-medium tracking-wide text-ink-3 lg:grid", grid, className)}>{children}</div>;
}

const MARK = ["#254a91", "#0e7490", "#7c3aed", "#b45309", "#047857", "#be123c", "#4338ca"];

/** A product's mark: its initials on a soft tile (TikTok sends no product pictures to this system). */
export function ProductMark({ name, size = 36 }: { name: string; size?: number }) {
  const words = name.replace(/[·()]/g, " ").split(/\s+/).filter(Boolean);
  const letters = ((words[0]?.[0] ?? "?") + (words[1]?.[0] ?? "")).toUpperCase();
  let h = 0; for (const ch of name) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  const c = MARK[h % MARK.length];
  return (
    <span aria-hidden className="grid shrink-0 place-items-center rounded-lg font-semibold select-none" style={{ width: size, height: size, fontSize: Math.round(size * 0.34), color: c, background: `linear-gradient(135deg, color-mix(in oklab, ${c} 18%, var(--surface)), color-mix(in oklab, ${c} 6%, var(--surface)))`, boxShadow: `inset 0 0 0 1px color-mix(in oklab, ${c} 16%, transparent)` }}>
      {letters}
    </span>
  );
}
