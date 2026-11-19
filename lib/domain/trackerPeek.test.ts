import { describe, it, expect } from "vitest";
import { trTrackerPeek, type TrPeekRow } from "./trackerPeek";
import { ITEMS } from "./constants";

const hold = { onHold: false, holdNote: null, holdSinceISO: null, holdBy: null };
const base = { mo: "PF01/MO/1", bom: "12008E14M14", soi: "S01315-2", customer: "SEC", urgent: false, priority: false, complete: 5, remaining: 5, achievement: 0.5, status: "open", hold, months: ["November 2026"] };
const item = (over: Partial<TrPeekRow["items"]["CF"]> = {}) => ({ cut: 0, weld: 0, paint: 0, shp: 0, delivered: 0, osp: 0, excluded: false, eligible: true, ...over });
const tr = (items: Partial<TrPeekRow["items"]>, over: Partial<TrPeekRow> = {}): TrPeekRow => ({
  ...base, required: 10,
  items: Object.fromEntries(ITEMS.map((it) => [it, items[it] ?? item({ eligible: false })])) as TrPeekRow["items"],
  ...over,
});

describe("trTrackerPeek", () => {
  it("lists only the components the order needs, in the tracker's order", () => {
    const p = trTrackerPeek(tr({ CF: item(), TC: item(), TN: item({ excluded: true }), CB: item() }));
    expect(p.parts.map((x) => x.key)).toEqual(["CF", "TC", "CB"]);
    expect(p.stages.map((s) => s.label)).toEqual(["Fab", "Weld", "SHB", "Paint", "Dlvd"]);
  });

  it("leaves the core's painting empty — it is shot blasted, never painted", () => {
    const p = trTrackerPeek(tr({ CF: item({ cut: 10, weld: 10, shp: 10 }), TC: item({ cut: 10, weld: 10, shp: 10, paint: 6 }) }));
    const [cf, tc] = p.parts;
    expect(cf.cells).toEqual([10, 10, 10, null, 0]);
    expect(tc.cells).toEqual([10, 10, 10, 6, 0]);
  });

  it("takes the outsourced pieces off what the plant makes", () => {
    const [cb] = trTrackerPeek(tr({ CB: item({ osp: 4, paint: 6 }) })).parts;
    expect(cb.target).toBe(6);
  });


  it("writes the status the way the tracker does", () => {
    expect(trTrackerPeek(tr({})).status).toBe("Open");
    expect(trTrackerPeek(tr({}, { hold: { ...hold, onHold: true, holdNote: "waiting for sheets" } }))).toMatchObject({ status: "On hold", holdNote: "waiting for sheets" });
    expect(trTrackerPeek(tr({}, { status: "closed", hold: { ...hold, onHold: true } })).status).toBe("Closed");
  });
});
