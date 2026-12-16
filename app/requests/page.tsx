import { getCurrentUser, guardTab } from "@/lib/server/auth";
import { userCan } from "@/lib/server/access";
import { requestsView } from "@/lib/server/requests";
import { PageHead } from "@/components/ui";
import { RequestsView } from "@/components/RequestsView";
import { factoryDayISO } from "@/lib/domain/dates";
import { timed } from "@/lib/server/timing";

export const metadata = { title: "Requests — ATC" };
export const dynamic = "force-dynamic";

// Requests (#998, Beda 16-12): what management asks of Beda (emails, messages), one row each, the orders each names with
// their state now, and a draft reply written from the figures. Claude adds them through the API; here they are followed
// and changed (status, due, answer).
export default async function RequestsPage() {
  await guardTab("/requests");
  const user = await getCurrentUser();
  const view = await timed("requests", () => requestsView());
  return (
    <div className="space-y-3">
      <PageHead title="Requests" sub="What management asks of you: each request, its orders now and a draft reply" />
      <RequestsView rows={view.rows} asOf={view.asOf} today={factoryDayISO(new Date())} canEdit={!!user && userCan(user, "requests.edit")} />
    </div>
  );
}
