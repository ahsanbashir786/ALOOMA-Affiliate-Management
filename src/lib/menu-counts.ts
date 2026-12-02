import "server-only";
import { sql } from "drizzle-orm";
import { rows } from "@/lib/sql";

/** The small numbers beside menu items: sample requests waiting for your decision, and open actions. A failed read shows no number. */
export type MenuCounts = { requests: number; actions: number };
export async function menuCounts(): Promise<MenuCounts> {
  try {
    const [r] = await rows<{ requests: number; actions: number }>(sql`select
      (select count(*)::int from tt_sample_requests where is_approvable and (order_id is null or order_id ~ '^0*$') and (expires_at is null or expires_at > now())) as requests,
      (select count(*)::int from ep_tasks where status in ('not_started', 'pending')) as actions`);
    return { requests: r?.requests ?? 0, actions: r?.actions ?? 0 };
  } catch {
    return { requests: 0, actions: 0 };
  }
}
