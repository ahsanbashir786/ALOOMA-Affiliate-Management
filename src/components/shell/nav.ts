import { Banknote, Warehouse, LayoutGrid, Package, Boxes, Compass, Handshake, ListTodo, UserCheck, Clapperboard, PackageSearch, Send, RefreshCw, Rocket, Settings, Users, type LucideIcon } from "lucide-react";
import type { PermissionKey } from "@/lib/permissions";

export type NavChild = { href: string; label: string; /** The value of ?channel= that makes this child the open one (empty = none). */ channel: string };
export type NavItem = { /** Small items shown under this one. */ children?: NavChild[]; href: string; label: string; icon: LucideIcon; /** The permission that opens this screen. */ perm: PermissionKey; /** A screen with parts under different permissions opens with any of these (Settings: Connection and User Management). */ perms?: PermissionKey[] };
export type NavGroup = { label: string; items: NavItem[]; /** Shown as one expandable section (its items hang off a tree line). */ section?: boolean; icon?: LucideIcon; /** Kept at the bottom of the menu. */ bottom?: boolean };

/** The whole menu. Everyone sees every item; a role without the permission gets the Permission Denied page when opening it. */
export const NAV: NavGroup[] = [
  {
    label: "Affiliate Management",
    section: true,
    icon: Handshake,
    items: [
      { href: "/affiliate", label: "Dashboard", icon: Compass, perm: "aff_dashboard" },
      { href: "/affiliate/outreach", label: "Creator Outreach", icon: Send, perm: "aff_outreach" },
      { href: "/creators", label: "Creators", icon: Users, perm: "aff_creators" },
      { href: "/affiliate/products", label: "Products", icon: PackageSearch, perm: "products" },
      { href: "/affiliate/content", label: "Content", icon: Clapperboard, perm: "aff_content" },
      { href: "/affiliate/actions", label: "Actions", icon: ListTodo, perm: "aff_actions", perms: ["aff_actions", "execution"] },
      { href: "/affiliate/team", label: "Team", icon: UserCheck, perm: "aff_team" },
    ],
  },
  {
    label: "Affiliate Portal",
    section: true,
    icon: LayoutGrid,
    items: [{ href: "/portal/products", label: "Product", icon: Package, perm: "aff_portal" }],
  },
  {
    label: "Stock Analysis & PNL",
    section: true,
    icon: Warehouse,
    items: [{ href: "/inventory/stock-movement", label: "Stock Audit", icon: Boxes, perm: "stock_audit" }],
  },
  {
    label: "Advertising",
    items: [{ href: "/ads", label: "GMV Max", icon: Rocket, perm: "ads" }],
  },
  {
    label: "Finance",
    items: [
      { href: "/profit", label: "Profit And Loss", icon: Banknote, perm: "profit", children: [{ href: "/profit", label: "All", channel: "" }, { href: "/profit?channel=tiktok", label: "TikTok", channel: "tiktok" }, { href: "/profit?channel=shopee", label: "Shopee", channel: "shopee" }] },
      { href: "/stock", label: "Stock And Costing", icon: Boxes, perm: "stock" },
    ],
  },
  {
    label: "System",
    bottom: true,
    items: [
      { href: "/sync", label: "Data Sync", icon: RefreshCw, perm: "sync" },
      { href: "/settings", label: "Settings", icon: Settings, perm: "settings", perms: ["settings", "users"] },
    ],
  },
];

/** Can this person open the screen? (Any of its permissions will do.) */
export const navAllowed = (user: { isAdmin: boolean; permissions: PermissionKey[] }, item: NavItem) => (item.perms ?? [item.perm]).some((p) => user.isAdmin || user.permissions.includes(p));
