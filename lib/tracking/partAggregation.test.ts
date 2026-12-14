import { describe, expect, it } from "vitest";
import { partNos } from "./engine/inputs/text";
import { productionRecords } from "./engine/inputs/tables";
import { pieceBucketsOf } from "./engine/pieceBuckets";
import { countedParts } from "./engine/stages";
import type { Bucket, LogExtra } from "./engine/types";
import { daySummary, recordedPieces, type LogEntry } from "./recordingLog";
import { machineOutput } from "./machineOutput";
import { paperFlags } from "./intake";

const six = [1, 2, 3, 4, 5, 6];
const row = (partsNo: string, qty = 10, shift = "Day", day = "2026-12-08"): LogEntry => ({
  id: 1, day, shift, stage: "Cutting", machine: "Laser", fg: "TX-1", part: "Tank", partsNo, qty,
  mo: "", bom: "", note: "", line: "TR", placed: "", placedOk: true, placedMo: "", origin: "app", by: null, at: null, source: "",
  recording: null, changed: false, voided: null,
});
const period = { from: null, to: null };

describe("part numbers on the production paper", () => {
  it.each(["1-6", "1 2 3 4 5 6", "١،٢،٣،٤،٥،٦", "1 – 4, 3-6", "6, 5, 4, 3, 2, 1, 1"])("counts each number once in %s", (s) => {
    expect(partNos(s)).toEqual(six);
    expect(recordedPieces(row(s))).toBe(60);
  });
  it.each(["0", "6-1", "1-99", "1,,4", "1-2-3", "9007199254740992"])("rejects invalid part list %s", (s) => {
    expect(partNos(s)).toBeNull();
  });
  it("recognizes the same line in two different notations", () => {
    const line = (parts: string) => [46364, "Day", "Cutting", "Laser", "TX-1", "Tank", 10, "", parts];
    const flags = paperFlags({ log: [line("1-6")], att: [] }, [line("٦ ٥ ٤ ٣ ٢ ١"), line("7")], []);
    expect(flags.log[0]?.why).toContain("already recorded");
    expect(flags.log[1]).toBeNull();
  });
  it("agrees across grouped, individual and split shift records", () => {
    for (const rows of [[row("1-6")], six.map((n) => row(String(n))), [row("1-3"), row("4-6", 10, "Night")]]) {
      const report = machineOutput(rows, period);
      expect(report).toMatchObject({ pieces: 60, parts: 6, days: 1 });
      expect(report.machines[0].rows).toBe(rows.length);
      expect(report.machines[0].parts.map((p) => p.pieces)).toEqual(six.map(() => 10));
      expect(daySummary(rows, [])[0].machines[0].qty).toBe(60);
    }
  });
  it("does not mix another FG into search results or inflate active days, shifts or quantities", () => {
    const rows = [row("1-6"), { ...row("1-6", 15, "Night", "2026-12-07"), fg: "TX-2" }];
    const view = machineOutput(rows, { ...period, q: "TX-1" });
    expect(view.machines[0]).toMatchObject({ pieces: 60, days: 1, shifts: 1, rows: 1 });
    expect(view.machines[0].parts[0].fgs).toEqual(["TX-1"]);
  });
  it("completes only what the scarcest key part allows and credits the finishing shift", () => {
    const log = productionRecords([[1, "Day", "Cutting"], [1, "Night", "Cutting"], [2, "Day", "Cutting"]]);
    const nums = ["1-5", "6", "6"];
    const logX: LogExtra[] = nums.map((partsNo, i) => {
      log[i].qty = [10, 7, 13][i];
      const nos = partNos(partsNo)!;
      return { partsNo, partNos: nos, counts: nos.map((n): [number, number] => [n, 1]), mo: "", bom: "", order: null, map: null, model: "", pinMO: "", pinBOM: "" };
    });
    const map = Object.fromEntries(six.map((n) => [n, { pcs: n === 6 ? 2 : 1, key: true }]));
    const bucket: Bucket = { rows: [0, 1, 2], map, fg: "TX-1", part: "Tank", line: "TX", stage: "Cutting", pinMO: "", pinBOM: "", model: "", ref: "" };
    const { bucketState, unitSteps } = pieceBucketsOf({ log, logX });
    expect(bucketState(bucket, 2)).toMatchObject({ units: 0, missing: [6] });
    expect(bucketState(bucket, 3).units).toBe(3);
    expect(bucketState(bucket, 4).units).toBe(10);
    const steps: number[][] = [];
    unitSteps(bucket, (slot, units) => steps.push([slot, units]));
    expect(steps).toEqual([[3, 3], [4, 7]]);
  });
});

describe("a Part group's papers (ADR 0100)", () => {
  const map = { 15: { pcs: 2, key: true }, 16: { pcs: 1, key: true }, 3: { pcs: 4, key: true } };
  it("count on its single parts by their pieces a unit, each part once", () => {
    expect(countedParts(map, { 14: [15, 16] }, [14, 3])).toEqual([[15, 2 / 3], [16, 1 / 3], [3, 1]]);
    expect(countedParts(map, { 14: [15, 16] }, [14, 15])).toEqual([[15, 2 / 3 + 1], [16, 1 / 3]]);
    expect(countedParts(map, undefined, [14])).toEqual([[14, 1]]);
  });
});
