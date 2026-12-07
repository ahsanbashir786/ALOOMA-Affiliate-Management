// A role can be allowed to open each of the screens. That is the only permission. Pure (safe in client components).
// The Admin role always has every screen, including ones added later.

/** "creators" is no longer ticked by hand: anyone who may open any Affiliate Management screen has it, so the work on those screens (contacts, follow-ups, tasks) keeps working. */
export type PermissionKey = "execution" | "creators" | "products" | "ads" | "stock" | "profit" | "sync" | "users" | "settings" | "approve_samples"
  | "aff_dashboard" | "aff_outreach" | "aff_creators" | "aff_content" | "aff_actions" | "aff_team" | "aff_portal" | "stock_audit";

/** The Affiliate Management screens (and the Affiliate Portal): holding any of them also gives the working permission "creators". */
export const AFFILIATE_SCREENS: PermissionKey[] = ["aff_dashboard", "aff_outreach", "aff_creators", "aff_content", "aff_actions", "aff_team", "aff_portal", "products", "execution", "approve_samples"];

export type Permission = { key: PermissionKey; group: string; label: string; help: string };

export const PERMISSIONS: Permission[] = [
  { key: "aff_dashboard", group: "Affiliate Management", label: "Dashboard", help: "The affiliate Dashboard: sales, creators, videos and what needs attention" },
  { key: "aff_outreach", group: "Affiliate Management", label: "Creator Outreach", help: "New creators and sample requests; record outreach" },
  { key: "approve_samples", group: "Affiliate Management", label: "Outreach: Approve Samples", help: "Approve or reject creators' sample requests on TikTok from the Outreach screen. An approval cannot be undone." },
  { key: "aff_creators", group: "Affiliate Management", label: "Creators", help: "Every creator, their sales and follow-ups; record contacts; export to Excel" },
  { key: "products", group: "Affiliate Management", label: "Products", help: "See how every product is doing and why (Products and each product's full analysis)" },
  { key: "aff_content", group: "Affiliate Management", label: "Content", help: "Every video and how it sells" },
  { key: "aff_actions", group: "Affiliate Management", label: "Actions", help: "Today, By Creator and By Product actions: assign people, set due dates, tick creators" },
  { key: "execution", group: "Affiliate Management", label: "Actions: By Product Only", help: "Only the By Product part of Actions (for someone who works on product actions but should not see the creator lists)" },
  { key: "aff_team", group: "Affiliate Management", label: "Team", help: "How each team member is doing" },
  { key: "aff_portal", group: "Affiliate Portal", label: "Product", help: "The Affiliate Portal products page" },
  { key: "stock_audit", group: "Stock Analysis & PNL", label: "Stock Audit", help: "Stock Details, Stock Movement, Inventory Order and Inventory In Transit; the stock uploads" },
  { key: "ads", group: "Advertising", label: "GMV Max", help: "See GMV Max ad results and which videos are worth boosting" },
  { key: "profit", group: "Finance", label: "Profit And Loss", help: "See order profit, monthly profit and loss, and what can be claimed back" },
  { key: "stock", group: "Finance", label: "Stock And Costing", help: "See stock-in orders, cost per piece and FIFO stock; import stock files" },
  { key: "sync", group: "System", label: "Data Sync", help: "See what is synced and run a sync" },
  { key: "users", group: "Settings", label: "Settings: User Management", help: "Add people, create roles, choose what each role can open" },
  { key: "settings", group: "Settings", label: "Settings: Connection", help: "Connect, check and disconnect TikTok Shop and TikTok Ads" },
];

export const PERMISSION_LABEL = Object.fromEntries(PERMISSIONS.map((p) => [p.key, p.label])) as Record<PermissionKey, string>;
export const PERMISSION_GROUPS = [...new Set(PERMISSIONS.map((p) => p.group))];

/** The only built-in role. Everything else is created in Settings → User Management. */
export const ADMIN_ROLE = { key: "admin", name: "Admin", description: "The owner. Can open every screen, always." };

/** Turn one screen on or off for a role. */
export function withDependencies(current: PermissionKey[], key: PermissionKey, on: boolean): PermissionKey[] {
  const set = new Set(current);
  if (on) set.add(key); else set.delete(key);
  return [...set];
}

/** Which permission opens each screen (the menu). */
export const SCREEN_PERMISSION: Record<string, PermissionKey> = {
  "/affiliate": "aff_dashboard",
  "/affiliate/outreach": "aff_outreach",
  "/creators": "aff_creators",
  "/affiliate/products": "products",
  "/affiliate/content": "aff_content",
  "/affiliate/actions": "execution",
  "/affiliate/team": "aff_team",
  "/portal/products": "aff_portal",
  "/ads": "ads",
  "/stock": "stock",
  "/inventory/stock-movement": "stock_audit",
  "/profit": "profit",
  "/sync": "sync",
  "/users": "users", // now a tab inside Settings; kept so the first-screen rule still works
  "/settings": "settings",
};

/** The screens a read-only login may be given. Users and Settings are never offered: they hold the team's emails and connections and the power to change things. */
export const READ_ONLY_SCREENS: PermissionKey[] = ["aff_dashboard", "aff_outreach", "aff_creators", "products", "aff_content", "aff_actions", "execution", "aff_team", "aff_portal", "stock_audit", "ads", "stock", "profit", "sync"];
