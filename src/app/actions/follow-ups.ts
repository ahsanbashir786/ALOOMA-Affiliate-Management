"use server";

import { revalidatePath } from "next/cache";
import * as z from "zod";
import { sql } from "drizzle-orm";
import { db } from "@/db";
import { requirePermission } from "@/lib/auth";
import { isProductKey } from "@/lib/products/catalog";
import { FU_KINDS, sameKey } from "@/lib/follow-up-kinds";

const q = async (s: ReturnType<typeof sql>) => (await db.execute(s)) as unknown as Record<string, unknown>[];
const Day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const Input = z.object({
  kind: z.enum(FU_KINDS),
  username: z.string().trim().min(1).max(80),
  productKey: z.string().refine(isProductKey, "Unknown product"),
  ask: z.string().trim().min(3, "Write what to ask for.").max(600, "Keep the ask under 600 characters."),
  videoId: z.string().regex(/^[A-Za-z0-9_-]{1,40}$/, "Bad video id").nullable(),
  ownerId: z.string().uuid("Choose an owner."),
  dueOn: Day,
  evidence: z.string().max(400),
  periodFrom: Day.nullable(),
  periodTo: Day.nullable(),
});
export type FollowUpInput = z.input<typeof Input>;
export type FollowUpResult = { id?: number; existing?: boolean; owner?: string | null; dueOn?: string; error?: string };

/**
 * Saves a follow-up for one product opportunity. If an equivalent follow-up (same ask kind, creator, product, and video for a review)
 * is already open, nothing new is saved and that one is returned, so saving twice never makes two.
 */
export async function createFollowUp(input: FollowUpInput): Promise<FollowUpResult> {
  const user = await requirePermission("creators");
  const p = Input.safeParse(input);
  if (!p.success) return { error: p.error.issues[0]?.message ?? "Check the form." };
  const f = p.data;
  const [staff] = await q(sql`select 1 as x from users u join roles r on r.id = u.role_id where u.id = ${f.ownerId}::uuid and u.active and not r.read_only`);
  if (!staff) return { error: "That team member is not active." };
  if (f.kind === "review_video" && !f.videoId) return { error: "A video review needs its video." };
  const key = sameKey(f.kind, f.username, f.productKey, f.videoId);
  const url = f.videoId ? `https://www.tiktok.com/@${encodeURIComponent(f.username)}/video/${f.videoId}` : null;
  const made = await q(sql`
    insert into follow_ups (kind, username, product_key, same_key, ask, video_id, video_url, evidence, period_from, period_to, owner_id, due_on, created_by)
    values (${f.kind}, ${f.username}, ${f.productKey}, ${key}, ${f.ask}, ${f.videoId}, ${url}, ${f.evidence}, ${f.periodFrom}::date, ${f.periodTo}::date, ${f.ownerId}::uuid, ${f.dueOn}::date, ${user.id}::uuid)
    on conflict (same_key) where status = 'open' do nothing
    returning id`);
  const [row] = await q(sql`select f.id, u.name as owner, to_char(f.due_on, 'YYYY-MM-DD') as due from follow_ups f left join users u on u.id = f.owner_id where f.same_key = ${key} and f.status = 'open'`);
  revalidatePath(`/affiliate/products/${f.productKey}`);
  revalidatePath("/affiliate/actions");
  return { id: Number(row.id), existing: made.length === 0, owner: (row.owner as string | null) ?? null, dueOn: row.due as string };
}

const Edit = z.object({
  id: z.number().int().positive(),
  ask: z.string().trim().min(3, "Write what to ask for.").max(600, "Keep the ask under 600 characters."),
  ownerId: z.string().uuid("Choose an owner."),
  dueOn: Day,
});
export type FollowUpEdit = z.input<typeof Edit>;
export type ManageResult = { ok?: true; status?: string; error?: string };

/** Changes the ask, owner or due date of an OPEN follow-up. A closed one is history and cannot be edited. */
export async function updateFollowUp(input: FollowUpEdit): Promise<ManageResult> {
  const user = await requirePermission("creators");
  const p = Edit.safeParse(input);
  if (!p.success) return { error: p.error.issues[0]?.message ?? "Check the form." };
  const f = p.data;
  const [staff] = await q(sql`select 1 as x from users u join roles r on r.id = u.role_id where u.id = ${f.ownerId}::uuid and u.active and not r.read_only`);
  if (!staff) return { error: "That team member is not active." };
  const done = await q(sql`update follow_ups set ask = ${f.ask}, owner_id = ${f.ownerId}::uuid, due_on = ${f.dueOn}::date, updated_at = now(), updated_by = ${user.id}::uuid
    where id = ${f.id} and status = 'open' returning id`);
  revalidatePath("/affiliate/actions"); revalidatePath("/affiliate/products", "layout");
  return done.length ? { ok: true } : { error: "This follow-up is already closed." };
}

/** Closes an open follow-up as Completed (the ask was carried out) or Cancelled. Closing twice does nothing the second time. */
export async function closeFollowUp(id: number, status: "completed" | "cancelled"): Promise<ManageResult> {
  const user = await requirePermission("creators");
  const p = z.object({ id: z.number().int().positive(), status: z.enum(["completed", "cancelled"]) }).safeParse({ id, status });
  if (!p.success) return { error: "Choose Completed or Cancelled." };
  const done = await q(sql`update follow_ups set status = ${p.data.status}, closed_at = now(), closed_by = ${user.id}::uuid
    where id = ${p.data.id} and status = 'open' returning id`);
  revalidatePath("/affiliate/actions"); revalidatePath("/affiliate/products", "layout");
  if (done.length) return { ok: true, status: p.data.status };
  const [now] = await q(sql`select status from follow_ups where id = ${p.data.id}`);
  return now ? { ok: true, status: now.status as string, error: undefined } : { error: "Follow-up not found." };
}
