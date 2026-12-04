import { describe, expect, it } from "vitest";
import { actionCard, actionExpiry, actionsReport, actionStatus } from "./aiActions";

const row = { id: 3, tool: "propose_build_plan", toolUseId: "t1", title: "Build the week plan", summary: "Builds it.", risk: "low", status: "proposed", expiresAt: new Date("2026-12-04T22:00:00Z"), result: null, error: null, changes: [{ label: "Plan method", after: "By model" }, { label: 5 }, null] };

describe("an approval card", () => {
  it("is valid until the end of the factory day it was made on (Cairo)", () => {
    expect(actionExpiry("2026-12-04").toISOString()).toBe("2026-12-04T22:00:00.000Z");
  });
  it("reads as expired once its day is over, whatever the row still says", () => {
    expect(actionStatus(row, new Date("2026-12-04T21:59:00Z"))).toBe("proposed");
    expect(actionStatus(row, new Date("2026-12-04T22:00:00Z"))).toBe("expired");
    expect(actionStatus({ ...row, status: "executed" }, new Date("2026-12-05T10:00:00Z"))).toBe("executed");
  });
  it("shows only well-formed change lines", () => {
    expect(actionCard(row, new Date("2026-12-04T10:00:00Z"))).toMatchObject({ id: 3, status: "proposed", changes: [{ label: "Plan method", after: "By model" }], expiresAtISO: "2026-12-04T22:00:00.000Z" });
  });
  it("tells the assistant each decision in one line, and nothing when there is none", () => {
    expect(actionsReport([])).toBeNull();
    const t = actionsReport([
      { id: 3, title: "Build the week plan", status: "executed", result: "Plan build R1 started.", error: null },
      { id: 4, title: "Accept W49", status: "rejected", result: null, error: null },
      { id: 5, title: "Accept W48", status: "stale", result: null, error: "The plan was built again." },
    ]);
    expect(t).toContain("#3 Build the week plan: approved and done — Plan build R1 started.");
    expect(t).toContain("#4 Accept W49: rejected by the person.");
    expect(t).toContain("#5 Accept W48: not run: the data it was made on changed (The plan was built again.)");
  });
});
