import { redirect } from "next/navigation";
import { getCurrentUser, guardTab } from "@/lib/server/auth";
import { factoryDayISO } from "@/lib/domain/dates";
import { getOpening } from "@/lib/server/productionDesk";
import { OpeningBalance } from "@/components/OpeningBalance";
import { PageHead } from "@/components/ui";

export const metadata = { title: "Opening balance — ATC" };
export const dynamic = "force-dynamic";

// Where every open order stood the day recording started, stage by stage —
// typed once, and the desk counts on top of it.
export default async function OpeningPage() {
  await guardTab("/handover");
  const me = await getCurrentUser();
  if (!me) redirect("/login");
  if (!me.isAdmin) {
    return (
      <>
        <PageHead title="Opening balance" sub="Where each open order stood when recording started" />
        <p className="text-sm text-muted">Only an admin sets the opening balance.</p>
      </>
    );
  }
  const rows = await getOpening();
  return (
    <div className="space-y-4">
      <PageHead title="Opening balance" sub="Where each open order stood when recording started — complete units per stage" />
      <OpeningBalance rows={rows} todayISO={factoryDayISO(new Date())} />
    </div>
  );
}
