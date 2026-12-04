import "server-only";
import { sql } from "drizzle-orm";
import { rows } from "@/lib/sql";
import { ensureAffLines } from "@/lib/creators/aff-lines";
import { PK_LISTING, TL } from "@/lib/creators/sql";
import { productName } from "@/lib/products/catalog";
import { loadCoverage } from "@/lib/products/after-contact";
import { addDaysISO, dayKL, todayKL } from "@/lib/time";

/**
 * Per staff member on the Team screen.
 *  - Current workload (as of now, by OWNER): open follow-ups overdue, and due today.
 *  - Completed in the selected dates: follow-ups COMPLETED by that person (closed_by) on a Malaysia day in range. Cancelled ones never count.
 *  - After contact (synced data, Prompt 7 rules): each new video tagged with the product goes to the MOST RECENT contact (by anyone) on that creator
 *    and product made before it was posted — chosen from the whole contact history, THEN the report keeps the ones whose contact day is in the
 *    selected dates. A video, and each order line of it, therefore belongs to exactly one contact and one person. A video posted the same
 *    Malaysia day as a contact, but not after it, is uncertain: listed, never counted. Orders/sales: valid lines of that product on that video.
 *  - Awaiting sync: the contact day is later than the day our synced videos and orders both reach.
 */
export type TeamVideo = { id: string; url: string; postedAt: string; postedDay: string; orders: number; sales: number; uncertain: boolean };
export type TeamContact = { contactId: number; creator: string; pk: string; productName: string; at: string; day: string; channel: string; awaiting: boolean; videos: TeamVideo[] };
export type TeamTask = { id: number; creator: string; pk: string; productName: string; kind: string; on: string };
export type StaffRow = {
  id: string; name: string; overdue: number; dueToday: number; completed: number;
  videos: number; orders: number; sales: number; contacts: number; awaiting: number;
  evidence: TeamContact[]; overdueTasks: TeamTask[]; dueTodayTasks: TeamTask[]; completedTasks: TeamTask[];
};
export type TeamProgress = { range: { start: string; end: string }; today: string; checkedThrough: string | null; rows: StaffRow[] };

type C = { cid: number; u: string; p: string; ms: number; by: string | null; channel: string };

export async function loadTeamProgress(range?: { start: string; end: string }): Promise<TeamProgress> {
  await ensureAffLines();
  const today = todayKL();
  const end = range?.end ?? today, start = range?.start ?? addDaysISO(end, -27);
  const cov = await loadCoverage();

  const people = await rows<{ id: string; name: string }>(sql`
    select u.id::text, u.name from users u join roles r on r.id = u.role_id where (u.active and not r.read_only)
      or u.id in (select owner_id from follow_ups where owner_id is not null) or u.id in (select closed_by from follow_ups where closed_by is not null) or u.id in (select contacted_by from follow_up_contacts where contacted_by is not null)
    order by u.name`);
  const rowsBy = new Map<string, StaffRow>(people.map((p) => [p.id, { id: p.id, name: p.name, overdue: 0, dueToday: 0, completed: 0, videos: 0, orders: 0, sales: 0, contacts: 0, awaiting: 0, evidence: [], overdueTasks: [], dueTodayTasks: [], completedTasks: [] }]));

  // Workload by owner; completions by the person who closed them.
  const task = (x: { id: number; username: string; product_key: string; kind: string; on: string }): TeamTask => ({ id: x.id, creator: x.username, pk: x.product_key, productName: productName(x.product_key), kind: x.kind, on: x.on });
  const open = await rows<{ id: number; owner: string; username: string; product_key: string; kind: string; on: string }>(sql`
    select id, owner_id::text as owner, username, product_key, kind, to_char(due_on, 'YYYY-MM-DD') as on from follow_ups
    where status = 'open' and owner_id is not null and due_on <= ${today}::date order by due_on, id`);
  for (const x of open) { const r = rowsBy.get(x.owner); if (!r) continue; if (x.on < today) { r.overdue++; r.overdueTasks.push(task(x)); } else { r.dueToday++; r.dueTodayTasks.push(task(x)); } }
  const done = await rows<{ id: number; by: string; username: string; product_key: string; kind: string; on: string }>(sql`
    select id, closed_by::text as by, username, product_key, kind, to_char(closed_at at time zone 'Asia/Kuala_Lumpur', 'YYYY-MM-DD') as on from follow_ups
    where status = 'completed' and closed_by is not null and (closed_at at time zone 'Asia/Kuala_Lumpur')::date between ${start}::date and ${end}::date order by closed_at desc, id desc`);
  for (const x of done) { const r = rowsBy.get(x.by); if (!r) continue; r.completed++; r.completedTasks.push(task(x)); }

  // The whole contact history (never limited by the report's dates), one entry per contact and product it covered.
  const contacts = await rows<C>(sql`
    select distinct k.id as cid, f.username as u, f.product_key as p, (extract(epoch from k.contacted_at) * 1000)::float8 as ms, k.contacted_by::text as by, k.channel
    from follow_up_contacts k join follow_ups f on f.closed_contact_id = k.id
    where k.undone_at is null`);
  const result = new Map<string, TeamContact>(); // contact id|product → evidence
  const videosOf = new Map<string, { id: string; ms: number }[]>();
  if (contacts.length) {
    const pairs = new Map<string, { u: string; p: string; t: number }>();
    for (const c of contacts) { const k = `${c.u}|${c.p}`; const e = pairs.get(k); if (!e || c.ms < e.t) pairs.set(k, { u: c.u, p: c.p, t: c.ms }); }
    const vids = await rows<{ id: string; u: string; p: string; ms: number }>(sql`
      select v.video_id as id, x.u, x.p, (extract(epoch from v.posted_at) * 1000)::float8 as ms
      from jsonb_to_recordset(${JSON.stringify([...pairs.values()])}::jsonb) as x(u text, p text, t float8)
      join tt_videos v on v.creator = x.u and v.posted_at is not null and v.posted_at >= to_timestamp((x.t - 86400000) / 1000.0)
      where exists (select 1 from jsonb_array_elements(coalesce(v.products, '[]'::jsonb)) q where ${sql.raw(PK_LISTING("q->>'id'"))} = x.p)
      group by v.video_id, x.u, x.p, v.posted_at`);
    for (const v of vids) { const k = `${v.u}|${v.p}`; videosOf.set(k, [...(videosOf.get(k) ?? []), { id: v.id, ms: v.ms }]); }
  }
  // Attribute every video to ONE contact.
  const owner = new Map<string, { v: { id: string; ms: number }; c: C; uncertain: boolean }>(); // `${u}|${p}|${video}`
  for (const [k, vs] of videosOf) {
    const mine = contacts.filter((c) => `${c.u}|${c.p}` === k).sort((a, b) => a.ms - b.ms || a.cid - b.cid);
    for (const v of vs) {
      const before = mine.filter((c) => c.ms < v.ms);
      const sameDayLater = mine.find((c) => c.ms >= v.ms && dayKL(new Date(c.ms)) === dayKL(new Date(v.ms)));
      if (sameDayLater) owner.set(`${k}|${v.id}`, { v, c: sameDayLater, uncertain: true });
      else if (before.length) owner.set(`${k}|${v.id}`, { v, c: before[before.length - 1], uncertain: false });
    }
  }
  const keys = [...owner.entries()].map(([key, o]) => ({ v: o.v.id, p: key.split("|")[1] }));
  const lines = keys.length ? await rows<{ oid: string; vid: string; p: string; pay: number }>(sql`
    select tl.order_id as oid, tl.content_id as vid, tl.pk as p, tl.pay::float8 as pay
    from ${TL} join jsonb_to_recordset(${JSON.stringify(keys)}::jsonb) as x(v text, p text) on x.v = tl.content_id and x.p = tl.pk
    where tl.valid and upper(coalesce(tl.content_type, '')) like '%VIDEO%'`) : [];

  const evKey = (c: C) => `${c.cid}|${c.p}`;
  for (const c of contacts) {
    const day = dayKL(new Date(c.ms));
    if (day < start || day > end) continue; // the report's dates choose contacts; what followed is not cut off
    const r = c.by ? rowsBy.get(c.by) : undefined; if (!r) continue;
    result.set(evKey(c), { contactId: c.cid, creator: c.u, pk: c.p, productName: productName(c.p), at: new Date(c.ms).toISOString(), day, channel: c.channel, awaiting: !cov.through || cov.through < day, videos: [] });
  }
  for (const [key, o] of owner) {
    const ev = result.get(evKey(o.c)); if (!ev) continue;
    const mine = lines.filter((l) => l.vid === o.v.id && l.p === o.c.p);
    ev.videos.push({ id: o.v.id, url: `https://www.tiktok.com/@${encodeURIComponent(o.c.u)}/video/${o.v.id}`, postedAt: new Date(o.v.ms).toISOString(), postedDay: dayKL(new Date(o.v.ms)), orders: new Set(mine.map((l) => l.oid)).size, sales: mine.reduce((n, l) => n + l.pay, 0), uncertain: o.uncertain });
    void key;
  }
  for (const c of contacts) {
    const ev = result.get(evKey(c)); const r = c.by ? rowsBy.get(c.by) : undefined; if (!ev || !r) continue;
    ev.videos.sort((a, b) => a.postedAt.localeCompare(b.postedAt));
    r.evidence.push(ev); r.contacts++;
    if (ev.awaiting) { r.awaiting++; continue; }
    const sure = ev.videos.filter((v) => !v.uncertain);
    r.videos += sure.length;
    // orders: distinct per person; sales: every line once
    const ids = new Set(sure.map((v) => v.id));
    const ls = lines.filter((l) => ids.has(l.vid) && l.p === c.p);
    r.sales += ls.reduce((n, l) => n + l.pay, 0);
    (r as StaffRow & { _o?: Set<string> })._o = new Set([...((r as StaffRow & { _o?: Set<string> })._o ?? []), ...ls.map((l) => l.oid)]);
  }
  for (const r of rowsBy.values()) { const s = (r as StaffRow & { _o?: Set<string> })._o; r.orders = s?.size ?? 0; delete (r as StaffRow & { _o?: Set<string> })._o; r.evidence.sort((a, b) => b.at.localeCompare(a.at)); }
  return { range: { start, end }, today, checkedThrough: cov.through, rows: [...rowsBy.values()].filter((r) => r.overdue || r.dueToday || r.completed || r.contacts || people.find((p) => p.id === r.id)) };
}
