import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { ENG, RECORD_STAGES, type Cell, type TrackInputs } from "./engine";
import { lvTrackerRows, trTrackerRows } from "./oldTracker";
import { intakeVocab, logIssues, openOrdersOf } from "./intake";
import { inputsOfFile } from "./inputs";

// Recording's lists from the plans in force (FLOW-3, #267; ADR 0083): the retired Lists tab named 169 MOs, closed ones
// among them, and never a new one; the intake knows the orders open on the Plan Tracker, all three lines.
const base: TrackInputs = inputsOfFile(JSON.parse(gunzipSync(readFileSync(new URL("../../data/tracking/sheet-final-2026-12-09.json.gz", import.meta.url))).toString("utf8")));
const P = ENG.PLAN.TX, NEW_MO = "PF01/MO/59999", NEW_BOM = "12099E18M14";
// a December order added after the Lists froze: a copy of a December row, new MO and BOM, nothing made
const dec = base.plans.TX.find((r) => String(r[P.month]).startsWith("Dec") && r[P.status] === "Not Started")!;
const added: Cell[] = dec.map((c, i) => (i === P.mo ? NEW_MO : i === P.bom ? NEW_BOM : i === P.status ? "Not Started" : c));
const inp: TrackInputs = { ...base, plans: { ...base.plans, TX: [...base.plans.TX, added] } };
const rd = ENG.logDays(inp)[0];
const out = ENG.computeAll({ ...inp, rd, shift: "Shift: Day + Night" });
const tracker = { tr: trTrackerRows(out), lv: lvTrackerRows(out) };
const open = openOrdersOf(inp, tracker);
const v = intakeVocab(inp, { open, machines: [{ code: "B4-10", name: "Bodor 3K watt" }, { code: "B9-01", name: "Trumpf 5030" }] });
const NOW = { today: "2026-12-10", hhmm: "21:00" };
const row = (mo: string, fg = "") => ({ date: "2026-12-09", shift: "Day" as const, stage: "Cutting", machine: "Hegstar", fg, part: "Tank", qty: 2, partsNo: "", mo, bom: "", note: "", sure: true, file: 0 });

describe("FLOW-3: Record papers knows the orders open in the plans in force", () => {
  it("a December MO added to the TX plan is known, with its BOM and FG; it is not warned", () => {
    expect(intakeVocab(base).mos).toBeNull(); // no plans given: no MO is known (ADR 0083: no frozen list behind them)
    expect(v.mos).toContain(NEW_MO);
    expect(v.boms).toContain(NEW_BOM);
    expect(v.fgs).toContain(String(dec[P.fg]));
    expect(logIssues(row(NEW_MO, String(dec[P.fg])), v, NOW).warn).toEqual([]);
  });

  it("a closed (Finished) MO is not offered, and is warned as not open", () => {
    const closed = base.plans.TX.find((r) => r[P.status] === "Finished")!;
    const mo = String(closed[P.mo]);
    expect(tracker.tr.find((r) => r.mo === mo)?.status).toBe("closed");
    expect(v.mos).not.toContain(mo);
    expect(logIssues(row(mo), v, NOW).warn).toContain("MO not open in the plan");
  });

  it("all three lines: open LV (SF01 PSS / USS) and MB orders are known", () => {
    const lvOpen = tracker.lv.filter((r) => r.status === "open");
    expect(lvOpen.some((r) => r.family === "MB")).toBe(true);
    expect(lvOpen.some((r) => r.family !== "MB")).toBe(true);
    for (const r of lvOpen) expect(v.mos).toContain(r.mo);
    expect(open.every((o) => o.mo && o.bom)).toBe(true);
  });

  it("stages, departments and parts are the same whatever the plans; a Plant setup machine no paper name gives joins them", () => {
    const lists = intakeVocab(base);
    expect(v.stages).toEqual(lists.stages);
    expect(v.depts).toEqual(lists.depts);
    expect(v.parts).toEqual(lists.parts);
    expect(v.machines).toEqual([...lists.machines, "Trumpf 5030 (B9-01)"]); // B4-10 is the paper name "Bodor 2 (B4-10)"
  });
});

describe("#347: stages and departments from the engine's one source", () => {
  it("the stages are the engine's RECORD_STAGES; Pressing and Grinding offered", () => {
    expect(v.stages).toEqual(RECORD_STAGES);
    expect(v.stages).toEqual(expect.arrayContaining(["Pressing", "Grinding", "Shot Blasting"]));
    expect(logIssues({ ...row(String(dec[P.mo])), stage: "Polishing" }, v, NOW).block).toContain("stage not in the list");
  });

  it("the departments are the ones the engine counts attendance for, TR then LV / MB", () => {
    expect(v.depts).toEqual(out.result.attendance.flatMap((a) => a.depts.map((d) => String(d.dept))));
    expect(v.depts).toEqual(expect.arrayContaining(["Laser Cutting TX", "Laser Cutting LV/MB"]));
  });

  it("a department with no area is not offered (the engine would not count it)", () => {
    const depts = base.settings.depts.map((d, i) => (i === 0 ? { ...d, area: "" } : d));
    const gone = base.settings.depts[0].dept;
    expect(intakeVocab(base).depts).toContain(gone);
    expect(intakeVocab({ ...base, settings: { ...base.settings, depts } }).depts).not.toContain(gone);
  });
});
