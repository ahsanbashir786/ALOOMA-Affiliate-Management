import "server-only";
import { sql } from "drizzle-orm";
import { rows } from "@/lib/sql";
import { productName } from "@/lib/products/catalog";
import { daysBetweenISO, todayKL } from "@/lib/time";
import { FU_KINDS, type FollowUpKind } from "@/lib/follow-up-kinds";

export { FU_KINDS, sameKey, type FollowUpKind } from "@/lib/follow-up-kinds";

/** An open follow-up as Today's Work and the product screen show it. */
export type FollowUp = {
  id: number; kind: FollowUpKind; username: string; productKey: string; productName: string; ask: string;
  videoId: string | null; videoUrl: string | null; evidence: string; periodFrom: string | null; periodTo: string | null;
  ownerId: string | null; ownerName: string | null; dueOn: string; createdAt: string; createdBy: string | null; sameKey: string;
  /** Days past due (0 when due today or later). */
  overdue: number;
};

type Raw = { id: number; kind: string; username: string; product_key: string; ask: string; video_id: string | null; video_url: string | null; evidence: string; period_from: string | null; period_to: string | null; owner_id: string | null; owner_name: string | null; due_on: string; created_at: string; created_by: string | null; same_key: string };
const cast = (r: Raw, today: string): FollowUp => ({
  id: r.id, kind: (FU_KINDS.includes(r.kind as FollowUpKind) ? r.kind : "fresh_video") as FollowUpKind, username: r.username, productKey: r.product_key, productName: productName(r.product_key),
  ask: r.ask, videoId: r.video_id, videoUrl: r.video_url, evidence: r.evidence, periodFrom: r.period_from, periodTo: r.period_to,
  ownerId: r.owner_id, ownerName: r.owner_name, dueOn: r.due_on, createdAt: r.created_at, createdBy: r.created_by, sameKey: r.same_key,
  overdue: r.due_on < today ? daysBetweenISO(r.due_on, today) : 0,
});
const SELECT = sql`
  select f.id, f.kind, f.username, f.product_key, f.ask, f.video_id, f.video_url, f.evidence,
    to_char(f.period_from, 'YYYY-MM-DD') as period_from, to_char(f.period_to, 'YYYY-MM-DD') as period_to,
    f.owner_id::text as owner_id, u.name as owner_name, to_char(f.due_on, 'YYYY-MM-DD') as due_on, f.created_at::text as created_at, c.name as created_by, f.same_key
  from follow_ups f left join users u on u.id = f.owner_id left join users c on c.id = f.created_by`;

/** Every open follow-up, soonest due first (overdue first, then due today, then later). */
export async function loadOpenFollowUps(): Promise<FollowUp[]> {
  const today = todayKL();
  const r = await rows<Raw>(sql`${SELECT} where f.status = 'open' order by f.due_on, f.created_at, f.id`);
  return r.map((x) => cast(x, today));
}

/** Open follow-ups of one product, by their opportunity key: used to mark an opportunity Already Assigned. */
export async function openFollowUpsFor(productKey: string): Promise<Map<string, FollowUp>> {
  const today = todayKL();
  const r = await rows<Raw>(sql`${SELECT} where f.status = 'open' and f.product_key = ${productKey}`);
  return new Map(r.map((x) => [x.same_key, cast(x, today)]));
}

/** Each creator's assigned owner (Creators screen), for these creators. */
export async function creatorOwners(usernames: string[]): Promise<Map<string, string>> {
  if (!usernames.length) return new Map();
  const r = await rows<{ username: string; id: string }>(sql`select username, user_id::text as id from creator_owners where user_id is not null and username in (select jsonb_array_elements_text(${JSON.stringify(usernames)}::jsonb))`);
  return new Map(r.map((x) => [x.username, x.id]));
}

/** Today's Work groups: overdue, due today, and coming up. */
export function groupByDue(list: FollowUp[], today = todayKL()) {
  return {
    overdue: list.filter((f) => f.dueOn < today).sort((a, b) => a.dueOn.localeCompare(b.dueOn) || a.id - b.id),
    today: list.filter((f) => f.dueOn === today).sort((a, b) => a.id - b.id),
    later: list.filter((f) => f.dueOn > today).sort((a, b) => a.dueOn.localeCompare(b.dueOn) || a.id - b.id),
  };
}
