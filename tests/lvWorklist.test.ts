import { describe, it, expect, vi, beforeEach } from "vitest";

// ---- an LV stage's worklist, off the tracker's rows (mocked) -----------------
// What is checked here is how a meter box's parts land on a stage's list —
// and, on Punching, the two steps of the parts pressed after their punch.

const h = vi.hoisted(() => ({ tracker: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/server/lvTracker", () => ({ getLvTracker: h.tracker }));

import { getLvWorklist } from "@/lib/server/lvWorklist";
import { lvUnitFromSums, partPerBox } from "@/lib/domain/meterBox";

/** A double meter box of 10 off its ledger sums, as the tracker hands it over. */
function box(mo: string, sums: Record<string, number>, over: Record<string, unknown> = {}) {
  const { state, parts } = lvUnitFromSums(10, (item, dept) => sums[`${item}|${dept}`] ?? 0, "D");
  return { mo, bom: "MBB", product: "DMB GI V2.3", customer: null, urgent: false, priority: false, status: "open", hold: { onHold: false }, mbKind: "D", state, parts, ...over };
}

beforeEach(() => vi.clearAllMocks());

describe("getLvWorklist — a meter box part by part", () => {
  it("lands a pressed part on Punching twice: its punch, and its press of what is punched", async () => {
    // every part punched 6 by the whole-box rows; the box assy 2 more on its own, 1 of them pressed
    h.tracker.mockResolvedValue([box("M-1", { "PNL|Punching": 6, "MB-BOX|Punching": 2, "MB-BOX|Pressing": 1 })]);
    const w = await getLvWorklist("Punching");
    const of = (key: string) => w.rows.find((r) => r.key === key);
    // the punch: 8 punched of 10
    expect(of("M-1|MB-BOX")).toMatchObject({ step: "Punching", item: "MB-BOX", partName: "DM Box assy", done: 8, waiting: 2 });
    // the press: 7 pressed of the 8 punched
    expect(of("M-1|MB-BOX|Pressing")).toMatchObject({ step: "Pressing", item: "MB-BOX", partName: "DM Box assy", done: 7, waiting: 1 });
    // the bottom cover: 4 to punch, and all it has punched is pressed — no press row
    expect(of("M-1|MB-BTM")).toMatchObject({ step: "Punching", done: 6, waiting: 4 });
    expect(of("M-1|MB-BTM|Pressing")).toBeUndefined();
    // the other parts are punched in one step
    expect(of("M-1|MB-DOOR")).toMatchObject({ step: "Punching", done: 6, waiting: 4 });
    expect(w.rows.filter((r) => r.step === "Pressing")).toHaveLength(1);
    expect(w.rows).toHaveLength(9);
  });

  it("lists the hinge covers and the door glass holders in pieces — three and two a box", async () => {
    // 6 boxes punched whole, and 5 hinge covers more on their own
    h.tracker.mockResolvedValue([box("M-1", { "PNL|Punching": 6, "MB-HNG|Punching": 5, "MB-HNG|Bending": 9 })]);
    const punching = await getLvWorklist("Punching");
    // 30 ordered: 6 × 3 and 5 are 23 punched, 7 to go
    expect(punching.rows.find((r) => r.key === "M-1|MB-HNG")).toMatchObject({ partName: "Hinge cover ×3", done: 23, waiting: 7, rowState: { required: 30 } });
    // 20 ordered: 6 × 2 punched, 8 to go
    expect(punching.rows.find((r) => r.key === "M-1|MB-GLS")).toMatchObject({ partName: "DM Door glass holder ×2", done: 12, waiting: 8, rowState: { required: 20 } });
    const bending = await getLvWorklist("Bending");
    expect(bending.rows.find((r) => r.key === "M-1|MB-HNG")).toMatchObject({ done: 9, waiting: 14 });
    expect(bending.rows.find((r) => r.key === "M-1|MB-GLS")).toMatchObject({ done: 0, waiting: 12 });
  });

  it("feeds Bending only what is pressed", async () => {
    h.tracker.mockResolvedValue([box("M-1", { "PNL|Punching": 6, "MB-BOX|Punching": 2, "MB-BOX|Pressing": 1, "MB-BOX|Bending": 3 })]);
    const w = await getLvWorklist("Bending");
    expect(w.rows.find((r) => r.key === "M-1|MB-BOX")).toMatchObject({ step: "Bending", done: 3, waiting: 4 }); // 7 pressed, 3 bent
    expect(w.rows.find((r) => r.key === "M-1|MB-DOOR")).toMatchObject({ step: "Bending", done: 0, waiting: 6 });
    expect(w.rows.every((r) => r.step === "Bending")).toBe(true);
  });

  it("names a box once on the side lists, and keeps it off them while a press is owed", async () => {
    // punched in full, the box assy not pressed yet: nothing to punch, 10 to press
    h.tracker.mockResolvedValue([
      box("M-1", { "PNL|Punching": 4, "MB-BOX|Punching": 6, "MB-BTM|Punching": 6, "MB-BTM|Pressing": 6, ...Object.fromEntries((["DOOR", "ITD", "IBD", "HNG", "GLS", "INS"] as const).map((p) => [`MB-${p}|Punching`, 6 * partPerBox(p)])) }),
      box("M-2", { "PNL|Punching": 10 }),
    ]);
    const w = await getLvWorklist("Punching");
    expect(w.rows.map((r) => r.key)).toEqual(["M-1|MB-BOX|Pressing"]);
    expect(w.rows[0]).toMatchObject({ waiting: 6, done: 4 });
    expect(w.finished.map((r) => r.mo)).toEqual(["M-2"]);
    expect(w.upstream).toEqual([]);
  });
});
