import { getCurrentUser, hiddenTabsOf } from "@/lib/server/auth";
import { canSeePath } from "@/lib/domain/tabs";
import { floorHistoryScope, floorPagePath } from "@/lib/domain/floorHistory";
import { LINE_PARAM } from "@/lib/domain/lines";
import { getFloorHistory } from "@/lib/server/floorHistory";

// A Floor line's History asks here for the records its department made on
// it (?line=&dept=&item=&mo=…): who typed each, when, how many, for which
// day and shift. It serves what the asking account's own Floor page shows:
// a department's records go to an account that sees that department's page.

export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "no-store" };

export async function GET(request: Request) {
  const user = await getCurrentUser();
  if (!user) return Response.json({ error: "Sign in to read the history." }, { status: 401, headers: NO_STORE });
  const q = new URL(request.url).searchParams;
  const scope = floorHistoryScope({ line: q.get(LINE_PARAM), dept: q.get("dept"), item: q.get("item"), mos: q.getAll("mo") });
  const page = scope && floorPagePath(scope);
  if (!scope || !page) return Response.json({ error: "This is not a line of a Floor page." }, { status: 400, headers: NO_STORE });
  if (!canSeePath(hiddenTabsOf(user), page, scope.line)) {
    return Response.json({ error: "This history belongs to a Floor page your account does not see." }, { status: 403, headers: NO_STORE });
  }
  return Response.json(await getFloorHistory(scope), { headers: NO_STORE });
}
