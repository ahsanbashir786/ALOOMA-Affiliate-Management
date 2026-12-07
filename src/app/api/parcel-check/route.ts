import { NextResponse } from "next/server";
import { can, getCurrentUser } from "@/lib/auth";
import { shopeeConnectionInfo } from "@/lib/shopee/client";
import { connectionInfo } from "@/lib/tiktok/client";
import { shopeeParcelCheck, tiktokParcelCheck } from "@/lib/parcel-check";

export const runtime = "nodejs";
export const maxDuration = 90;

/** Read-only: which failed-delivery, return and parcel (transit) status the platform answers with. Saves nothing. */
export async function POST(req: Request) {
  const user = await getCurrentUser();
  if (!user || user.readOnly || !can(user, "settings")) return NextResponse.json({ error: "Not allowed." }, { status: 403 });
  const src = new URL(req.url).searchParams.get("src");
  if (src === "shopee") {
    if (!(await shopeeConnectionInfo()).connected) return NextResponse.json({ error: "Shopee is not connected yet." }, { status: 409 });
    return NextResponse.json({ steps: await shopeeParcelCheck(), at: new Date().toISOString() }, { headers: { "cache-control": "no-store" } });
  }
  if (src === "tiktok") {
    if (!(await connectionInfo()).connected) return NextResponse.json({ error: "TikTok is not connected yet." }, { status: 409 });
    return NextResponse.json({ steps: await tiktokParcelCheck(), at: new Date().toISOString() }, { headers: { "cache-control": "no-store" } });
  }
  return NextResponse.json({ error: "Unknown source." }, { status: 400 });
}
