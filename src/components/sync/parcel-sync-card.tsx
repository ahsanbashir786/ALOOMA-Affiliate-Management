import { UpdateParcels } from "@/components/inventory/update-parcels";
import { parcelSyncInfo } from "@/lib/inventory/parcels";
import { fmtInt } from "@/lib/utils";

/** Stock Audit's return status (what TikTok and Shopee say about cancelled orders and returns): runs by itself, shown here with a manual button. */
export async function ParcelSyncCard({ canRun }: { canRun: boolean }) {
  const i = await parcelSyncInfo();
  const left = i.tiktok + i.shopee + i.returns;
  return (
    <div className="rounded-xl border border-line bg-surface px-5 py-4 text-[13px] text-ink-2" data-testid="parcel-sync">
      <p className="text-[15px] font-semibold text-ink">Stock Audit · Failed Delivery And Returns</p>
      <p className="mt-1">Asks TikTok and Shopee, by itself every 5 minutes, what happened to cancelled orders and customer returns: back with us, lost, or never shipped.</p>
      <p className="mt-1">{i.last ? `Last asked: ${new Date(i.last).toLocaleString("en-MY", { timeZone: "Asia/Kuala_Lumpur", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}.` : "Not asked yet."} {left > 0 ? `Still to ask: ${fmtInt(i.tiktok)} TikTok orders, ${fmtInt(i.shopee)} Shopee orders, ${fmtInt(i.returns)} Shopee returns.` : "Everything is up to date."}</p>
      {canRun && <UpdateParcels label="Update Now" />}
    </div>
  );
}
