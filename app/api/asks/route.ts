import { lineParam } from "@/lib/domain/lines";
import { userCan } from "@/lib/server/access";
import { getCurrentUser } from "@/lib/server/auth";
import { askOpening } from "@/lib/server/deptAsks";
import { UserError, userMessage } from "@/lib/server/errors";

// What the form of a request opens on (#1345): what can be asked of the order, the day it proposes and what was asked
// for it and still waits.

export const dynamic = "force-dynamic";
const answer = (body: object, status = 200) => Response.json(body, { status, headers: { "Cache-Control": "no-store" } });

export async function GET(request: Request) {
  const user = await getCurrentUser(), q = new URL(request.url).searchParams, line = lineParam(q.get("line")), mo = (q.get("mo") ?? "").trim().slice(0, 80), month = (q.get("month") ?? "").trim().slice(0, 20);
  if (!user) return answer({ error: "Sign in again to ask." }, 401);
  if (!line || !mo || `${mo}${month}`.includes("\0")) return answer({ error: "Name the order." }, 400);
  if (!userCan(user, "orders.ask", line)) return answer({ error: "Your account does not ask the departments." }, 403);
  try { return answer(await askOpening(line, { mo, month })); }
  catch (e) { return answer({ error: userMessage(e, "read the order") }, e instanceof UserError ? 404 : 500); }
}
