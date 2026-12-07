import type { Metadata } from "next";
import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { gate } from "@/lib/gate";
import { productName } from "@/lib/products/catalog";
import { PORTAL_PRODUCTS } from "@/lib/portal/product";
import { Card, PageHeader } from "@/components/ui/primitives";

export const metadata: Metadata = { title: "Affiliate Portal" };

export default async function PortalProductsPage() {
  const { denied } = await gate("aff_portal", "Affiliate Portal");
  if (denied) return denied;
  return (
    <div className="space-y-5">
      <PageHeader title="Product" />
      <Card>
        <ul>{PORTAL_PRODUCTS.map((k) => <li key={k} className="border-b border-line last:border-0"><Link href={`/portal/products/${k}`} className="flex items-center justify-between px-5 py-3.5 text-[14px] font-semibold text-ink hover:bg-surface-2/50" data-testid="pp-product-link">{productName(k)}<ChevronRight className="size-4 text-ink-3" /></Link></li>)}</ul>
      </Card>
    </div>
  );
}
