import "server-only";
import { sql, type SQL } from "drizzle-orm";
import { rows } from "@/lib/sql";

/**
 * The creator filter used by Content. A link from another screen carries an exact username, and that must match exactly that creator
 * (so the figures agree with the screen it came from). Words typed in the search box match any username that contains them.
 */
export type CreatorFilter = { q: string; exact: boolean } | null;

export async function creatorFilter(raw: string | undefined | null): Promise<CreatorFilter> {
  const q = (raw ?? "").trim().replace(/^@/, "");
  if (!q) return null;
  const [r] = await rows<{ n: number }>(sql`select count(*)::int as n from (select creator from tt_affiliate_order_lines where creator = ${q} union all select creator from tt_videos where creator = ${q} limit 1) x`);
  return { q, exact: (r?.n ?? 0) > 0 };
}

/** The SQL condition for a column holding a creator name (`tl.creator`, `v.creator`). */
export const creatorSql = (col: string, f: CreatorFilter): SQL =>
  !f ? sql`true` : f.exact ? sql`${sql.raw(col)} = ${f.q}` : sql`${sql.raw(col)} ilike ${"%" + f.q.replace(/[\\%_]/g, (c) => "\\" + c) + "%"}`;
