"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { ChevronDown, ChevronsUpDown, LogOut, PanelLeftClose, PanelLeftOpen, Search, X } from "lucide-react";
import type { PermissionKey } from "@/lib/permissions";
import { logout } from "@/app/actions/auth";
import { cn, initials } from "@/lib/utils";
import { OPEN_SEARCH } from "./command-palette";
import { NAV, navAllowed, type NavChild, type NavItem } from "./nav";

type Props = {
  user: { name: string; email: string; roleName: string; isAdmin: boolean; permissions: PermissionKey[] };
  counts?: { requests: number; actions: number };
  open: boolean;
  onClose: () => void;
  collapsed: boolean;
  onToggleCollapsed?: () => void;
};

/** Menu widths: open, and folded to icons (the inset page panel starts right after). */
export const MENU_W = 232, RAIL_W = 64;

/** The raised white pill that marks the screen you are on. */
const PILL = "bg-surface text-ink font-medium shadow-elev-1";
const ROW = "group relative flex items-center gap-2.5 rounded-lg transition-[background-color,color,box-shadow] duration-150 outline-none focus-visible:ring-2 focus-visible:ring-accent/50";
const IDLE = "text-ink-2 hover:bg-ink/[0.05] hover:text-ink";

// Which department groups are folded is remembered in this browser.
const GROUPS_KEY = "menu-groups";
const subGroups = (cb: () => void) => { window.addEventListener(GROUPS_KEY, cb); window.addEventListener("storage", cb); return () => { window.removeEventListener(GROUPS_KEY, cb); window.removeEventListener("storage", cb); }; };
const readGroups = () => { try { return localStorage.getItem(GROUPS_KEY) ?? "{}"; } catch { return "{}"; } };

const WIDE = "(min-width: 1024px)";
const subWide = (cb: () => void) => { const m = window.matchMedia(WIDE); m.addEventListener("change", cb); return () => m.removeEventListener("change", cb); };
const readWide = () => window.matchMedia(WIDE).matches;

/** The label shown beside an icon while the menu is folded (hover or keyboard focus). */
function Tip({ show, label }: { show: boolean; label: string }) {
  if (!show) return null;
  return <span role="tooltip" className="pointer-events-none absolute top-1/2 left-full z-50 ml-3 hidden -translate-y-1/2 rounded-md bg-ink px-2 py-1 text-[12px] font-medium whitespace-nowrap text-surface opacity-0 shadow-elev-2 transition-opacity duration-150 group-hover:opacity-100 group-focus-visible:opacity-100 lg:block">{label}</span>;
}

/** A small count beside a menu item, in a soft colour. */
function Count({ n, tone }: { n: number; tone: "warm" | "good" }) {
  if (!n) return null;
  return <span className={cn("tnum ml-auto grid h-5 min-w-5 place-items-center rounded-md px-1.5 text-[11px] font-semibold", tone === "warm" ? "bg-serious-soft text-serious" : "bg-good-soft text-good")}>{n > 99 ? "99+" : n}</span>;
}

/** Items hanging off a thin tree line, each joined by a small curve. */
function Tree({ children, testId }: { children: React.ReactNode[]; testId?: string }) {
  return (
    <ul className="mt-0.5 mb-1 ml-[17px] space-y-px" data-testid={testId}>
      {children.map((c, i) => (
        <li key={i} className="relative pl-4">
          {i < children.length - 1 && <span aria-hidden className="absolute top-0 bottom-0 left-0 w-px bg-ink/12" />}
          <span aria-hidden className="absolute top-0 left-0 h-4 w-2.5 rounded-bl-lg border-b border-l border-ink/12" />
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
            className={cn(ROW, "h-8 px-2.5 text-[13.5px]", active ? PILL : "text-ink-3 hover:bg-ink/[0.05] hover:text-ink")}>
            {c.label}
          </Link>
        );
      })}
    </Tree>
  );
}

/** Who is signed in, at the foot of the menu, with Sign out. */
function Account({ user, rail }: { user: Props["user"]; rail: boolean }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const down = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("mousedown", down); document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("mousedown", down); document.removeEventListener("keydown", esc); };
  }, [open]);
  return (
    <div ref={ref} className={cn("relative border-t border-line px-3 pt-2.5 pb-3", rail && "lg:px-2")}>
      <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} aria-label="Account menu" data-testid="account"
        className={cn(ROW, "h-11 w-full px-2 text-left", IDLE, rail && "lg:justify-center lg:px-0")}>
        <span className="grid size-7 shrink-0 place-items-center rounded-full bg-gradient-to-br from-brand to-navy text-[11px] font-semibold text-white">{initials(user.name)}</span>
        <span className={cn("min-w-0 flex-1 leading-tight", rail && "lg:hidden")}>
          <span className="block truncate text-[13px] font-medium text-ink">{user.name}</span>
          <span className="block truncate text-[11.5px] text-ink-3">{user.roleName}</span>
        </span>
        <ChevronsUpDown className={cn("size-3.5 shrink-0 text-ink-3", rail && "lg:hidden")} />
        <Tip show={rail} label={user.name} />
      </button>
      {open && (
        <div className={cn("absolute bottom-full left-3 z-50 mb-1 w-60 rounded-xl border border-line bg-surface p-1.5 shadow-elev-2", rail && "lg:left-2")}>
          <div className="px-2.5 py-2">
            <p className="text-[13.5px] font-semibold text-ink">{user.name}</p>
            <p className="truncate text-[12.5px] text-ink-3">{user.email}</p>
            <p className="mt-1.5 inline-block rounded-md bg-surface-2 px-1.5 text-[11.5px] leading-5 font-medium text-ink-2">{user.roleName}</p>
          </div>
          <form action={logout} className="border-t border-line pt-1">
            <button type="submit" className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-[13.5px] text-ink hover:bg-surface-2"><LogOut className="size-4 text-ink-3" />Sign out</button>
          </form>
        </div>
      )}
    </div>
  );
}

export function Sidebar({ user, counts, open, onClose, collapsed, onToggleCollapsed }: Props) {
  const pathname = usePathname();
  // The most specific menu item wins, so "Dashboard" is not lit up while "Creator Outreach" is open.
  const all = NAV.flatMap((g) => g.items).map((i) => i.href.split("?")[0]);
  const isActive = (item: NavItem) => {
    const h = item.href.split("?")[0];
    if (!(pathname === h || pathname.startsWith(h + "/"))) return false;
    return !all.some((o) => o.length > h.length && (pathname === o || pathname.startsWith(o + "/")));
  };
  const rawGroups = useSyncExternalStore(subGroups, readGroups, () => "{}");
  const folded = useMemo<Record<string, boolean>>(() => { try { return JSON.parse(rawGroups); } catch { return {}; } }, [rawGroups]);
  const fold = (label: string) => {
    try { localStorage.setItem(GROUPS_KEY, JSON.stringify({ ...folded, [label]: !folded[label] })); } catch { /* storage blocked */ }
    window.dispatchEvent(new Event(GROUPS_KEY));
  };
  // Profit And Loss options: closed until you are there or press the arrow.
  const [subOpen, setSubOpen] = useState<Record<string, boolean>>({});
  // Folding to icons is a desktop choice; on a phone the drawer always shows the full menu.
  const desktop = useSyncExternalStore(subWide, readWide, () => true);
  const rail = collapsed && desktop;
  const countOf = (href: string) => (href === "/affiliate/outreach" ? <Count n={counts?.requests ?? 0} tone="warm" /> : href === "/affiliate/actions" ? <Count n={counts?.actions ?? 0} tone="good" /> : null);
  const groups = NAV.map((g) => ({ ...g, items: g.items.filter((i) => navAllowed(user, i)) })).filter((g) => g.items.length > 0);

  /** One screen. Inside a section it is text on the tree; elsewhere it has an icon. Folded: icon only, with a tooltip. */
  const ItemLink = ({ item, child }: { item: NavItem; child?: boolean }) => {
    const here = isActive(item);
    // A screen with options (Profit And Loss) stays plain while open; the white pill goes to the chosen option.
    const pill = here && !(item.children && !rail);
    const Icon = item.icon;
    return (
      <Link href={item.href} onClick={onClose} aria-current={here ? "page" : undefined}
        className={cn(ROW, "h-8 px-2.5 text-[13.5px]", rail && "lg:size-9 lg:justify-center lg:px-0",
          pill ? PILL : here ? "font-medium text-ink hover:bg-ink/[0.05]" : child ? "text-ink-3 hover:bg-ink/[0.05] hover:text-ink" : IDLE)}>
        <Icon strokeWidth={1.75} className={cn("size-4 shrink-0", child && "hidden", child && rail && "lg:block", here ? "text-brand" : "text-ink-3 group-hover:text-ink-2")} />
        <span className={cn("flex-1 truncate", rail && "lg:hidden")}>{item.label}</span>
        <span className={cn("contents", rail && "lg:hidden")}>{countOf(item.href)}</span>
        <Tip show={rail} label={item.label} />
      </Link>
    );
  };

  const renderGroup = (g: (typeof groups)[number], gi: number) => {
    if (rail) {
      return (
        <div key={g.label}>
          {gi > 0 && <div className="mx-auto my-2 w-6 border-t border-line-strong/70" />}
          <ul className="flex flex-col items-center gap-0.5">{g.items.map((it) => <li key={it.href}><ItemLink item={it} child={g.section} /></li>)}</ul>
        </div>
      );
    }
    const isFolded = !!folded[g.label];
    if (g.section) {
      const SecIcon = g.icon!;
      const here = g.items.some(isActive);
      return (
        <div key={g.label}>
          <button type="button" onClick={() => fold(g.label)} aria-expanded={!isFolded} data-testid="section-toggle"
            className={cn(ROW, "h-8 w-full px-2.5 text-left text-[13.5px] font-medium", here ? "text-ink" : "text-ink-2", "hover:bg-ink/[0.05]")}>
            <SecIcon strokeWidth={1.75} className={cn("size-4 shrink-0", here ? "text-brand" : "text-ink-3")} />
            <span className="flex-1 truncate">{g.label}</span>
            <ChevronDown className={cn("size-3.5 shrink-0 text-ink-3 transition-transform duration-200", !isFolded && "rotate-180")} />
          </button>
          {!isFolded && <Tree>{g.items.map((it) => <ItemLink key={it.href} item={it} child />)}</Tree>}
        </div>
      );
    }
    return (
      <div key={g.label} className="pt-3">
        <button type="button" onClick={() => fold(g.label)} aria-expanded={!isFolded} data-testid="group-toggle"
          className="group/g flex h-6 w-full items-center gap-1 rounded-md px-2.5 text-left text-[11.5px] font-medium tracking-wide text-ink-3 hover:text-ink-2">
          {g.label}
          <ChevronDown className={cn("size-3 opacity-0 transition-[transform,opacity] group-hover/g:opacity-100", isFolded && "-rotate-90 opacity-100")} />
        </button>
        {!isFolded && (
          <ul className="space-y-px">
            {g.items.map((it) => {
              const here = isActive(it);
              const opened = subOpen[it.href] ?? here;
              return (
                <li key={it.href} className="relative">
                  <ItemLink item={it} />
                  {it.children && (
                    <>
                      <button type="button" onClick={() => setSubOpen((o) => ({ ...o, [it.href]: !(o[it.href] ?? here) }))} aria-expanded={opened} aria-label={`Show ${it.label} options`} data-testid="subtoggle"
                        className="absolute top-1 right-1 grid size-6 place-items-center rounded-md text-ink-3 hover:bg-ink/[0.06] hover:text-ink">
                        <ChevronDown className={cn("size-3.5 transition-transform duration-200", opened && "rotate-180")} />
                      </button>
                      {opened && <Suspense fallback={null}><ChannelTree open={here} onClose={onClose}>{it.children}</ChannelTree></Suspense>}
                    </>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </div>
    );
  };

  return (
    <>
      {open && <button aria-label="Close menu" className="fixed inset-0 z-30 bg-navy/30 backdrop-blur-[2px] lg:hidden" onClick={onClose} />}
      <aside
        aria-label="Main menu"
        data-collapsed={rail ? "true" : "false"}
        style={{ ["--menu-w" as string]: `${MENU_W}px`, ["--rail-w" as string]: `${RAIL_W}px` }}
        className={cn(
          "fixed inset-y-0 left-0 z-40 flex w-[var(--menu-w)] flex-col bg-sidebar transition-[transform,width] duration-200 ease-out max-lg:shadow-elev-2 lg:translate-x-0",
          rail && "lg:w-[var(--rail-w)]",
          open ? "translate-x-0" : "-translate-x-full",
        )}
      >
        <div className={cn("flex h-14 shrink-0 items-center gap-2 px-4", rail && "lg:flex-col lg:justify-center lg:gap-1 lg:px-0 lg:pt-3 lg:h-auto")}>
          <Link href="/affiliate" className="flex items-center" onClick={onClose} aria-label="ALOOMA home">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/alooma-logo.jpg" alt="ALOOMA" width={100} height={25} className={cn("h-[25px] w-[100px] rounded-[5px] object-cover", rail && "lg:hidden")} />
            {rail && <span aria-hidden className="hidden size-8 place-items-center rounded-lg bg-gradient-to-br from-brand to-navy text-[14px] font-bold text-white lg:grid">A</span>}
          </Link>
          <span className="flex-1" />
          <button type="button" onClick={onToggleCollapsed} data-testid="menu-toggle" aria-label={rail ? "Open the side menu" : "Close the side menu"}
            className="group relative hidden size-7 place-items-center rounded-md text-ink-3 transition-colors hover:bg-ink/[0.06] hover:text-ink lg:grid">
            {rail ? <PanelLeftOpen strokeWidth={1.75} className="size-4" /> : <PanelLeftClose strokeWidth={1.75} className="size-4" />}
            <Tip show={rail} label="Open the side menu" />
          </button>
          <button className="rounded-md p-1 text-ink-3 hover:bg-ink/[0.05] lg:hidden" onClick={onClose} aria-label="Close">
            <X className="size-5" />
          </button>
        </div>

        <div className={cn("px-3 pb-2", rail && "lg:flex lg:justify-center lg:px-0 lg:pt-1")}>
          <button type="button" onClick={() => { onClose(); window.dispatchEvent(new Event(OPEN_SEARCH)); }} aria-label="Search" data-testid="menu-search"
            className={cn(ROW, "h-8 w-full border border-line bg-surface/70 px-2.5 text-[13px] text-ink-3 hover:border-line-strong hover:bg-surface", rail && "lg:size-9 lg:justify-center lg:px-0")}>
            <Search strokeWidth={1.75} className="size-3.5 shrink-0" />
            <span className={cn("flex-1 text-left", rail && "lg:hidden")}>Search</span>
            <kbd className={cn("rounded border border-line bg-surface-2 px-1 font-sans text-[10.5px] text-ink-3", rail && "lg:hidden")}>Ctrl K</kbd>
            <Tip show={rail} label="Search (Ctrl K)" />
          </button>
        </div>

        <nav className={cn("flex-1 overflow-y-auto px-3 pt-1 pb-3 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden", rail && "lg:overflow-visible lg:px-0")}>
          {groups.map((g, gi) => renderGroup(g, gi))}
        </nav>

        <Account user={user} rail={rail} />
      </aside>
    </>
  );
}
