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
  sync?: { label: string; ok: boolean };
  open: boolean;
  onClose: () => void;
  collapsed: boolean;
  onToggleCollapsed?: () => void;
};

/** Menu widths: open and folded to icons (the page content is padded by the same amounts). */
export const MENU_W = 230, RAIL_W = 68;

/** The small items under a menu item (Profit And Loss: All, TikTok, Shopee), joined to it by a thin tree line. The open one follows ?channel=. */
function SubMenu({ children, open, onClose }: { children: NavChild[]; open: boolean; onClose: () => void }) {
  const q = useSearchParams();
  const channel = open ? (q.get("channel") ?? "") : null;
  return (
    <ul className="relative mt-0.5 mb-1 ml-[19px] space-y-px" data-testid="submenu">
      <span aria-hidden className="absolute top-0 bottom-3.5 left-0 w-px bg-line-strong" />
      {children.map((c) => {
        const active = channel === c.channel;
        return (
          <li key={c.label} className="relative pl-3.5">
            <span aria-hidden className="absolute top-0 left-0 h-[15px] w-2.5 rounded-bl-md border-b border-l border-line-strong" />
            <Link href={c.href} onClick={onClose} aria-current={active ? "page" : undefined} data-testid={`submenu-${c.label.toLowerCase()}`}
              className={cn("block rounded-md px-2.5 py-1 text-[13px] transition-colors", active ? "bg-surface font-medium text-ink shadow-[0_0_0_1px_var(--line),0_1px_2px_rgba(16,17,20,0.04)]" : "text-ink-3 hover:bg-ink/[0.04] hover:text-ink")}>
              {c.label}
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

export function Sidebar({ user, sync, open, onClose, collapsed }: Props) {
  const pathname = usePathname();
  // The most specific menu item wins, so "Dashboard" is not lit up while "Creator Outreach" is open.
  const all = NAV.flatMap((g) => g.items).map((i) => i.href.split("?")[0]);
  const isActive = (item: NavItem) => {
    const h = item.href.split("?")[0];
    if (!(pathname === h || pathname.startsWith(h + "/"))) return false;
    return !all.some((o) => o.length > h.length && (pathname === o || pathname.startsWith(o + "/")));
  };
  // Sub-menus are closed until you are on that screen or press the arrow.
  const [openSub, setOpenSub] = useState<Record<string, boolean>>({});
  const rail = collapsed;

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
        <div className={cn("flex h-14 shrink-0 items-center justify-between px-4", rail && "lg:justify-center lg:px-0")}>
          <Link href="/affiliate" className="flex items-center" onClick={onClose} aria-label="ALOOMA home">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/alooma-logo.jpg" alt="ALOOMA" width={104} height={26} className={cn("h-[26px] w-[104px] rounded-[5px] object-cover", rail && "lg:hidden")} />
            {rail && <span aria-hidden className="hidden size-8 place-items-center rounded-lg bg-brand text-[15px] font-bold text-white lg:grid">A</span>}
          </Link>
          <button className="rounded-md p-1 text-ink-3 hover:bg-ink/[0.05] lg:hidden" onClick={onClose} aria-label="Close">
            <X className="size-4.5" />
          </button>
        </div>

        <nav className={cn("flex-1 overflow-y-auto px-2.5 pt-1 pb-3 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden", rail && "lg:px-2")}>
          {NAV.map((group) => ({ ...group, items: group.items.filter((i) => navAllowed(user, i)) })).filter((g) => g.items.length > 0).map((group, gi) => (
            <div key={group.label} className={cn(gi > 0 && "mt-4")}>
              <p className={cn("px-2.5 pb-1 text-[11.5px] font-medium tracking-wide text-ink-3", rail && "lg:hidden")}>{group.label}</p>
              {rail && gi > 0 && <div className="mx-2 mb-3 hidden border-t border-line lg:block" />}
              <ul className="space-y-px">
                {group.items.map((item) => {
                  const active = isActive(item);
                  const Icon = item.icon;
                  const subOpen = openSub[item.href] ?? active;
                  return (
                    <li key={item.href} className="relative">
                      <Link
                        href={item.href}
                        onClick={onClose}
                        title={rail ? item.label : undefined}
                        aria-current={active ? "page" : undefined}
                        className={cn(
                          "group flex h-8 items-center gap-2.5 rounded-lg px-2.5 text-[13.5px] transition-[background-color,color,box-shadow] duration-150",
                          rail && "lg:h-9 lg:justify-center lg:px-0",
                          active
                            ? "bg-surface font-medium text-ink shadow-[0_0_0_1px_var(--line),0_1px_2px_rgba(16,17,20,0.05)]"
                            : "text-ink-2 hover:bg-ink/[0.045] hover:text-ink",
                        )}
                      >
                        <Icon strokeWidth={1.75} className={cn("size-4 shrink-0", active ? "text-brand" : "text-ink-3 group-hover:text-ink-2")} />
                        <span className={cn("flex-1 truncate", rail && "lg:hidden")}>{item.label}</span>
                      </Link>
                      {item.children && !rail && (
                        <>
                          <button type="button" onClick={() => setOpenSub((o) => ({ ...o, [item.href]: !(o[item.href] ?? active) }))} aria-expanded={subOpen} aria-label={`Show ${item.label} options`} data-testid="subtoggle"
                            className="absolute top-1 right-1 grid size-6 place-items-center rounded-md text-ink-3 hover:bg-ink/[0.06] hover:text-ink">
                            <ChevronDown className={cn("size-3.5 transition-transform duration-150", subOpen && "rotate-180")} />
                          </button>
                          {subOpen && <Suspense fallback={null}><SubMenu open={active} onClose={onClose}>{item.children}</SubMenu></Suspense>}
                        </>
                      )}
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </nav>

        {sync && (
          <Link href="/sync" onClick={onClose} title={rail ? sync.label : undefined} data-testid="menu-sync"
            className={cn("mx-2.5 mb-3 flex items-center gap-2 rounded-lg px-2.5 py-2 text-[12px] text-ink-3 transition-colors hover:bg-ink/[0.045] hover:text-ink-2", rail && "lg:mx-2 lg:justify-center lg:px-0")}>
            <span className={cn("size-1.5 shrink-0 rounded-full", sync.ok ? "bg-good" : "bg-warn")} />
            <span className={cn("truncate", rail && "lg:hidden")}>{sync.label}</span>
          </Link>
        )}
      </aside>
    </>
  );
}
