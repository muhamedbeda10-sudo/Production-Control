import { describe, expect, it, vi } from "vitest";
import { checkColours, checkTableView, progressTone, VIEW_TABLES, viewPickLabel, viewSettingsOf } from "@/lib/domain/viewSettings";

vi.mock("server-only", () => ({}));
import { COLS as SUMMARY } from "@/components/OrderSummaryTable";
import { PROD_COLS } from "@/components/RecordingLog";
import { RECORD_COLS } from "@/components/flow/RecordsView";
import { PAINTED_COLS, TO_LOG_COLS } from "@/components/flow/HandoverLists";
import { attCols } from "@/components/AttendanceLog";
import { COLS as MTR, RUN_COLS } from "@/components/MtrRowsView";
import { COLS as DQ, CHECK_COLS } from "@/components/DataQualityView";
import { SHEET as CLOSING } from "@/components/CloseoutClient";
import { COLS as WAITS } from "@/components/ClosingWaits";
import { COLS as STOPS } from "@/components/ShiftDowntime";
import { COLS as BOMS } from "@/components/ActiveBoms";
import { USER_COLS } from "@/app/admin/users/UsersManager";
import { GAP_COLS } from "@/components/PlanLibrary";
import { MAP_COLS } from "@/components/report/PartsMaps";
import { COLS as DELAYS } from "@/components/DelaysView";

// ADR 0115, #875: the catalogue names each table's columns as its sheet sorts and filters them.
const SHEETS: Record<keyof typeof VIEW_TABLES, object> = {
  "tracker.summary": SUMMARY, "log.production": PROD_COLS, "records.production": RECORD_COLS, "log.attendance": attCols(() => 0), "mtr.rows": MTR, "mtr.runs": RUN_COLS,
  "quality.issues": DQ, "quality.checks": CHECK_COLS, "closing.log": CLOSING, "closing.waiting": WAITS, "handover.painted": PAINTED_COLS, "handover.toLog": TO_LOG_COLS,
  stops: STOPS, "trace.boms": BOMS, users: USER_COLS, "library.gaps": GAP_COLS, "library.maps": MAP_COLS, delays: DELAYS,
};

describe("ADR 0115: the screens' looks are data", () => {
  it("the catalogue's columns are each table's sheet columns", () => {
    for (const [id, t] of Object.entries(VIEW_TABLES)) expect(Object.keys(t.cols).sort(), id).toEqual(Object.keys(SHEETS[id as keyof typeof SHEETS]).sort());
  });
  it("a table view takes only its own columns", () => {
    expect(checkTableView("tracker.summary", { sort: { col: "due", dir: "asc" }, filters: { status: ["Open"] }, views: [{ name: "Late", filters: { delivery: ["Delayed"] } }] }).ok).toBe(true);
    const bad = checkTableView("tracker.summary", { sort: { col: "nope", dir: "up" }, views: [{ name: "A" }, { name: "a" }] });
    expect(bad.ok).toBe(false);
    expect(checkTableView("nowhere", {}).ok).toBe(false);
  });
  it("a screen of several tables names each View pick by its table", () => {
    expect(viewPickLabel("tracker.summary")).toBe("View");
    expect(viewPickLabel("quality.checks")).toBe("View · Reconciliation");
    expect(viewPickLabel(undefined)).toBe("View");
  });
  it("colour limits: low under high; the tone by them", () => {
    expect(checkColours({ low: 0.6, high: 0.95 }).ok).toBe(true);
    expect(checkColours({ low: 1, high: 0.5 }).ok).toBe(false);
    expect([progressTone(0.4), progressTone(0.7), progressTone(1)]).toEqual(["bad", "warn", "ok"]);
    expect(progressTone(0.9, { low: 0.6, high: 0.9 })).toBe("ok");
  });
  it("a stored row the check refuses is left out", () => {
    const s = viewSettingsOf([{ key: "table:users", value: { sort: { col: "person", dir: "asc" } } }, { key: "table:users2", value: {} }, { key: "colours", value: { low: 2, high: 1 } }]);
    expect(Object.keys(s.tables)).toEqual(["users"]);
    expect(s.colours).toEqual({ low: 0.5, high: 1 });
  });
});
