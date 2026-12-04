"use server";

import { revalidatePath } from "next/cache";
import * as z from "zod";
import { sql } from "drizzle-orm";
import { db } from "@/db";
import { requirePermission } from "@/lib/auth";
import { isProductKey, productName } from "@/lib/products/catalog";
import { addDaysISO, fmtDayLabel, todayKL } from "@/lib/time";
import { OPP_KINDS, sameKey } from "@/lib/follow-up-kinds";

const q = async (s: ReturnType<typeof sql>) => (await db.execute(s)) as unknown as Record<string, unknown>[];
const Day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const Input = z.object({
  kind: z.enum(OPP_KINDS),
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

const CHANNELS = { whatsapp: "WhatsApp", tiktok: "TikTok" } as const;
const Contact = z.object({
  /** One random key per opened form: saving the same form twice records one contact. */
  requestKey: z.string().regex(/^[A-Za-z0-9_-]{16,64}$/, "Reload the page and try again."),
  askIds: z.array(z.number().int().positive()).min(1, "Choose at least one ask.").max(20),
  channel: z.enum(["whatsapp", "tiktok"]),
  note: z.string().trim().max(500, "Keep the note under 500 characters.").optional(),
  /** For each ask: the day to check progress, or null for No further check. */
  checks: z.array(z.object({ askId: z.number().int().positive(), on: Day.nullable() })).max(20),
});
export type LogContactInput = z.input<typeof Contact>;
export type LogContactResult = { error?: string; existing?: boolean; contactId?: number; completed?: number[]; checks?: { id: number; askId: number; dueOn: string }[] };

/**
 * Records ONE contact the staff member already made (message sent by hand), and in the same step:
 *  - links it to the chosen asks of that creator and completes them,
 *  - schedules one linked Check progress task per ask (same product and owner) unless "No further check",
 *  - writes one "contacted" event so it shows in the creator's history.
 * Nothing is recorded by opening a chat link. A retry with the same requestKey returns the first result; asks that were
 * already closed are never recorded twice.
 */
export async function logContact(input: LogContactInput): Promise<LogContactResult> {
  const user = await requirePermission("creators");
  const p = Contact.safeParse(input);
  if (!p.success) return { error: p.error.issues[0]?.message ?? "Check the form." };
  const f = p.data;
  const ids = [...new Set(f.askIds)];
  const today = todayKL();
  const dates = new Map(f.checks.map((c) => [c.askId, c.on]));
  for (const id of ids) {
    if (!dates.has(id)) return { error: "Choose a check date or No further check for each ask." };
    const on = dates.get(id);
    if (on && (on < today || on > addDaysISO(today, 365))) return { error: "A check date cannot be in the past." };
  }
  const result = await db.transaction(async (tx) => {
    const run = async (s: ReturnType<typeof sql>) => (await tx.execute(s)) as unknown as Record<string, unknown>[];
    const again = async (): Promise<LogContactResult | null> => {
      const [c] = await run(sql`select id from follow_up_contacts where request_key = ${f.requestKey}`);
      if (!c) return null;
      const done = await run(sql`select id from follow_ups where closed_contact_id = ${c.id as number} order by id`);
      const chk = await run(sql`select id, parent_id, to_char(due_on, 'YYYY-MM-DD') as due from follow_ups where from_contact_id = ${c.id as number} order by id`);
      return { existing: true, contactId: Number(c.id), completed: done.map((x) => Number(x.id)), checks: chk.map((x) => ({ id: Number(x.id), askId: Number(x.parent_id), dueOn: x.due as string })) };
    };
    const first = await again(); if (first) return first;
    const asks = await run(sql`select id, username, product_key, ask, owner_id::text as owner, status, video_id, video_url, same_key from follow_ups where id in (${sql.join(ids.map((i) => sql`${i}`), sql`, `)}) for update`);
    const second = await again(); if (second) return second;
    if (asks.length !== ids.length) return { error: "A selected ask was not found." };
    if (new Set(asks.map((a) => a.username)).size !== 1) return { error: "Choose asks for one creator only." };
    if (asks.some((a) => a.status !== "open")) return { error: "One of these asks is already closed, so no contact was recorded again. Reload to see the latest." };
    const username = asks[0].username as string;
    if (asks.some((a) => dates.get(Number(a.id)) && !a.owner)) return { error: "Give the ask an owner first (Edit)." };
    const products = [...new Set(asks.map((a) => productName(a.product_key as string)))];
    const [ev] = await run(sql`insert into staff_events (username, kind, user_id, details) values (${username}, 'contacted', ${user.id}::uuid,
      ${JSON.stringify({ action: "Follow-up", product: products.join(" + "), channel: f.channel, followUpIds: ids, note: f.note || null })}::jsonb) returning id`);
    const [c] = await run(sql`insert into follow_up_contacts (request_key, event_id, username, channel, note, contacted_by) values (${f.requestKey}, ${ev.id as number}, ${username}, ${f.channel}, ${f.note || null}, ${user.id}::uuid) returning id`);
    const contactId = Number(c.id);
    await run(sql`update follow_ups set status = 'completed', closed_at = now(), closed_by = ${user.id}::uuid, closed_contact_id = ${contactId} where id in (${sql.join(ids.map((i) => sql`${i}`), sql`, `)}) and status = 'open'`);
    const checks: { id: number; askId: number; dueOn: string }[] = [];
    for (const a of asks) {
      const on = dates.get(Number(a.id));
      if (!on) continue;
      const short = (a.ask as string).length > 90 ? `${(a.ask as string).slice(0, 87)}…` : (a.ask as string);
      const [k] = await run(sql`insert into follow_ups (kind, username, product_key, same_key, ask, video_id, video_url, evidence, owner_id, due_on, created_by, parent_id, from_contact_id)
        values ('check_progress', ${username}, ${a.product_key as string}, ${`check_progress|${username.toLowerCase()}|${a.product_key}|${a.id}`}, ${`Check progress with @${username}: did they act on "${short}"?`},
          ${(a.video_id as string | null) ?? null}, ${(a.video_url as string | null) ?? null}, ${`Contacted via ${CHANNELS[f.channel]} on ${fmtDayLabel(today)}`}, ${a.owner as string}::uuid, ${on}::date, ${user.id}::uuid, ${Number(a.id)}, ${contactId})
        on conflict do nothing returning id`);
      if (k) checks.push({ id: Number(k.id), askId: Number(a.id), dueOn: on });
    }
    return { contactId, completed: ids, checks } as LogContactResult;
  });
  revalidatePath("/affiliate/actions"); revalidatePath("/affiliate/products", "layout"); revalidatePath("/creators", "layout");
  return result;
}

export type UndoContactResult = { ok: true; already?: boolean; reopened: number[]; removedChecks: number } | { error: string };

/**
 * Undo a logged contact (by contact id, or by the history event it created). Allowed only while nothing it created has been worked:
 *  - every Check Progress task it scheduled must still be open (untouched), and
 *  - re-opening an ask must not duplicate an equivalent ask that is open now.
 * If either fails, NOTHING is changed. Otherwise the asks return to open, its checks are removed, and the contact leaves the history
 * (kept as undone, with who and when) and After contact.
 */
export async function undoContact(input: { contactId?: number; eventId?: number }): Promise<UndoContactResult> {
  const user = await requirePermission("creators");
  const p = z.object({ contactId: z.number().int().positive().optional(), eventId: z.number().int().positive().optional() }).refine((v) => v.contactId || v.eventId).safeParse(input);
  if (!p.success) return { error: "Nothing to undo." };
  const result = await db.transaction(async (tx) => {
    const run = async (s: ReturnType<typeof sql>) => (await tx.execute(s)) as unknown as Record<string, unknown>[];
    const [c] = p.data.contactId
      ? await run(sql`select id, event_id, undone_at from follow_up_contacts where id = ${p.data.contactId} for update`)
      : await run(sql`select id, event_id, undone_at from follow_up_contacts where event_id = ${p.data.eventId!} for update`);
    if (!c) return { error: "That contact no longer exists." } as UndoContactResult;
    const cid = Number(c.id);
    if (c.undone_at) return { ok: true, already: true, reopened: [], removedChecks: 0 } as UndoContactResult;
    const asks = await run(sql`select id, same_key, product_key from follow_ups where closed_contact_id = ${cid} order by id for update`);
    const checks = await run(sql`select id, status from follow_ups where from_contact_id = ${cid} order by id for update`);
    const worked = checks.filter((k) => k.status !== "open");
    if (worked.length) return { error: `Cannot undo: ${worked.length === 1 ? "a check" : `${worked.length} checks`} from this contact ${worked.length === 1 ? "was" : "were"} already worked. Nothing was changed.` } as UndoContactResult;
    if (asks.length) {
      const dup = await run(sql`select id from follow_ups where status = 'open' and same_key in (${sql.join(asks.map((a) => sql`${a.same_key as string}`), sql`, `)}) and id not in (${sql.join(asks.map((a) => sql`${Number(a.id)}`), sql`, `)}) limit 1`);
      if (dup.length) return { error: "Cannot undo: an equivalent ask is open again, so restoring this one would duplicate it. Nothing was changed." } as UndoContactResult;
    }
    if (checks.length) await run(sql`delete from follow_ups where from_contact_id = ${cid} and status = 'open'`);
    if (asks.length) await run(sql`update follow_ups set status = 'open', closed_at = null, closed_by = null, closed_contact_id = null, updated_at = now(), updated_by = ${user.id}::uuid where closed_contact_id = ${cid}`);
    await run(sql`update follow_up_contacts set undone_at = now(), undone_by = ${user.id}::uuid where id = ${cid}`);
    if (c.event_id) await run(sql`update staff_events set reverted_at = now(), reverted_by = ${user.id}::uuid where id = ${c.event_id as number} and reverted_at is null`);
    return { ok: true, reopened: asks.map((a) => Number(a.id)), removedChecks: checks.length } as UndoContactResult;
  });
  revalidatePath("/affiliate/actions"); revalidatePath("/affiliate/products", "layout"); revalidatePath("/creators", "layout");
  return result;
}
