import type { User } from "@prisma/client";
import { PRODUCT_LINES, resolveLine } from "@/lib/domain/lines";
import { thingOf } from "@/lib/domain/panel";
import { userCan } from "@/lib/server/access";
import { getCurrentUser } from "@/lib/server/auth";
import { pageDay } from "@/lib/server/pageDay";
import { figurePanel, rowsPanel } from "@/lib/server/panel/figure";
import { machinePanel } from "@/lib/server/panel/machine";
import { orderDays, orderFinish, orderPanel } from "@/lib/server/panel/order";
import { stationPanel, typePanel } from "@/lib/server/panel/station";
import { timed, withServerTiming } from "@/lib/server/timing";

// What the side panel shows of the thing an address leads to (ADR 0145, #1349): one read a kind, each with the rights of
// the page that address opens. A plain read, so the browser can drop it when another thing is pressed meanwhile.

export const dynamic = "force-dynamic";
const say = (error: string, status: number) => Response.json({ error }, { status, headers: { "Cache-Control": "no-store" } });

async function read(to: URL, part: string | null, user: User) {
  const q = to.searchParams, kind = thingOf(to.pathname + to.search)!.kind;
  const d = await pageDay({ day: q.get("day") || q.get("to") || undefined, shift: q.get("shift") ?? undefined });
  const lines = PRODUCT_LINES.filter((l) => userCan(user, "tracker.read", l));
  switch (kind) {
    case "order":
      if (!userCan(user, "trace.read")) return "closed";
      return part === "finish" ? { finish: await orderFinish(q, d) } : part === "days" ? orderDays(q, d) : orderPanel(q, d, user);
    case "station": return lines.includes(resolveLine(q.get("line"))) ? stationPanel(q, d) : "closed";
    case "type": return lines.includes(resolveLine(q.get("type")?.split("|")[0])) ? typePanel(q, d) : "closed";
    case "figure": return userCan(user, "report.read") ? figurePanel(q, d, userCan(user, "log.read")) : "closed";
    case "rows": return userCan(user, "log.read") ? rowsPanel(q, d) : "closed";
    case "machine": return userCan(user, "log.read") ? machinePanel(q, d, { lines, floor: userCan(user, "shifts.read") }) : "closed";
  }
}

export const GET = withServerTiming(async (request: Request) => {
  const user = await getCurrentUser();
  if (!user) return say("Sign in again to open this.", 401);
  const q = new URL(request.url).searchParams, href = q.get("to") ?? "";
  if (!thingOf(href) || href.includes("%00") || href.includes("\0")) return say("This has no panel.", 404);
  const found = await timed("panel", () => read(new URL(href, "http://app"), q.get("part"), user));
  if (found === "closed") return say("Your account does not open this.", 403);
  return found ? Response.json(found, { headers: { "Cache-Control": "no-store" } }) : say("Nothing is recorded under this name on this day.", 404);
});
