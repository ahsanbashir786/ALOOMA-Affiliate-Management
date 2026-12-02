"use client";

import { useState, useSyncExternalStore } from "react";
import { usePathname } from "next/navigation";
import { Menu } from "lucide-react";
import { AlertBell } from "./alert-bell";
import { NavProgress } from "./nav-progress";
import { ErrorReporter } from "./error-reporter";
import type { PermissionKey } from "@/lib/permissions";
import { MENU_W, RAIL_W, Sidebar } from "./sidebar";
import { NAV } from "./nav";
import { ThemeToggle } from "./theme-toggle";
import { CommandPalette } from "./command-palette";
import { CreatorPanelProvider } from "@/components/creators/creator-panel";

const MENU_KEY = "menu-collapsed";
const subscribeMenu = (cb: () => void) => { window.addEventListener(MENU_KEY, cb); return () => window.removeEventListener(MENU_KEY, cb); };
const readMenu = () => { try { return localStorage.getItem(MENU_KEY) === "1"; } catch { return false; } };

/**
 * The frame of every signed-in screen: the menu on the soft frame colour, and the page in a raised, rounded panel
 * inset beside it (on a phone the panel fills the screen and the menu is a drawer).
 */
export function AppShell({
  user,
  alerts,
  counts,
  children,
}: {
  user: { name: string; email: string; roleName: string; isAdmin: boolean; readOnly?: boolean; permissions: PermissionKey[] };
  sync?: { label: string; ok: boolean };
  alerts?: { unseen: number; worst: "critical" | "warning" | "info" | null } | null;
  counts?: { requests: number; actions: number };
  children: React.ReactNode;
}) {
  const [open, setOpen] = useState(false);
  // The desktop menu can fold to icons; the choice is remembered in this browser (the server always renders it open).
  const collapsed = useSyncExternalStore(subscribeMenu, readMenu, () => false);
  // Where you are, for the header: "Affiliate Management / Creator Outreach". The most specific menu item wins.
  const pathname = usePathname();
  const here = NAV.flatMap((g) => g.items.map((i) => ({ group: g.label, label: i.label, h: i.href.split("?")[0] })))
    .filter((i) => pathname === i.h || pathname.startsWith(i.h + "/")).sort((a, b) => b.h.length - a.h.length)[0];
  const toggle = () => {
    try { localStorage.setItem(MENU_KEY, collapsed ? "0" : "1"); } catch { /* storage blocked: the choice lasts until reload */ }
    window.dispatchEvent(new Event(MENU_KEY));
  };
  return (
    <CreatorPanelProvider>
    <ErrorReporter />
    <NavProgress />
    <div className="min-h-screen">
      <Sidebar user={user} counts={counts} open={open} onClose={() => setOpen(false)} collapsed={collapsed} onToggleCollapsed={toggle} />
      {/* The frame colour above the panel, so content scrolling up disappears under it rather than into the gap. */}
      <div aria-hidden className="fixed inset-x-0 top-0 z-20 hidden h-2 bg-sidebar lg:block" />
      <div className="transition-[padding] duration-200 ease-out lg:py-2 lg:pr-2 lg:pl-[var(--pad)]" style={{ ["--pad" as string]: `${collapsed ? RAIL_W : MENU_W}px` }}>
        <div className="min-h-screen bg-app lg:min-h-[calc(100vh-1rem)] lg:rounded-2xl lg:border lg:border-line lg:shadow-elev-1">
          <header className="sticky top-0 z-20 flex h-13 items-center gap-3 border-b border-line bg-app/85 px-4 backdrop-blur-md sm:px-6 lg:top-2 lg:rounded-t-2xl">
            <button className="-ml-1 grid size-8 place-items-center rounded-lg text-ink-2 hover:bg-ink/[0.05] lg:hidden" onClick={() => setOpen(true)} aria-label="Open menu">
              <Menu className="size-[18px]" />
            </button>
            {here && (
              <nav aria-label="You are here" className="flex min-w-0 items-center gap-1.5 text-[13px]" data-testid="breadcrumb">
                <span className="hidden truncate text-ink-3 sm:inline">{here.group}</span>
                <span className="hidden text-ink-3/60 sm:inline">/</span>
                <span className="truncate font-medium text-ink">{here.label}</span>
              </nav>
            )}
            <div className="flex-1" />
            <div className="flex items-center gap-1">
              {alerts && <AlertBell unseen={alerts.unseen} worst={alerts.worst} />}
              <CommandPalette bar={false} />
              <ThemeToggle />
            </div>
          </header>
          {user.readOnly && <p data-testid="read-only-banner" className="border-b border-line bg-brand-soft/60 px-4 py-1.5 text-center text-[12.5px] text-brand sm:px-6">Read-only login: you can look at everything you can open, but nothing can be changed.</p>}
          <main className="mx-auto w-full max-w-[1440px] px-4 py-6 sm:px-6 lg:px-8">{children}</main>
        </div>
      </div>
    </div>
    </CreatorPanelProvider>
  );
}
