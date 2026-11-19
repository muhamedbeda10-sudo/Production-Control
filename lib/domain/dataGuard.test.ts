import { describe, expect, it } from "vitest";
import { GUARD_KIND_LABEL, GUARD_KIND_TAB, GUARD_LIMITS, guardFindings, guardReport, type GuardInput } from "./dataGuard";

// The nightly data guard: what looks wrong in a day's records, by plain
// rules, and how it reads.

const empty = (): GuardInput => ({
  todayISO: "2026-11-03", producedDepts: [], savedDepts: [], openStops: [], closeoutNeedsMo: [], closeoutReady: [], orders: [], openReturns: [],
});

describe("the data guard", () => {
  it("finds nothing in a clean day, and says so", () => {
    expect(guardFindings(empty())).toEqual([]);
    expect(guardReport([])).toContain("Nothing looks wrong");
  });

  it("names a screen for every kind of finding but the returns, which every department sees", () => {
    for (const kind of Object.keys(GUARD_KIND_LABEL)) expect(kind in GUARD_KIND_TAB).toBe(true);
    expect(GUARD_KIND_TAB.oldReturn).toBeNull();
  });

  it("matches the departments that produced against the shift days saved", () => {
    const f = guardFindings({ ...empty(), producedDepts: ["Welding", "Cut"], savedDepts: [{ dept: "Cut", people: 4 }, { dept: "Painting", people: 3 }, { dept: "ShotBlast", people: 0 }] });
    expect(f.map((x) => [x.kind, x.ref.dept])).toEqual([["noShiftDay", "Welding"], ["noOutput", "Painting"]]);
  });

  it("names the stops left open from an earlier day, never today's", () => {
    const f = guardFindings({ ...empty(), openStops: [{ id: 1, machine: "L2", dept: "Cut", startedISO: "2026-11-01" }, { id: 2, machine: "L3", dept: "Cut", startedISO: "2026-11-03" }] });
    expect(f).toHaveLength(1);
    expect(f[0]).toMatchObject({ kind: "openStop", ref: { stopId: 1, machine: "L2" } });
    expect(f[0].text).toContain("2 days");
  });

  it("names the Close-out rows waiting too long, by each list's own patience", () => {
    const f = guardFindings({
      ...empty(),
      closeoutNeedsMo: [{ id: 1, dateISO: "2026-11-01", product: "Tank", soi: "S-1", qty: 2 }, { id: 2, dateISO: "2026-11-02", product: "Tank", soi: null, qty: 1 }],
      closeoutReady: [{ id: 3, dateISO: "2026-10-31", product: "Tank", closeoutMo: "WH/MO/3", qty: 2 }, { id: 4, dateISO: "2026-11-01", product: "Tank", closeoutMo: "WH/MO/4", qty: 2 }],
    });
    expect(f.map((x) => [x.kind, x.ref.closeoutId])).toEqual([["closeoutNeedsMo", 1], ["closeoutReady", 3]]);
    expect(f[0].text).toContain("SOI S-1");
  });

  it("names a component recorded past what its order owes in-house, the excluded ones apart", () => {
    const item = (o: Partial<GuardInput["orders"][number]["items"][number]>) => ({ item: "TN", osp: 0, cut: 0, weld: 0, shp: 0, paint: 0, excluded: false, ...o });
    const f = guardFindings({ ...empty(), orders: [
      { mo: "MO/1", bom: "B1", required: 10, items: [item({ cut: 12, weld: 10 }), item({ item: "CF", osp: 4, paint: 7 }), item({ item: "TC", cut: 20, excluded: true })] },
    ] });
    expect(f.map((x) => x.ref.item)).toEqual(["TN", "CF"]);
    expect(f[0].text).toContain("cut 12 recorded against 10 owed");
    expect(f[1].text).toContain("paint 7 recorded against 6 owed");
  });

  it("names the returns open too long, and caps each kind's lines in the report", () => {
    const returns = Array.from({ length: GUARD_LIMITS.perKind + 2 }, (_, k) => ({ id: k + 1, dateISO: "2026-10-20", toDept: "Welding", bom: "B1", mo: "", item: "TN", qty: 1 }));
    const f = guardFindings({ ...empty(), openReturns: [...returns, { id: 99, dateISO: "2026-11-01", toDept: "Cut", bom: "B2", mo: "MO/2", item: "CF", qty: 2 }] });
    expect(f).toHaveLength(GUARD_LIMITS.perKind + 2);
    expect(f[0].text).toContain("B1 TN ×1 to Welding");
    const report = guardReport(f);
    expect(report).toContain(`## Returns open too long (${GUARD_LIMITS.perKind + 2})`);
    expect(report).toContain("… and 2 more");
  });
});
