import { cn } from "@/lib/utils";

export type StatusTone = "good" | "warn" | "critical" | "brand" | "neutral" | "warm";
const DOT: Record<StatusTone, string> = { good: "bg-good", warn: "bg-warn", critical: "bg-critical", brand: "bg-accent", neutral: "bg-ink-3", warm: "bg-serious" };
const SOFT: Record<StatusTone, string> = { good: "bg-good-soft text-good", warn: "bg-warn-soft text-warn", critical: "bg-critical-soft text-critical", brand: "bg-brand-soft text-brand", neutral: "bg-surface-2 text-ink-2 ring-1 ring-inset ring-line", warm: "bg-serious-soft text-serious" };

/** One status, the same everywhere: a coloured dot and a short word on a soft background. */
export function Status({ tone = "neutral", children, className, title }: { tone?: StatusTone; children: React.ReactNode; className?: string; title?: string }) {
  return (
    <span title={title} className={cn("inline-flex h-[22px] items-center gap-1.5 rounded-md px-2 text-[12px] font-medium whitespace-nowrap", SOFT[tone], className)}>
      <span className={cn("size-1.5 shrink-0 rounded-full", DOT[tone])} />{children}
    </span>
  );
}

/** Just the dot (for tight places like stage headers). */
export function Dot({ tone = "neutral", className }: { tone?: StatusTone; className?: string }) {
  return <span aria-hidden className={cn("inline-block size-2 shrink-0 rounded-full", DOT[tone], className)} />;
}
