import { deniedResponse, requireCan } from "@/lib/server/access";
import { macrosOf } from "@/lib/server/macros";
import { pageDay } from "@/lib/server/pageDay";
import { timed, withServerTiming } from "@/lib/server/timing";

// The signed-in person's macros and the recorded days their steps count from (#1367): read by the round menu once the
// page stands, and again after a change.

export const dynamic = "force-dynamic";
const head = { headers: { "Cache-Control": "no-store" } }, DAYS = 70;

export const GET = withServerTiming(async () => {
  const who = await requireCan("macros.keep");
  if (!who.ok) return deniedResponse(who);
  const [macros, d] = await timed("macros", () => Promise.all([macrosOf(who.user.id), pageDay({})]));
  return Response.json({ macros, newest: d.newest, days: d.days.slice(0, DAYS) }, head);
});
