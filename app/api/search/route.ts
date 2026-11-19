import { getCurrentUser, hiddenTabsOf } from "@/lib/server/auth";
import { canSeePath, seesAnyTracker } from "@/lib/domain/tabs";
import { searchRegistry } from "@/lib/server/globalSearch";
import { PRODUCT_LINES } from "@/lib/domain/lines";
import type { SearchAccess } from "@/lib/domain/globalSearch";

// The search that opens from anywhere (components/GlobalSearch.tsx) asks here
// for the orders and codes that hold what was typed. A read for any signed-in
// account — every one may trace an order — so it is a plain GET the browser
// can drop when the next letter is typed, not a server action waiting its
// turn behind a save. An order's customer goes out only to an account that
// sees the Plan Tracker or the Orders Registry, where it is shown; a material
// only from the screens the account sees (Material, Physical Material). `can`
// says which screens a result may open on for this account.

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const user = await getCurrentUser();
  if (!user) return Response.json({ error: "Sign in to search." }, { status: 401, headers: { "Cache-Control": "no-store" } });
  const hidden = hiddenTabsOf(user);
  const customers = seesAnyTracker(hidden) || canSeePath(hidden, "/orders");
  const can: SearchAccess = {
    tracker: PRODUCT_LINES.filter((line) => canSeePath(hidden, "/tracker", line)),
    material: canSeePath(hidden, "/material"),
    physical: canSeePath(hidden, "/physical"),
  };
  const found = await searchRegistry(new URL(request.url).searchParams.get("q") ?? "", { customers, material: can.material, physical: can.physical });
  return Response.json({ ...found, can }, { headers: { "Cache-Control": "no-store" } });
}
