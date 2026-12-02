"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";
import { ChevronDown, X } from "lucide-react";
import type { PermissionKey } from "@/lib/permissions";
import { cn } from "@/lib/utils";
import { NAV, navAllowed, type NavChild, type NavItem } from "./nav";

type Props = {
  user: { name: string; email: string; roleName: string; isAdmin: boolean; permissions: PermissionKey[] };
  counts?: { requests: number; actions: number };
  open: boolean;
  onClose: () => void;
  collapsed: boolean;
  onToggleCollapsed?: () => void;
};

/** Menu widths: open, and folded to icons (the page content is padded by the same amounts). */
export const MENU_W = 260, RAIL_W = 68;

/** The raised white pill that marks the screen you are on. */
const PILL = "bg-surface text-ink font-semibold shadow-[0_1px_2px_rgba(16,17,20,0.06),0_0_0_1px_rgba(16,17,20,0.04)]";
const IDLE = "text-ink-2 hover:bg-ink/[0.04] hover:text-ink";

/** A small count beside a menu item, in a soft colour. */
function Count({ n, tone }: { n: number; tone: "warm" | "good" }) {
  if (!n) return null;
  return <span className={cn("tnum ml-auto grid h-6 min-w-6 place-items-center rounded-lg px-1.5 text-[12px] font-semibold", tone === "warm" ? "bg-serious-soft text-serious" : "bg-good-soft text-good")}>{n > 99 ? "99+" : n}</span>;
}

/** Items hanging off a thin tree line, each joined by a small curve (as in Affiliate Management, or Profit And Loss → All, TikTok, Shopee). */
function Tree({ children, testId }: { children: React.ReactNode[]; testId?: string }) {
  return (
    <ul className="mt-1 mb-1.5 ml-[21px] space-y-0.5" data-testid={testId}>
      {children.map((c, i) => (
        <li key={i} className="relative pl-[18px]">
          {i < children.length - 1 && <span aria-hidden className="absolute top-0 bottom-0 left-0 w-px bg-ink/15" />}
          <span aria-hidden className="absolute top-0 left-0 h-[19px] w-3 rounded-bl-[9px] border-b border-l border-ink/15" />
          {c}
        </li>
      ))}
    </ul>
  );
}

/** Profit And Loss → All, TikTok, Shopee. The open one follows ?channel= in the address. */
function ChannelTree({ children, open, onClose }: { children: NavChild[]; open: boolean; onClose: () => void }) {
  const q = useSearchParams();
  const channel = open ? (q.get("channel") ?? "") : null;
  return (
    <Tree testId="submenu">
      {children.map((c) => {
        const active = channel === c.channel;
        return (
          <Link key={c.label} href={c.href} onClick={onClose} aria-current={active ? "page" : undefined} data-testid={`submenu-${c.label.toLowerCase()}`}
            className={cn("flex h-9 items-center rounded-xl px-3 text-[14px] transition-colors", active ? PILL : "text-ink-3 hover:bg-ink/[0.04] hover:text-ink")}>
            {c.label}
          </Link>
        );
      })}
    </Tree>
  );
}

export function Sidebar({ user, counts, open, onClose, collapsed }: Props) {
  const pathname = usePathname();
  // The most specific menu item wins, so "Dashboard" is not lit up while "Creator Outreach" is open.
  const all = NAV.flatMap((g) => g.items).map((i) => i.href.split("?")[0]);
  const isActive = (item: NavItem) => {
    const h = item.href.split("?")[0];
    if (!(pathname === h || pathname.startsWith(h + "/"))) return false;
    return !all.some((o) => o.length > h.length && (pathname === o || pathname.startsWith(o + "/")));
  };
  // Sections and sub-menus: Affiliate Management starts open; Profit And Loss options stay closed until you are there or press the arrow.
  const [openMap, setOpenMap] = useState<Record<string, boolean>>({});
  const isOpen = (key: string, dflt: boolean) => openMap[key] ?? dflt;
  const flip = (key: string, dflt: boolean) => setOpenMap((o) => ({ ...o, [key]: !(o[key] ?? dflt) }));
  const rail = collapsed;
  const countOf = (href: string) => (href === "/affiliate/outreach" ? <Count n={counts?.requests ?? 0} tone="warm" /> : href === "/affiliate/actions" ? <Count n={counts?.actions ?? 0} tone="good" /> : null);
  const groups = NAV.map((g) => ({ ...g, items: g.items.filter((i) => navAllowed(user, i)) })).filter((g) => g.items.length > 0);

  /** One screen link. In a section it is text only (the tree shows where it belongs); on its own it has an icon. */
  const ItemLink = ({ item, child }: { item: NavItem; child?: boolean }) => {
    const here = isActive(item);
    // A screen with options (Profit And Loss) is bold while open; the white pill goes to the chosen option.
    const active = here && !(item.children && !rail);
    const Icon = item.icon;
    return (
      <Link href={item.href} onClick={onClose} title={rail ? item.label : undefined} aria-current={here ? "page" : undefined}
        className={cn("group flex items-center gap-3 rounded-xl transition-[background-color,color,box-shadow] duration-150",
          child ? "h-9 px-3 text-[14px]" : "h-10 px-3 text-[14.5px] font-medium",
          rail && "lg:h-10 lg:justify-center lg:px-0",
          active ? PILL : here ? "font-semibold text-ink hover:bg-ink/[0.04]" : child ? "text-ink-3 hover:bg-ink/[0.04] hover:text-ink" : IDLE)}>
        <Icon strokeWidth={1.6} className={cn("size-[19px] shrink-0", child && !rail && "hidden", child && rail && "hidden lg:block", here ? "text-ink" : "text-ink-3 group-hover:text-ink-2")} />
        <span className={cn("flex-1 truncate", rail && "lg:hidden")}>{item.label}</span>
        {!rail && countOf(item.href)}
      </Link>
    );
  };

  const renderGroup = (g: (typeof groups)[number]) => {
    // Folded to icons: every screen as one icon, sections included.
    if (rail) return <ul className="space-y-1">{g.items.map((it) => <li key={it.href}><ItemLink item={it} child={g.section} /></li>)}</ul>;
    if (g.section) {
      const SecIcon = g.icon!;
      const here = g.items.some(isActive);
      const opened = isOpen(g.label, true);
      return (
        <div>
          <button type="button" onClick={() => flip(g.label, true)} aria-expanded={opened} data-testid="section-toggle"
            className={cn("group flex h-10 w-full items-center gap-3 rounded-xl px-3 text-left text-[14.5px] transition-colors", here || opened ? "font-semibold text-ink" : "font-medium text-ink-2", "hover:bg-ink/[0.04]")}>
            <SecIcon strokeWidth={1.6} className={cn("size-[19px] shrink-0", here ? "text-ink" : "text-ink-3")} />
            <span className="flex-1 truncate">{g.label}</span>
            <ChevronDown className={cn("size-4 shrink-0 text-ink-3 transition-transform duration-200", opened && "rotate-180")} />
          </button>
          {opened && <Tree>{g.items.map((it) => <ItemLink key={it.href} item={it} child />)}</Tree>}
        </div>
      );
    }
    return (
      <ul className="space-y-0.5">
        {g.items.map((it) => {
          const active = isActive(it);
          const subOpen = isOpen(it.href, active);
          return (
            <li key={it.href} className="relative">
              <ItemLink item={it} />
              {it.children && (
                <>
                  <button type="button" onClick={() => flip(it.href, active)} aria-expanded={subOpen} aria-label={`Show ${it.label} options`} data-testid="subtoggle"
                    className="absolute top-2 right-2 grid size-6 place-items-center rounded-md text-ink-3 hover:bg-ink/[0.06] hover:text-ink">
                    <ChevronDown className={cn("size-4 transition-transform duration-200", subOpen && "rotate-180")} />
                  </button>
                  {subOpen && <Suspense fallback={null}><ChannelTree open={active} onClose={onClose}>{it.children}</ChannelTree></Suspense>}
                </>
              )}
            </li>
          );
        })}
      </ul>
    );
  };

  const top = groups.filter((g) => !g.bottom), bottom = groups.filter((g) => g.bottom);
  return (
    <>
      {open && <button aria-label="Close menu" className="fixed inset-0 z-30 bg-black/30 lg:hidden" onClick={onClose} />}
      <aside
        aria-label="Main menu"
        data-collapsed={rail ? "true" : "false"}
        style={{ ["--menu-w" as string]: `${MENU_W}px`, ["--rail-w" as string]: `${RAIL_W}px` }}
        className={cn(
          "fixed inset-y-0 left-0 z-40 flex w-[var(--menu-w)] flex-col border-r border-line bg-sidebar transition-[transform,width] duration-200 ease-out lg:translate-x-0",
          rail && "lg:w-[var(--rail-w)]",
          open ? "translate-x-0" : "-translate-x-full",
        )}
      >
        <div className={cn("flex h-16 shrink-0 items-center justify-between px-5", rail && "lg:justify-center lg:px-0")}>
          <Link href="/affiliate" className="flex items-center" onClick={onClose} aria-label="ALOOMA home">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/alooma-logo.jpg" alt="ALOOMA" width={108} height={27} className={cn("h-[27px] w-[108px] rounded-[5px] object-cover", rail && "lg:hidden")} />
            {rail && <span aria-hidden className="hidden size-9 place-items-center rounded-xl bg-brand text-[15px] font-bold text-white lg:grid">A</span>}
          </Link>
          <button className="rounded-md p-1 text-ink-3 hover:bg-ink/[0.05] lg:hidden" onClick={onClose} aria-label="Close">
            <X className="size-5" />
          </button>
        </div>

        <nav className={cn("flex flex-1 flex-col overflow-y-auto px-3 pt-2 pb-4 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden", rail && "lg:px-2.5")}>
          <div className="space-y-1">
            {top.map((g, i) => (
              <div key={g.label}>
                {rail && i > 0 && <div className="mx-2 my-2 hidden border-t border-line lg:block" />}
                {renderGroup(g)}
              </div>
            ))}
          </div>
          {bottom.length > 0 && (
            <div className="mt-auto space-y-1 border-t border-line pt-3">
              {bottom.map((g) => <div key={g.label}>{renderGroup(g)}</div>)}
            </div>
          )}
        </nav>
      </aside>
    </>
  );
}
