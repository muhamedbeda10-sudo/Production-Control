import { getCurrentUser } from "@/lib/server/auth";
import { can, canSee, type Action } from "@/lib/domain/access";
import { SETUP_TABLES, auditSince, orderHistory, recordedHistory, rowHistory } from "@/lib/server/audit";
import { timed, withServerTiming } from "@/lib/server/timing";
import { partsMapRowLine } from "@/lib/server/partsMap";
import { whoOf } from "@/lib/server/access";

// A screen's History asks here for what the audit log holds on one order
// (?mo=) or one row (?table=&id=): who changed what, and when. It serves what
// the asking account's own screens show, no more:
//   - an order's history to an account that sees the Plan Tracker;
//   - a Daily log record's (or a return's) to one that sees the Daily log or
//     the Plan Tracker; an order's own row to one that sees the Plan Tracker
//     or the Orders Registry; a close-out log row's to one that sees the Close-out log; a recorded row's to one that
//     sees the Log, a Parts Map row's also to one that may change its line's maps (partsMap.edit); a row of Setup's
//     tables to one that reads them (planLibrary.read);
//   - an order's customer only with the Plan Tracker or the Orders Registry,
//     and the Close-out log's rows only with the Close-out log.
// The accounts' and roles' history is not served here.

export const dynamic = "force-dynamic";

const MAX_MO = 80;
const NO_STORE = { "Cache-Control": "no-store" };

export const GET = withServerTiming(async (request: Request) => {
  const user = await getCurrentUser();
  if (!user) return Response.json({ error: "Sign in to read the history." }, { status: 401, headers: NO_STORE });
  const who = whoOf(user), sees = (action: Action) => canSee(who.hidden, action);
  // the Plan Tracker here is the TR one, as it was (an order's history by its own line: a follow-up of #634)
  const seesTr = canSee(who.hidden, "tracker.read", "TR");
  const access = { customers: seesTr, closeout: sees("closeout.read"), restore: user.isAdmin };
  const q = new URL(request.url).searchParams;
  const mo = (q.get("mo") ?? "").trim().slice(0, MAX_MO);
  const table = q.get("table") ?? "";
  // a day's attendance recordings (Shifts): H4 (the plan orders' left with the Orders screen, 15-12: Change history keeps them)
  const attDay = /^\d{4}-\d{2}-\d{2}$/.test(q.get("att") ?? "") ? q.get("att")! : "";
  if (attDay) {
    if (!(sees("shifts.read") || sees("log.read"))) return Response.json({ error: "This history belongs to a screen your account does not see." }, { status: 403, headers: NO_STORE });
    const [rows, since] = await timed("history", () => Promise.all([recordedHistory(`Attendance ${attDay}`, access), auditSince()]));
    return Response.json({ rows, since }, { headers: NO_STORE });
  }
  const mapRowAllowed = async () => { const line = await partsMapRowLine(Number(q.get("id"))); return line !== null && can(who, "partsMap.edit", line); };
  const allowed = mo
    ? seesTr
    : table === "CloseoutEntry" ? sees("closeout.read")
      : table === "MasterOrder" ? seesTr
        : table === "TrackRow" ? sees("log.read") || (await mapRowAllowed()) // a parts map line: whom may change its line's maps
          : table === "MachineDowntime" ? sees("shifts.read") || sees("log.read") // a machine stop's changes (#1003)
          : SETUP_TABLES.includes(table) ? can(who, "planLibrary.read") // a row of Setup, to whom reads Setup's tables
          : seesTr; // the old ledger tables (the Daily log is gone) are the Plan Tracker's history
  if (!allowed) return Response.json({ error: "This history belongs to a screen your account does not see." }, { status: 403, headers: NO_STORE });
  const [rows, since] = await timed("history", () => Promise.all([
    mo ? orderHistory(mo, access) : rowHistory(table, q.get("id") ?? "", access),
    auditSince(),
  ]));
  return Response.json({ rows, since }, { headers: NO_STORE });
});
