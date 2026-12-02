import { cn } from "@/lib/utils";

const bar = "animate-pulse rounded-md bg-ink/[0.06]";

/** Shown at once while a screen loads its numbers, so clicking the menu always feels instant. */
export function PageSkeleton({ cards = 4, rows = 8, className }: { cards?: number; rows?: number; className?: string }) {
  return (
    <div className={cn("space-y-5", className)} role="status" aria-label="Loading">
      <div>
        <div className={cn(bar, "h-7 w-48")} />
        <div className={cn(bar, "mt-2 h-3.5 w-[min(22rem,70%)]")} />
      </div>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {Array.from({ length: cards }, (_, i) => (
          <div key={i} className="rounded-xl border border-line bg-surface px-4 py-3.5">
            <div className={cn(bar, "h-3 w-20")} /><div className={cn(bar, "mt-3 h-6 w-28")} /><div className={cn(bar, "mt-3 h-3 w-24")} />
          </div>
        ))}
      </div>
      <div className="overflow-hidden rounded-xl border border-line bg-surface">
        {Array.from({ length: rows }, (_, i) => (
          <div key={i} className="flex items-center gap-4 border-b border-line px-5 py-3 last:border-b-0">
            <div className={cn(bar, "size-6 rounded-full")} />
            <div className={cn(bar, "h-3.5 flex-1")} />
            <div className={cn(bar, "hidden h-3.5 w-20 sm:block")} />
          </div>
        ))}
      </div>
      <span className="sr-only">Loading…</span>
    </div>
  );
}
