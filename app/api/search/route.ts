import { getCurrentUser } from "@/lib/server/auth";
import { whoOf } from "@/lib/server/access";
import { canSee } from "@/lib/domain/access";
import { searchOrders } from "@/lib/server/globalSearch";
import { PRODUCT_LINES } from "@/lib/domain/lines";
import type { SearchAccess } from "@/lib/domain/globalSearch";
import { timed, withServerTiming } from "@/lib/server/timing";

// The search that opens from anywhere (components/GlobalSearch.tsx) asks here
// for the orders and codes that hold what was typed. A read for any signed-in
// account — a result opens only on the screens the account sees — so it is a plain GET the browser
// can drop when the next letter is typed, not a server action waiting its
// turn behind a save. An order's customer goes out only to an account that
// sees the Plan Tracker or the Orders Registry, where it is shown. `can`
// says which screens a result may open on for this account.

export const dynamic = "force-dynamic";

export const GET = withServerTiming(async (request: Request) => {
  const user = await getCurrentUser();
  if (!user) return Response.json({ error: "Sign in to search." }, { status: 401, headers: { "Cache-Control": "no-store" } });
  const { hidden } = whoOf(user);
  const customers = canSee(hidden, "tracker.read") || canSee(hidden, "orders.read");
  const can: SearchAccess = {
    tracker: PRODUCT_LINES.filter((line) => canSee(hidden, "tracker.read", line)),
    trace: canSee(hidden, "trace.read"),
  };
  const found = await timed("search", () => searchOrders(new URL(request.url).searchParams.get("q") ?? "", { customers }));
  return Response.json({ ...found, can }, { headers: { "Cache-Control": "no-store" } });
});
