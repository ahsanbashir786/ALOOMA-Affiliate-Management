"use client";

import { useState, useSyncExternalStore } from "react";
import { usePathname } from "next/navigation";
import { Menu, PanelLeftClose, PanelLeftOpen } from "lucide-react";
import { AlertBell } from "./alert-bell";
import { NavProgress } from "./nav-progress";
import { ErrorReporter } from "./error-reporter";
import type { PermissionKey } from "@/lib/permissions";
import { MENU_W, RAIL_W, Sidebar } from "./sidebar";
import { NAV } from "./nav";
import { ThemeToggle } from "./theme-toggle";
import { UserMenu } from "./user-menu";
import { CommandPalette } from "./command-palette";
import { CreatorPanelProvider } from "@/components/creators/creator-panel";

const MENU_KEY = "menu-collapsed";
const subscribeMenu = (cb: () => void) => { window.addEventListener(MENU_KEY, cb); return () => window.removeEventListener(MENU_KEY, cb); };
const readMenu = () => { try { return localStorage.getItem(MENU_KEY) === "1"; } catch { return false; } };

export function AppShell({
  user,
  sync,
  alerts,
  counts,
  children,
}: {
  user: { name: string; email: string; roleName: string; isAdmin: boolean; readOnly?: boolean; permissions: PermissionKey[] };
  sync: { label: string; ok: boolean };
  alerts?: { unseen: number; worst: "critical" | "warning" | "info" | null } | null;
  counts?: { requests: number; actions: number };
  children: React.ReactNode;
}) {
  void sync; // freshness now lives in Data Sync and the alerts bell
  const [open, setOpen] = useState(false);
  // The desktop menu can shrink to icons; the choice is remembered in this browser (the server always renders it open).
  const collapsed = useSyncExternalStore(subscribeMenu, readMenu, () => false);
  // Where you are, for the top bar: "Affiliate Management / Creator Outreach". The most specific menu item wins.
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
      <div className="transition-[padding] duration-200 ease-out lg:pl-[var(--pad)]" style={{ ["--pad" as string]: `${collapsed ? RAIL_W : MENU_W}px` }}>
        <header className="sticky top-0 z-20 flex h-14 items-center justify-between gap-3 border-b border-line bg-app/80 px-4 backdrop-blur-md sm:px-6">
          <button
            className="flex size-8 items-center justify-center rounded-lg text-ink-2 hover:bg-ink/[0.05] lg:hidden"
            onClick={() => setOpen(true)}
            aria-label="Open menu"
          >
            <Menu className="size-[18px]" />
          </button>
          <button
            className="hidden size-8 items-center justify-center rounded-lg text-ink-3 transition-colors hover:bg-ink/[0.05] hover:text-ink lg:flex"
            onClick={toggle}
            aria-label={collapsed ? "Open the side menu" : "Close the side menu"}
            title={collapsed ? "Open the side menu" : "Close the side menu"}
            data-testid="menu-toggle"
          >
            {collapsed ? <PanelLeftOpen strokeWidth={1.75} className="size-[18px]" /> : <PanelLeftClose strokeWidth={1.75} className="size-[18px]" />}
          </button>
          {here && (
            <nav aria-label="You are here" className="hidden min-w-0 items-center gap-1.5 text-[13px] sm:flex" data-testid="breadcrumb">
              <span className="hidden h-4 w-px bg-line-strong lg:block" />
              <span className="truncate pl-1 text-ink-3">{here.group}</span>
              <span className="text-ink-3/60">/</span>
              <span className="truncate font-medium text-ink">{here.label}</span>
            </nav>
          )}
          <div className="flex-1" />
          <div className="flex items-center gap-1.5">
            {alerts && <AlertBell unseen={alerts.unseen} worst={alerts.worst} />}
            <CommandPalette />
            <ThemeToggle />
            <UserMenu name={user.name} email={user.email} role={user.roleName} />
          </div>
        </header>
        {user.readOnly && <p data-testid="read-only-banner" className="border-b border-line bg-surface px-4 py-1.5 text-center text-[12.5px] text-ink-2 sm:px-6">Read-only login: you can look at everything you can open, but nothing can be changed.</p>}
        <main className="mx-auto w-full max-w-[1360px] px-4 py-6 sm:px-6 lg:px-8">{children}</main>
      </div>
    </div>
    </CreatorPanelProvider>
  );
}
