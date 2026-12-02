import Link from "next/link";
import { cn } from "@/lib/utils";

export type TabItem = { href: string; label: string; icon?: React.ComponentType<{ className?: string; strokeWidth?: number }>; active: boolean; locked?: boolean; testId?: string; hint?: string };

/** The raised white pill used for "you are here" everywhere (side menu, tabs, section lists). */
export const ACTIVE_PILL = "bg-surface text-ink shadow-[0_0_0_1px_var(--line),0_1px_2px_rgba(16,17,20,0.05)]";

/**
 * Tabs that are real links (so the address shows which tab is open and Back works).
 * "md"/"sm": a segmented control on a soft grey track. "vertical": a section list, as on a settings page.
 */
export function TabLinks({ items: all, label, size = "md" }: { items: TabItem[]; label: string; size?: "md" | "sm" | "vertical" }) {
  // A part the person may not open is not shown at all (never greyed or locked).
  const items = all.filter((t) => !t.locked);
  if (size === "vertical") {
    return (
      <nav aria-label={label} className="flex gap-1 overflow-x-auto lg:flex-col lg:gap-px">
        {items.map((t) => (
          <Link key={t.href} href={t.href} data-testid={t.testId} aria-current={t.active ? "page" : undefined} scroll={false}
            className={cn("group inline-flex h-8 shrink-0 items-center gap-2.5 rounded-lg px-2.5 text-[13.5px] transition-colors", t.active ? cn(ACTIVE_PILL, "font-medium") : "text-ink-2 hover:bg-ink/[0.045] hover:text-ink")}>
            {t.icon && <t.icon strokeWidth={1.75} className={cn("size-4", t.active ? "text-brand" : "text-ink-3 group-hover:text-ink-2")} />}{t.label}
          </Link>
        ))}
      </nav>
    );
  }
  return (
    <nav aria-label={label} className="inline-flex max-w-full flex-wrap gap-0.5 rounded-lg bg-ink/[0.045] p-0.5">
      {items.map((t) => (
        <Link key={t.href} href={t.href} data-testid={t.testId} aria-current={t.active ? "page" : undefined} scroll={false}
          className={cn("inline-flex items-center gap-1.5 rounded-md font-medium transition-colors", size === "md" ? "h-8 px-3 text-[13.5px]" : "h-7 px-2.5 text-[13px]", t.active ? ACTIVE_PILL : "text-ink-3 hover:text-ink")}>
          {t.icon && <t.icon strokeWidth={1.75} className={cn("size-3.5", t.active && "text-brand")} />}{t.label}
        </Link>
      ))}
    </nav>
  );
}
