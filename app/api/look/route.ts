import { lookAsk } from "@/lib/domain/look";
import { canSee, linesFor } from "@/lib/domain/access";
import { userCan, whoOf } from "@/lib/server/access";
import { getCurrentUser } from "@/lib/server/auth";
import { look } from "@/lib/server/look";
import { pageDay } from "@/lib/server/pageDay";
import { timed, withServerTiming } from "@/lib/server/timing";

// What stands behind a thing on a page (#1355): the card that opens over an order, a recorded row, a machine or a figure
// asks here once the hand rests. A plain GET, so the browser drops it when the hand moves on; each kind is given by the
// rights of the page it is read from, and nothing is said of what the person may not see.

export const dynamic = "force-dynamic";
const head = { headers: { "Cache-Control": "no-store" } };

export const GET = withServerTiming(async (request: Request) => {
  const user = await getCurrentUser();
  if (!user) return Response.json({ error: "Sign in first." }, { status: 401, ...head });
  const ask = lookAsk(new URL(request.url).searchParams), who = whoOf(user);
  if (!ask) return Response.json({ error: "Nothing the app knows is asked for." }, { status: 400, ...head });
  const { day } = await pageDay({ day: ask.day }), orders = linesFor(who, "tracker.read");
  const glance = await timed("look", () => look({ ...ask, day }, { orders, plans: orders, trace: canSee(who.hidden, "trace.read"), records: userCan(user, "log.read"), floor: canSee(who.hidden, "shifts.read") }));
  return Response.json({ glance }, head);
});
