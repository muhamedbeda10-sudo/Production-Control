import { describe, expect, it } from "vitest";
import { cleanCell, FAST_ROWS, fastSheet, type FastDept, type FastEntry, type FastFrom, type TypedCell } from "./fastAction";
import { fastCellsSchema } from "@/lib/schemas/fastAction";

const e = (line: string, stage: string, part: string, qty: number, over: Partial<FastEntry> = {}): FastEntry => ({ line, stage, part, qty, machine: "", fg: "FG-1", partsNo: "", ...over });
const d = (line: string, dept: string, label: string, units: number | null, pieces: number | null = null): FastDept => ({ line, dept, label, units, pieces });
// the day of 28-12 as Beda wrote it by hand, off the rows recorded for it
const DAY: FastFrom = {
  ct: new Set(["FG-CT"]),
  entries: [
    e("MB", "Cutting", "BODY", 200, { machine: "Blanking", partsNo: "1" }), e("MB", "Cutting", "BODY", 100, { machine: "Blanking" }), e("MB", "Cutting", "BODY", 444, { machine: "Blanking", partsNo: "2" }), e("MB", "Cutting", "BODY", 504, { machine: "GF", partsNo: "2" }), e("MB", "Cutting", "Aluminum", 128, { machine: "Punch 1" }),
    e("MB", "Cutting", "BODY", 77, { machine: "GF", partsNo: "1" }), e("MB", "Bending", "M. D.", 338), e("MB", "Welding", "BODY", 241), e("MB", "Welding", "BODY", 199, { fg: "FG-CT" }), e("MB", "Welding", "M. D.", 163),
    e("LV", "Cutting", "ENCLOSURE", 10), e("LV", "Welding", "ENCLOSURE", 5), e("TR", "Welding", "Tank", 26), e("TR", "Welding", "Fins", 16), e("TR", "Shot Blasting", "Tank", 24), e("TR", "Painting", "Tank", 28),
  ],
  extra: [e("TR", "Shot Blasting", "Skid base small", 6), e("TR", "Shot Blasting", "SKID BASE", 4), e("TR", "Painting", "5 way FDP main door", 50), e("TR", "Painting", "Five way door", 10), e("TR", "Painting", "5 way door lock plate", 7), e("TR", "Painting", "Bracket", 9)],
  depts: [
    d("LV", "Cutting", "ENCLOSURE", 10), d("LV", "Welding", "ENCLOSURE", 5), d("LV", "Painting", "ENCLOSURE", 0), d("TR", "Welding", "Tank", 26), d("TR", "Welding", "Fins", 16), d("TR", "Shot Blasting", "Tank", 24), d("TR", "Painting", "Tank", 28),
    d("MB", "Bending", "IN. D. T", null, 290), d("MB", "Bending", "Glass", null, 314), d("MB", "Bending", "M. D.", null, 338), d("MB", "Bending", "BOTT", null, 0), d("MB", "Pressing", "BODY", null, 721), d("MB", "Painting", "BODY", 0),
  ],
};
const NOTHING: FastFrom = { entries: [], extra: [], depts: [], ct: new Set() };
const sheet = (typed: TypedCell[] = [], day = "2026-12-28", from = DAY) => Object.fromEntries(fastSheet(day, from, typed).map((r) => [r.id, r]));
const typed = (day: string, row: string, field: string, value: string): TypedCell => ({ day, row, field, value });

describe("the Fast Action Meeting sheet", () => {
  it("counts the day as the sheets filled by hand did", () => {
    const s = sheet(), at = (id: string) => [s[id].cells.actual, s[id].cells.note];
    expect(Object.keys(s)).toHaveLength(22);
    expect(at("mb-laser")).toEqual(["300", "300 BOX , 948 top plate"]);
    expect(at("mb-punch")).toEqual(["128", "insulation cover"]);
    expect(at("mb-bending")).toEqual(["338", "338 M.D , 290 I.T.D , 314 G.H"]);
    expect(at("mb-pressing")).toEqual(["721", "Box"]);
    expect([at("mb-welding")[0], at("ct-welding")[0]]).toEqual(["241", "199"]);
    expect(["lv-cutting", "lv-channels", "lv-bending", "lv-welding", "tx-welding", "tx-fins", "tx-blasting", "tx-painting", "skid", "fp-doors"].map((r) => s[r].cells.actual)).toEqual(["10", "10", "10", "5", "26", "16", "24", "28", "10", "60"]);
  });
  it("leaves a station empty until its papers are in, and writes 0 only once they are", () => {
    expect(sheet()["mb-painting"].cells.actual).toBe("");
    expect(sheet([], "2026-12-28", { ...DAY, entries: [...DAY.entries, e("MB", "Painting", "HNG COV", 40)] })["mb-painting"].cells.actual).toBe("0");
    const none = sheet([], "2026-12-28", NOTHING);
    expect(Object.values(none).filter((r) => r.cells.actual !== "").map((r) => [r.id, r.cells.actual])).toEqual([["fp-cutting", "-"], ["ct-welding", "-"], ["lv-painting", "-"]]);
    expect(Object.values(none).every((r) => r.cells.note === "")).toBe(true);
  });
  it("gives transformer cutting the Daily Report's Achieved in units, every component in the note", () => {
    // 28-12: 40% of 30 over six components; the channels and the bending are the same pieces
    const cut = (label: string, units: number | null, pieces = 0): FastDept => ({ ...d("TR", "Cutting / Bending", label, units, pieces), target: 30, achieved: 0.4 });
    const depts = [...DAY.depts, cut("Core Frame", 50, 20), cut("Top Cover", 12, 99), cut("Tank", 0, 126), cut("Cable Box", 36, 44), cut("Mono Box", 0), cut("Arrester Bracket", 0, 12), cut("Fins", null)];
    const s = sheet([], "2026-12-28", { ...DAY, depts }), note = "50 Core , 36 Cable Box , 12 Top Cover , 126 pcs Tank , 12 pcs Arrester";
    for (const id of ["tx-laser", "tx-channels", "tx-bending"]) expect([s[id].cells.actual, s[id].cells.note]).toEqual(["12", note]);
    expect(sheet()["tx-laser"].cells.actual).toBe("");
    expect(sheet([], "2026-12-28", { ...DAY, entries: [e("TR", "Cutting", "Tank", 3)], depts })["tx-laser"].cells.actual).toBe("12");
    // 17-12: 87 units over six are 14.5; a component with no target is out of it, and with no target at all there is no figure
    const day = (achieved: number | null, targets: (number | null)[]) => sheet([], "2026-12-17", { ...DAY, entries: [e("TR", "Cutting", "Tank", 3)], depts: targets.map((target, i) => ({ ...d("TR", "Cutting / Bending", `P${i}`, 5, 0), target, achieved })) })["tx-laser"].cells.actual;
    expect([day(87 / 180, Array(6).fill(30)), day(1, [30, 30, 30, 30, 30, null]), day(0, Array(6).fill(30)), day(null, [null, null])]).toEqual(["15", "30", "0", ""]);
  });
  it("names what else a station made where its figure is one component", () => {
    const depts = [...DAY.depts, d("TR", "Welding", "Core Frame", 8), d("TR", "Welding", "Cable Box", 12), d("MB", "Welding", "BODY", 440), d("MB", "Welding", "M. D.", 163), d("MB", "Welding", "HNG COV", null, 3350)];
    const s = sheet([], "2026-12-28", { ...DAY, depts });
    expect([s["tx-welding"].cells.note, s["mb-welding"].cells.note, s["tx-blasting"].cells.note]).toEqual(["26 Tank , 12 Cable Box , 8 Core", "241 Box , 163 M.D , 3350 pcs Hinge Cover", ""]);
  });
  it("lets the bending and channels follow what is typed over the cutting", () => {
    const s = sheet([typed("2026-12-28", "tx-laser", "actual", "14")]);
    expect([s["tx-laser"].cells.actual, s["tx-bending"].cells.actual, s["tx-channels"].cells.actual]).toEqual(["14", "14", "14"]);
  });
  it("counts the panels' bending by itself from 29-12 on, their channels still with the cutting (ADR 0151)", () => {
    const day = { ...DAY, depts: [...DAY.depts, d("LV", "Bending", "ENCLOSURE", 5)] }, bent = { ...day, entries: [...DAY.entries, e("LV", "Bending", "ENCLOSURE", 5)] };
    const at = (on: string, from: FastFrom) => { const s = sheet([typed(on, "lv-cutting", "actual", "12")], on, from); return [s["lv-channels"].cells.actual, s["lv-bending"].cells.actual]; };
    expect([at("2026-12-28", bent), at("2026-12-29", bent)]).toEqual([["12", "12"], ["12", "5"]]);
    expect([sheet([], "2026-12-29")["lv-bending"].cells.actual, at("2026-12-29", { ...bent, depts: DAY.depts })[1]]).toEqual(["", "0"]);
  });
  it("carries a remark and a target on until they change, and a figure never", () => {
    const cells = [typed("2026-12-24", "tx-laser", "production", "1 Laser Machine Breakdown"), typed("2026-12-24", "tx-laser", "actual", "24"), typed("2026-12-24", "skid", "target", "5"), typed("2026-12-27", "skid", "target", "10"), typed("2026-12-29", "tx-laser", "production", "")];
    const s = sheet(cells);
    expect([s["tx-laser"].cells.production, s["tx-laser"].cells.actual, s["skid"].cells.target, s["tx-laser"].typed]).toEqual(["1 Laser Machine Breakdown", "", "10", []]);
    const after = sheet(cells, "2026-12-29")["tx-laser"];
    expect([after.cells.production, after.own.production, after.typed]).toEqual(["", "1 Laser Machine Breakdown", ["production"]]);
    expect(sheet(cells, "2026-12-30")["tx-laser"].cells.production).toBe("");
    expect(sheet(cells, "2026-12-23")["tx-laser"].cells.production).toBe("");
  });
  it("keeps a figure plain and refuses what is none", () => {
    expect([cleanCell("actual", " 1,200 "), cleanCell("actual", "–"), cleanCell("actual", ""), cleanCell("actual", "12 pcs"), cleanCell("actual", "007")]).toEqual(["1200", "-", "", null, "7"]);
    expect([cleanCell("note", " a \u0000\n b \ud800"), cleanCell("note", "x".repeat(201))]).toEqual(["a b", null]);
    const one = (over: object) => fastCellsSchema.safeParse({ day: "2026-12-28", cells: [{ row: "skid", field: "actual", value: "5", ...over }] }).success;
    expect([one({}), one({ value: null }), one({ value: "many" }), one({ row: "nowhere" }), one({ field: "day" })]).toEqual([true, true, false, false, false]);
    expect(fastCellsSchema.safeParse({ day: "2026-12-28", cells: [1, 2].map(() => ({ row: "skid", field: "actual", value: "5" })) }).success).toBe(false);
  });
  it("names every row once", () => expect(new Set(FAST_ROWS.map((r) => r.id)).size).toBe(FAST_ROWS.length));
});
