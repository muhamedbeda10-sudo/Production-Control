import { describe, expect, it } from "vitest";
import { extraCells, extraDraftOf, extraEntries, extraFlags, extraIssues, withKind } from "./extraWork";
import { machineOutput } from "./machineOutput";
import { fromRows } from "./inputs";
import type { LogSourceRow } from "./recordingLog";

// Extra work (ADR 0090, #689): a paper's line on no plan, kept with its paper, never an engine input.
const now = { today: "2026-12-14", hhmm: "10:00" };
const draft = (o: Record<string, unknown> = {}) => extraDraftOf({ date: "2026-12-13", shift: "Day", line: "mb", stage: "Cutting", machine: "Bodor 1 (B4-09)", item: "GF Logo plate", qty: 1176, kind: "recut", ...o });
const row = (id: number, cells: unknown[], voided = false): LogSourceRow => ({ id, rowNo: 1_000_000 + id, cells: cells as LogSourceRow["cells"], origin: "app", recordedBy: "HERMEZ", recordedAt: new Date("2026-12-14T05:00:00Z"), fromFile: "p.jpg", recordingId: 7, changedAt: null, voidedAt: voided ? new Date() : null, voidedBy: null, voidReason: null });

describe("ADR 0090: extra work", () => {
  it("types a row field by field and checks it", () => {
    const d = draft();
    expect(d).toMatchObject({ line: "MB", kind: "Recut", qty: 1176, file: -1 });
    expect(extraIssues(d, ["Bodor 1 (B4-09)"], now)).toEqual({ block: [], warn: [] });
    expect(extraIssues(draft({ line: "XX", kind: "", item: "", qty: 0, stage: "Laser" }), [], now).block).toEqual([
      "no line (TR, LV or MB)", "stage not in the list", "no item: what was made", "no kind (Recut, Repair, Repaint, Rework, Scrap, Extra part, Other)", "quantity must be a whole number above 0"]);
    expect(extraIssues(d, [], now).warn).toEqual(["machine not in the list"]);
    expect(extraIssues(draft({ date: "2026-12-15" }), [], now).block).toContain("date in the future");
  });
  it("keeps its paper in the note, reads back as a Log entry marked with its kind", () => {
    const cells = extraCells(draft({ mo: "PF01/MO/1", note: "for the show" }), "p.jpg");
    expect(cells).toEqual([46369, "Day", "MB", "Cutting", "Bodor 1 (B4-09)", "GF Logo plate", 1176, "Recut", "PF01/MO/1", "for the show · from p.jpg"]);
    const [e] = extraEntries([row(1, cells)]);
    expect(e).toMatchObject({ day: "2026-12-13", line: "MB", part: "GF Logo plate", qty: 1176, extra: "Recut", mo: "PF01/MO/1", recording: 7 });
  });
  it("flags the same line already recorded or twice in the review (its note aside)", () => {
    const a = extraCells(draft(), "p.jpg"), b = extraCells(draft(), "other.jpg"), c = extraCells(draft({ qty: 5 }), "");
    expect(extraFlags([a], [b, c, c])).toEqual([["already recorded"], null, ["twice in this review"]]);
    // its kind changed since it was recorded (#1327): the same paper read again is still the same line
    expect(extraFlags([withKind(a, "Scrap")], [b])).toEqual([["already recorded"]]);
    // one paper's scrap and rework of one item are two lines
    expect(extraFlags([], [withKind(a, "Scrap"), withKind(a, "Rework")])).toEqual([null, null]);
  });
  it("is never an engine input, and is its own part line in Machine output", () => {
    const cells = extraCells(draft(), "");
    const inp = fromRows({ rd: "", shift: "", mtrError: false }, [{ tab: "extra" as never, rowNo: 1_000_000, cells }], { } as never);
    expect(JSON.stringify(inp)).not.toContain("GF Logo plate");
    const extra = extraEntries([row(1, cells), row(2, cells, true)]);
    const plan = { ...extra[0], id: 3, extra: undefined };
    const v = machineOutput([...extra, plan], { from: null, to: null });
    expect(v.machines[0].parts.map((p) => [p.part, p.extra ?? "", p.pieces])).toEqual([["GF Logo plate", "Recut", 1176], ["GF Logo plate", "", 1176]]);
  });
});
