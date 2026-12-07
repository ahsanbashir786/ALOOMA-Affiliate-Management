import { NextResponse } from "next/server";
import { can, getCurrentUser } from "@/lib/auth";
import { refreshParcels } from "@/lib/inventory/parcels";

export const runtime = "nodejs";
export const maxDuration = 90;

/** Asks TikTok and Shopee about the parcels of cancelled orders and customer returns (a batch of the newest ones). Reads only; the answers are kept for Stock Movement. */
export async function POST() {
  const user = await getCurrentUser();
  if (!user || user.readOnly || !can(user, "stock")) return NextResponse.json({ error: "Not allowed." }, { status: 403 });
  return NextResponse.json(await refreshParcels(60_000), { headers: { "cache-control": "no-store" } });
}
