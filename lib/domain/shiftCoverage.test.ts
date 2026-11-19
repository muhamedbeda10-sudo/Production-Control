import { describe, expect, it } from "vitest";
import { shiftCoverage } from "./shiftCoverage";
import type { RosterDept } from "./shifts";

const set = (...d: RosterDept[]) => new Set<RosterDept>(d);

describe("shiftCoverage", () => {
  // 2026-11-06 is a Friday
  const base = { todayISO: "2026-11-07", days: 4, expected: ["Welding", "Painting"] as RosterDept[], holidays: new Set<string>() };

  it("lists the last days oldest first, today last", () => {
    const r = shiftCoverage({ ...base, recordedByDay: new Map() });
    expect(r.map((d) => d.dateISO)).toEqual(["2026-11-04", "2026-11-05", "2026-11-06", "2026-11-07"]);
  });

  it("is complete when every expected department recorded, partial when some, none when none", () => {
    const r = shiftCoverage({
      ...base,
      recordedByDay: new Map([
        ["2026-11-04", set("Welding", "Painting")],
        ["2026-11-05", set("Painting")],
      ]),
    });
    expect(r[0]).toMatchObject({ state: "complete", missing: [] });
    expect(r[1]).toMatchObject({ state: "partial", recorded: ["Painting"], missing: ["Welding"] });
    expect(r[3]).toMatchObject({ state: "none", missing: ["Welding", "Painting"] });
  });

  it("a Friday or a holiday with nothing recorded is off, not missing", () => {
    const r = shiftCoverage({ ...base, holidays: new Set(["2026-11-05"]), recordedByDay: new Map() });
    expect(r[1].state).toBe("off");
    expect(r[2].state).toBe("off");
  });

  it("a day off that someone worked is judged like any other day", () => {
    const r = shiftCoverage({ ...base, recordedByDay: new Map([["2026-11-06", set("Welding")]]) });
    expect(r[2].state).toBe("partial");
  });

  it("ignores departments recorded outside the ones expected", () => {
    const r = shiftCoverage({ ...base, recordedByDay: new Map([["2026-11-04", set("Punching")]]) });
    expect(r[0].state).toBe("none");
  });
});
