import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { ENG, type TrackInputs } from "./engine";
import { lvTrackerRows, monthName, trTrackerRows } from "./oldTracker";
import { planTable } from "./plans";

// The old Plan Tracker filled by the engine (Beda 09-12 15:29): every order of the plans, with the plan's own numbers.
const inp = JSON.parse(gunzipSync(readFileSync(new URL("../../tests/fixtures/tracking/inputs-2026-12-09.json.gz", import.meta.url))).toString("utf8")) as TrackInputs;
const rd = ENG.logDays(inp)[0];
const out = ENG.computeAll({ ...inp, rd, shift: "Shift: Day + Night" });

describe("old Plan Tracker rows from the engine", () => {
  it("transformers: one row per TX plan order, its components' stages and Done as the plan counts them", () => {
    const rows = trTrackerRows(inp, out), plan = planTable(inp, out, "TX");
    expect(rows).toHaveLength(plan.rows.length);
    const r = rows.find((x) => x.mo === "PF01/MO/49333")!;
    expect(r).toMatchObject({ bom: "12015E13M15", soi: "S01328-25", required: 6, complete: 6, remaining: 0, status: "closed", months: ["November 2026"], urgent: true });
    expect(r.items.CF).toMatchObject({ osp: 6, cut: 0, eligible: true }); // the core is bought in (OSP)
    expect(r.items.TC).toMatchObject({ cut: 6, weld: 6, paint: 6, delivered: 6, eligible: true });
    expect(r.items.MB.eligible).toBe(false); // '-' on the plan: not on this order
    // Done on the tracker = Done on the plan, for every order
    const doneOf = new Map(plan.rows.map((x) => [String(x[plan.mo]).match(/"([^"]+)"\)$/)?.[1] ?? String(x[plan.mo]), x[x.length - 3]]));
    for (const x of rows) expect(x.complete).toBe(doneOf.get(x.mo));
  });

  it("meter boxes and panels: parts as the old tracker's, the box where its slowest part stands", () => {
    const rows = lvTrackerRows(inp, out);
    const mb = rows.find((x) => x.mo === "SF01/MO/16637")!;
    expect(mb).toMatchObject({ family: "MB", mbKind: "D", complete: 647, remaining: 1353 });
    const hng = mb.parts!.find((p) => p.part === "HNG")!;
    expect(hng.state.required).toBe(6000); // three hinge covers a box
    const box = mb.parts!.find((p) => p.part === "BOX")!;
    expect(box.state).toMatchObject({ punched: 2000, punch: 2000, paint: 1394 });
    expect(rows.filter((x) => x.family === "").length).toBeGreaterThan(0);
  });

  it("names the plan's month as the old tracker does", () => {
    expect(monthName("Nov-2026")).toBe("November 2026");
    expect(monthName("")).toBeNull();
  });
});
