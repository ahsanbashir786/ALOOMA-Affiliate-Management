"use server";

import { revalidatePath } from "next/cache";
import * as z from "zod";
import { sql } from "drizzle-orm";
import { db } from "@/db";
import { mayEditContacts, requirePermission } from "@/lib/auth";
import { normalisePhone } from "@/lib/whatsapp";

/** Save (or clear) a creator's WhatsApp number from the Affiliate Portal. Needs the right to edit contacts; read-only logins are refused. */
export async function setWhatsApp(username: string, phone: string): Promise<{ ok: true; phone: string | null } | { error: string }> {
  const user = await requirePermission("creators");
  if (!mayEditContacts(user)) return { error: "You don't have permission to edit WhatsApp numbers." };
  const u = z.string().trim().min(1).max(80).safeParse(username);
  if (!u.success) return { error: "Unknown creator." };
  const raw = phone.trim();
  const p = raw ? normalisePhone(raw) : null;
  if (raw && !p) return { error: "Enter the number with country code, e.g. 60123456789." };
  await db.execute(sql`insert into creators (username, phone, contact_edited, source, added_by, added_at) values (${u.data}, ${p}, true, 'manual', ${user.id}::uuid, now())
    on conflict (username) do update set phone = excluded.phone, contact_edited = true, updated_at = now()`);
  revalidatePath("/portal", "layout");
  return { ok: true, phone: p };
}
