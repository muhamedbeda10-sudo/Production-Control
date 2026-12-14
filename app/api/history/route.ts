import { getCurrentUser } from "@/lib/server/auth";
import { canSee, type Action } from "@/lib/domain/access";
import { auditSince, orderHistory, recordedHistory, rowHistory } from "@/lib/server/audit";
import { timed, withServerTiming } from "@/lib/server/timing";
import { partsMapRowLine } from "@/lib/server/partsMap";
import { userCan, whoOf } from "@/lib/server/access";

// A screen's History asks here for what the audit log holds on one order
// (?mo=) or one row (?table=&id=): who changed what, and when. It serves what
// the asking account's own screens show, no more:
//   - an order's history to an account that sees the Plan Tracker;
//   - a Daily log record's (or a return's) to one that sees the Daily log or
//     the Plan Tracker; an order's own row to one that sees the Plan Tracker
//     or the Orders Registry; a close-out log row's to one that sees the Close-out log; a recorded row's to one that
//     sees the Log, a Parts Map row's also to one that may change its line's maps (partsMap.edit);
//   - an order's customer only with the Plan Tracker or the Orders Registry,
//     and the Close-out log's rows only with the Close-out log.
// The accounts', roles' and settings' history is not served here.

export const dynamic = "force-dynamic";

const MAX_MO = 80;
const NO_STORE = { "Cache-Control": "no-store" };

export const GET = withServerTiming(async (request: Request) => {
  const user = await getCurrentUser();
  if (!user) return Response.json({ error: "Sign in to read the history." }, { status: 401, headers: NO_STORE });
  const { hidden } = whoOf(user);
  // the Plan Tracker here is the TR one, as it was (a line's own history by its line is #634's follow-up)
  const sees = (action: Action) => canSee(hidden, action, action === "tracker.read" ? "TR" : null);
  const access = { customers: sees("tracker.read") || sees("orders.read"), closeout: sees("closeout.read"), restore: user.isAdmin };
  const q = new URL(request.url).searchParams;
  const mo = (q.get("mo") ?? "").trim().slice(0, MAX_MO);
  const table = q.get("table") ?? "";
  // a day's attendance recordings (Shifts), or the plan orders' (Orders): H4
  const attDay = /^\d{4}-\d{2}-\d{2}$/.test(q.get("att") ?? "") ? q.get("att")! : "";
  const plans = q.get("plans") === "1";
  if (attDay || plans) {
    if (!(attDay ? sees("shifts.read") || sees("log.read") : sees("orders.read") || sees("tracker.read"))) return Response.json({ error: "This history belongs to a screen your account does not see." }, { status: 403, headers: NO_STORE });
    const [rows, since] = await timed("history", () => Promise.all([recordedHistory(attDay ? `Attendance ${attDay}` : "Plan ", access), auditSince()]));
    return Response.json({ rows, since }, { headers: NO_STORE });
  }
  const mapRowAllowed = async () => { const line = await partsMapRowLine(Number(q.get("id"))); return line !== null && userCan(user, "partsMap.edit", line); };
  const allowed = mo
    ? sees("tracker.read")
    : table === "CloseoutEntry" ? sees("closeout.read")
      : table === "MasterOrder" ? sees("tracker.read") || sees("orders.read")
        : table === "TrackRow" ? sees("log.read") || (await mapRowAllowed()) // a parts map line: whom may change its line's maps
          : sees("tracker.read"); // the old ledger tables (the Daily log is gone) are the Plan Tracker's history
  if (!allowed) return Response.json({ error: "This history belongs to a screen your account does not see." }, { status: 403, headers: NO_STORE });
  const [rows, since] = await timed("history", () => Promise.all([
    mo ? orderHistory(mo, access) : rowHistory(table, q.get("id") ?? "", access),
    auditSince(),
  ]));
  return Response.json({ rows, since }, { headers: NO_STORE });
});
