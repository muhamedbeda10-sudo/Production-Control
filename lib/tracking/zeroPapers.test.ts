import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { ENG, type ExpectedPaper, type TrackInputs, type TrackOutput } from "./engine";
import { APP_ROW0 } from "./intake";
import { fromRows, toRows, type InputRow } from "./inputs";
import { isoOf } from "@/lib/domain/dates";
import { ZERO_NOTE, chipsAsExpected, noProductionIssue, noProductionOffers, noProductionRows, tickRefusal, zeroCells, zeroKeyOf, zeroMarks, zeroSubject } from "./zeroPapers";

// "No production" on Shifts (#269, FLOW-6): the tick's Zero Papers row, read by the engine's Paper gaps as a zero paper.
const inp = JSON.parse(gunzipSync(readFileSync(new URL("../../tests/fixtures/tracking/inputs-2026-12-09.json.gz", import.meta.url))).toString("utf8")) as TrackInputs;
const rd = ENG.logDays(inp)[0], day = isoOf(rd), WHOLE = "Shift: Day + Night";
const run = (i: TrackInputs): TrackOutput => ENG.computeAll({ ...i, rd, shift: WHOLE });
const slots = (out: TrackOutput, dept: string, shift: "day" | "night") =>
  out.result.papers.expected.filter((p) => p.listed && p.dept === dept).map((p) => `${p.line}:${p[shift].state}`);

// a TX department with nothing recorded on the day shift: the fixture's Shot Blasting day rows voided (blank in place)
const isShotDay = (r: readonly unknown[]) => r[0] === rd && r[1] === "Day" && r[2] === "Shot Blasting";
const noShot: TrackInputs = { ...inp, log: inp.log.map((r) => (isShotDay(r) ? r.map(() => "") : r)) };
const before = run(noShot);
const ticks = [zeroCells(day, "Day", "Shot Blasting"), zeroCells(day, "Day", "USS/MB Painting"), zeroCells(day, "Night", "Punching LV/MB")];
/** The inputs as the app stores them, the ticks as app rows after the sheet's (voided: unticked). */
const withTicks = (voided: boolean) => {
  const { meta, rows } = toRows(noShot);
  const zero: InputRow[] = ticks.map((cells, i) => ({ tab: "zero", rowNo: APP_ROW0 + i, cells, origin: "app", voidedAt: voided ? new Date() : null }));
  return fromRows(meta, [...rows, ...zero], noShot.settings);
};

describe("a ticked shift drops out of Paper gaps (through the engine)", () => {
  const after = run(withTicks(false));

  it("the three lines' papers were missing before the tick", () => {
    expect(inp.log.some(isShotDay)).toBe(true);
    expect(slots(before, "Shot Blasting", "day")).toEqual(["TX:missing"]);
    expect(slots(before, "USS/MB Painting", "day")).toEqual(["MB:received", "USS:missing"]);
    expect(slots(before, "Punching LV/MB", "night")).toContain("MB:missing");
  });

  it("TR, LV and MB: the ticked department's paper is a zero paper, on every line it has with no rows", () => {
    expect(slots(after, "Shot Blasting", "day")).toEqual(["TX:zero"]);
    expect(slots(after, "USS/MB Painting", "day")).toEqual(["MB:received", "USS:zero"]);
    expect(slots(after, "Punching LV/MB", "night").filter((s) => s.startsWith("MB:"))).toEqual(["MB:zero"]);
  });

  it("nothing else in the day's papers moves", () => {
    const key = (o: TrackOutput) => o.result.papers.expected.filter((p) => !["Shot Blasting", "USS/MB Painting", "Punching LV/MB"].includes(p.dept));
    expect(key(after)).toEqual(key(before));
    expect(after.result.dashboard).toEqual(before.result.dashboard);
  });

  it("the Shifts rows show the tick", () => {
    const day0 = noProductionRows(after.result.papers.expected, withTicks(false).zero, rd, "Day");
    expect(day0.find((r) => r.dept === "Shot Blasting")).toEqual({ dept: "Shot Blasting", lines: ["TR"], rows: 0, state: "zero", ticked: true, byLine: [], noLine: 0 });
    expect(day0.find((r) => r.dept === "USS/MB Painting")).toMatchObject({ lines: ["LV", "MB"], state: "received", ticked: true });
  });

  it("unticked (voided): the row reads blank and the paper is missing again", () => {
    const voided = withTicks(true);
    expect(voided.zero.slice(-3).every((c) => c.every((x) => x === ""))).toBe(true);
    const back = run(voided);
    expect(slots(back, "Shot Blasting", "day")).toEqual(["TX:missing"]);
    expect(back.result.papers.expected).toEqual(before.result.papers.expected);
    expect(noProductionRows(back.result.papers.expected, voided.zero, rd, "Day").find((r) => r.dept === "Shot Blasting")).toMatchObject({ state: "missing", ticked: false });
  });
});

describe("one line of a department alone (#1457)", () => {
  const mark = (dept: string, shift: "Day" | "Night", line: string) => {
    const { meta, rows } = toRows(noShot);
    return fromRows(meta, [...rows, { tab: "zero", rowNo: APP_ROW0, cells: zeroCells(day, shift, dept, line), origin: "app", voidedAt: null }], noShot.settings);
  };
  const offers = (out: TrackOutput, zero: TrackInputs["zero"], dept: string) => noProductionRows(out.result.papers.expected, zero, rd, "Day").filter((r) => r.dept === dept).flatMap(noProductionOffers).map((o) => [o.line, o.ticked, o.rows]);

  it("the panels' paper is closed beside the boxes' rows, no figure moves", () => {
    expect(offers(before, [], "USS/MB Painting")).toEqual([["LV", false, 0]]);
    const inputs = mark("USS/MB Painting", "Day", "USS"), out = run(inputs);
    expect(slots(out, "USS/MB Painting", "day")).toEqual(["MB:received", "USS:zero"]);
    expect(out.result.dashboard).toEqual(before.result.dashboard);
    expect(offers(out, inputs.zero, "USS/MB Painting")).toEqual([["LV", true, 0]]);
    expect(zeroMarks(inputs.zero, day)).toContainEqual({ who: "USS/MB Painting", shift: "Day", line: "LV" });
  });

  it("with nothing recorded the whole department is offered, and each line of it; a line said leaves the other to say, still missing", () => {
    const none = { state: "missing", rows: 0 } as const, off = { state: "notExpected", rows: 0 } as const;
    const exp = ["MB", "USS"].map((line): ExpectedPaper => ({ dept: "Welding USS/LV", line, listed: true, day: none, night: off }));
    expect(noProductionRows(exp, [], rd, "Day").flatMap(noProductionOffers).map((o) => o.line)).toEqual(["", "LV", "MB"]);
    const said = noProductionRows([exp[0], { ...exp[1], day: { state: "zero", rows: 0 } }], [zeroCells(day, "Day", "Welding USS/LV", "USS")], rd, "Day");
    expect(said[0]).toMatchObject({ state: "missing", ticked: false });
    expect(said.flatMap(noProductionOffers).map((o) => [o.line, o.ticked])).toEqual([["LV", true], ["MB", false]]);
  });
});

describe("the tick's cells and checks", () => {
  it("writes the engine's Zero Papers columns: date, shift, department, a blank line (the whole department), the note", () => {
    expect(zeroCells("2026-12-08", "Night", " Welding TX ")).toEqual([rd, "Night", "Welding TX", "", ZERO_NOTE]);
    expect(zeroKeyOf(zeroCells("2026-12-08", "Night", "Welding TX"))).toBe(zeroKeyOf([rd + 0.25, " night", "welding tx", ""]));
    expect(zeroKeyOf(zeroCells("2026-12-08", "Night", "Welding TX"))).not.toBe(zeroKeyOf([rd, "Night", "Welding TX", "TX"]));
    expect(zeroSubject(zeroCells("2026-12-08", "Day", "Fin Folding"))).toBe("No production 2026-12-08 Day Fin Folding");
  });

  it("refuses a bad day, shift or department, and a shift that has not started", () => {
    const now = { today: "2026-12-10", hhmm: "12:00" };
    expect(noProductionIssue({ date: "2026-13-01", shift: "Day", dept: "X" }, now)).toMatch(/day/);
    expect(noProductionIssue({ date: "2026-12-09", shift: "Evening", dept: "X" }, now)).toMatch(/shift/);
    expect(noProductionIssue({ date: "2026-12-09", shift: "Day", dept: " " }, now)).toMatch(/department/);
    expect(noProductionIssue({ date: "2026-12-10", shift: "Night", dept: "X" }, now)).toMatch(/has not started/);
    expect(noProductionIssue({ date: "2026-12-11", shift: "Day", dept: "X" }, now)).toMatch(/has not started/);
    expect(noProductionIssue({ date: "2026-12-10", shift: "Day", dept: "X" }, now)).toBeNull();
  });

  it("a department with production rows on the shift cannot be ticked; one not on the list neither", () => {
    const rows = noProductionRows(before.result.papers.expected, [], rd, "Day");
    const welding = rows.find((r) => r.dept === "Welding TX");
    expect(welding?.rows).toBeGreaterThan(0);
    expect(tickRefusal(welding, "Day")).toMatch(/^Welding TX has \d+ production rows? recorded on this shift/);
    expect(tickRefusal(rows.find((r) => r.dept === "Shot Blasting"), "Day")).toBeNull();
    expect(tickRefusal(undefined, "Night")).toMatch(/no night paper/);
    // Bending TX hands in no paper (Lists: No / No): not listed for a tick
    expect(rows.map((r) => r.dept)).not.toContain("Bending TX");
  });

  it("a department not expected that shift shows only while ticked; production rows sum over its lines", () => {
    const e = (dept: string, line: string, day: ExpectedPaper["day"], listed = true): ExpectedPaper => ({ dept, line, listed, day, night: { state: "notExpected", rows: 0 } });
    const exp = [
      e("Robot Press Machine", "MB", { state: "notExpected", rows: 0 }),
      e("Punching LV/MB", "MB", { state: "missing", rows: 0 }),
      e("Punching LV/MB", "USS", { state: "missing", rows: 0 }),
      e("Punching LV/MB", "no FG", { state: "received", rows: 2 }, false),
    ];
    expect(noProductionRows(exp, [], rd, "Day")).toEqual([{ dept: "Punching LV/MB", lines: ["LV", "MB"], rows: 2, state: "received", ticked: false, noLine: 2, byLine: [{ line: "LV", listed: ["USS"], rows: 0, ticked: false }, { line: "MB", listed: ["MB"], rows: 0, ticked: false }] }]);
    expect(noProductionRows(exp, [zeroCells(day, "Day", "Robot Press Machine")], rd, "Day").map((r) => [r.dept, r.state, r.ticked])).toEqual([
      ["Robot Press Machine", "zero", true], ["Punching LV/MB", "received", false],
    ]);
    // a tick of the other shift or another day is not this one
    expect(noProductionRows(exp, [zeroCells(day, "Night", "Robot Press Machine"), zeroCells(isoOf(rd - 1), "Day", "Robot Press Machine")], rd, "Day").map((r) => r.dept)).toEqual(["Punching LV/MB"]);
  });

  it("a day with no production rows reads the Record papers strip", () => {
    expect(chipsAsExpected([{ dept: "Fin Folding", line: "TX", day: "missing", night: "ok" }])).toEqual([
      { dept: "Fin Folding", line: "TX", listed: true, day: { state: "missing", rows: 0 }, night: { state: "dayOff", rows: 0 } },
    ]);
  });
});
