import { describe, expect, it } from "vitest";
import { matchesQuickStatus, missingAt, trackerDeptOf } from "./trackerFocus";

describe("the Plan Tracker's Status filter under the Departments picked (brief part 15)", () => {
  const weldingOnly = ["missing", missingAt("Welding"), "started"];
  it("a welding shortage is no cutting shortage: Cut + Missing parts leaves it out", () => {
    expect(matchesQuickStatus(weldingOnly, "missing", ["Cut"])).toBe(false);
    expect(matchesQuickStatus(weldingOnly, "missing", ["Cut", "Welding"])).toBe(true);
    expect(matchesQuickStatus(weldingOnly, "missing")).toBe(true);
  });
  it("the other quick statuses and the plain ones are not scoped by department", () => {
    expect(matchesQuickStatus(weldingOnly, "started", ["Cut"])).toBe(true);
    expect(matchesQuickStatus(weldingOnly, "delayed")).toBe(false);
    expect(matchesQuickStatus(undefined, "open", ["Cut"])).toBe(true);
    expect(matchesQuickStatus(undefined, "missing")).toBe(false);
  });
  it("maps each line's engine stages onto its tracker's departments", () => {
    expect(trackerDeptOf("TR", "Bending")).toBe("Cut");
    expect(trackerDeptOf("TR", "Shot Blasting")).toBe("ShotBlast");
    expect(trackerDeptOf("LV", "Cutting")).toBe("Punching");
    expect(trackerDeptOf("MB", "Spot Welding")).toBe("Bending");
    expect(trackerDeptOf("MB", "Delivery")).toBe("Delivered");
  });
});
