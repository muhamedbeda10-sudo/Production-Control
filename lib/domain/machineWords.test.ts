import { describe, expect, it } from "vitest";
import { noDayWords, planSays, queueAfter, speedWords, wentOf } from "./machineWords";

const q = (...of: string[]) => of.map((w) => ({ work: w.replace("*", ""), parts: "", byHand: w.endsWith("*") }));
const names = (x: { work: string }[]) => x.map((j) => j.work).join("");

describe("ADR 0153: a queue after a job was moved (R045)", () => {
  it("keeps what stands above the job's new place, and leaves the rest to the app", () => {
    expect(names(queueAfter(q("a", "b", "c", "d"), "c", 0))).toBe("c");
    expect(names(queueAfter(q("a", "b", "c", "d"), "a", 2))).toBe("bca");
  });
  it("keeps all that was arranged before", () => {
    expect(names(queueAfter(q("a*", "b*", "c", "d"), "d", 0))).toBe("dab");
    expect(names(queueAfter(q("a*", "b*", "c*", "d"), "a", 1))).toBe("bac");
  });
  it("stays inside the queue, and forgets a job that left it", () => {
    expect(names(queueAfter(q("a", "b"), "a", 9))).toBe("ba");
    expect(names(queueAfter(q("a*", "b"), "x", 0))).toBe("a");
  });
});

describe("the plan of the machines in words", () => {
  const speed = (perDay: number, days: number, byTarget = false) => ({ perDay, days, byTarget });
  it("says the day, the work and what is late", () => {
    expect(planSays("2027-01-03", 1, 2, 1)).toMatch(/has 2 jobs on 1 machine or station, 1 of them late$/);
    expect(planSays(null, 0, 0, 0)).toBe("Every day of this plan is approved");
  });
  it("says how far a speed can be trusted", () => {
    expect(speedWords({ kind: "machine", speed: { pcs: speed(562, 10), units: null } })).toBe("562 pcs a day");
    expect(speedWords({ kind: "machine", speed: { pcs: speed(91, 1), units: null } })).toBe("91 pcs a day, from 1 day only");
    expect(speedWords({ kind: "machine", speed: { pcs: null, units: null } })).toBe("Its speed is not known");
  });
  it("says why a job has no day", () => {
    expect(noDayWords({ noSpeed: true, unit: "units", line: "TR", stage: "Cutting" }, null)).toBe("No parts map, so no days");
    expect(noDayWords({ noSpeed: true, unit: "pcs", line: "MB", stage: "Bending" }, null)).toBe("Too few papers for its days");
  });
  it("calls a job done only when all of it was made", () => {
    expect([wentOf({ made: 5, amount: 5 }), wentOf({ made: 4, amount: 5 }), wentOf({ made: 0, amount: 5 })]).toEqual(["met", "short", "none"]);
  });
});
