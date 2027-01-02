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
  it("keeps an approved job put there by hand, behind the one put first; what is left of it can go first itself", () => {
    const jobs = [{ work: "a", parts: "", byHand: true, held: true }, { work: "b", parts: "", byHand: false, held: true }, ...q("c", "d")];
    expect(names(queueAfter(jobs, "d", 0))).toBe("da");
    expect(names(queueAfter(jobs, "d", 1))).toBe("acd");
    expect(names(queueAfter(jobs, "b", 0))).toBe("ba");
  });
  it("stays inside the queue, and forgets a job that left it", () => {
    expect(names(queueAfter(q("a", "b"), "a", 9))).toBe("ba");
    expect(names(queueAfter(q("a*", "b"), "x", 0))).toBe("a");
  });
});

describe("the plan of the machines in words", () => {
  const speed = (perDay: number, days: number, byTarget = false) => ({ perDay, days, byTarget });
  it("says the day, the work and what is late", () => {
    expect(planSays("2027-01-03", 1, 2, 1)).toMatch(/has 2 jobs on 1 machine or station, 1 late$/);
    expect([planSays("2027-01-03", 1, 1, 1, "L1"), planSays("2027-01-03", 0, 0, 0, "L1"), planSays("2027-01-03", 0, 0, 0, undefined, true)].map((w) => w.replace(/3 Jan( 2027)?/, "D"))).toEqual(["D has 1 job on L1, late", "L1 has nothing to start on D", "No job here on D"]);
    expect(planSays(null, 0, 0, 0)).toBe("Every day of this plan is approved");
  });
  it("says how far a speed can be trusted", () => {
    expect(speedWords({ kind: "machine", speed: { pcs: speed(562, 10), units: null } })).toBe("562 pcs a day");
    expect(speedWords({ kind: "machine", speed: { pcs: speed(91, 1), units: null } })).toBe("91 pcs a day, from 1 day only");
    expect(speedWords({ kind: "machine", speed: { pcs: null, units: null } })).toBe("Its speed is not known");
  });
  it("says why a job has no day", () => {
    expect(noDayWords({ noSpeed: true, unit: "units", line: "TR", stage: "Cutting" }, null)).toBe("No parts map");
    expect(noDayWords({ noSpeed: true, unit: "pcs", line: "MB", stage: "Bending" }, null)).toBe("Few papers");
  });
  it("calls a job done only when all of it was made", () => {
    expect([[5, false], [4, false], [0, false], [4, true], [5, true]].map(([made, waits]) => wentOf({ made: Number(made), amount: 5, waits: !!waits }))).toEqual(["met", "short", "none", "waits", "met"]);
  });
});
