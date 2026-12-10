import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { ENG, type TrackInputs } from "./engine";
import { dashMonths, dashView, delayedCount } from "./dashboard";

const inp = JSON.parse(gunzipSync(readFileSync(new URL("../../tests/fixtures/tracking/inputs-2026-12-09.json.gz", import.meta.url))).toString("utf8")) as TrackInputs;
const out = ENG.computeAll({ ...inp, rd: 46364, shift: "Shift: Day + Night" }); // Tue 08-12, the audit's report day
const sort = ENG.monthsSort as (l: string[]) => string[];

describe("Dashboard figures (the sheet Dashboard's numbers)", () => {
  it("all MOs: the plan status tiles the sheet shows", () => {
    const v = dashView(out, null);
    expect(v.lines[0]).toMatchObject({ key: "TX", planned: 1359, done: 796, remaining: 563, delayed: 29, mos: 136, open: 72, finished: 64, inProgress: 43, target: 23 });
    expect(v.delayed).toHaveLength(29);
    expect(v.delayed[0]).toMatchObject({ mo: "PF01/MO/48034-001", line: "TX", daysLate: 31 });
    expect(v.day).toMatchObject({ machines: 16, present: 170 });
  });
  it("a plan month: only its MOs (December = 614 / 107 / 507 / 34% (D221) / 20 delayed)", () => {
    expect(dashMonths(out, sort)).toEqual(["Dec-2026", "Nov-2026"]);
    const tx = dashView(out, "Dec-2026").lines[0];
    expect(tx).toMatchObject({ planned: 614, done: 107, remaining: 507, delayed: 20 });
    expect(Math.round(tx.achievement! * 100)).toBe(34); // D221: every stage counted (30 % at the finishing stage only)
  });
  it("the Delayed heading counts every delayed MO, not the listed ones (#274)", () => {
    const { day, months } = out.result.dashboard;
    expect(delayedCount(dashView(out, null))).toBe(day.delayed.count);
    for (const m of dashMonths(out, sort)) expect(delayedCount(dashView(out, m))).toBe(months[m].delayed.count);
    // above the list's cap the heading keeps the full count
    const v = dashView(out, null);
    expect(delayedCount({ lines: v.lines.map((l) => ({ ...l, delayed: l.delayed + 40 })) })).toBe(day.delayed.count + 120);
  });
});
