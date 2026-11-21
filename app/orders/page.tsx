import { redirect } from "next/navigation";
import { getCurrentUser, guardTab } from "@/lib/server/auth";
import { prisma } from "@/lib/db";
import { orderRowOf } from "@/lib/domain/registryView";
import { PageHead } from "@/components/ui";
import Link from "next/link";
import { FileUp } from "lucide-react";
import { OrdersTable } from "@/components/OrdersTable";
import { LineSwitch } from "@/components/LineSwitch";
import { RememberLastVisit } from "@/components/RememberLastVisit";
import { getActiveLine } from "@/lib/server/line";

export const dynamic = "force-dynamic";

export default async function OrdersPage() {
  await guardTab("/orders");
  // admin-only page: invisible in the nav for others, and a direct URL bounces
  const me = await getCurrentUser();
  if (!me?.isAdmin) redirect("/");

  // one product line at a time — the switch in the orders' bar decides which
  const line = await getActiveLine();
  const orders = await prisma.masterOrder.findMany({ where: { line }, orderBy: [{ createdAt: "desc" }, { mo: "asc" }] });
  const totalQty = orders.reduce((s, o) => s + o.planQty, 0);

  return (
    <div className="space-y-6">
      <RememberLastVisit storageKey="orders:last" keepLine />
      <PageHead
        title="Orders Registry"
        sub={`Monthly plan · ${orders.length} orders · ${totalQty} pcs planned`}
        actions={<Link href="/import" className="btn btn-secondary"><FileUp size={14} aria-hidden />Import a plan</Link>}
      />
      <div>
        <OrdersTable
          line={line}
          lineSwitch={<LineSwitch />}
          rows={orders.map(orderRowOf)}
        />
      </div>
    </div>
  );
}
