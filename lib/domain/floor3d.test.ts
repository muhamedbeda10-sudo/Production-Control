import { describe, expect, it } from "vitest";
import { ITEMS, type Item } from "./constants";
import { floorDelivered, floorDeliveredOn, stationOf, FLOOR_FINISH_COLOR, FLOOR_WAIT_COLOR, lotWait, lotWaitKeys, lotWaitTone, FLOOR_PLAN, FLOOR_ZONES, FLOOR_ZONE_FINISH, FLOOR_ZONE_LABEL, PIECE_SIZE, floorLots, layFloor, lotColor, lotFinishWords, lotMatches, packZone, ralCode, ralHex, zoneSummaries, type FloorLvOrder, type FloorRect, type FloorTrOrder } from "./floor3d";
import type { LvState } from "./lv";

type Stages = Partial<{ cut: number; weld: number; shp: number; paint: number; delivered: number; excluded: boolean; eligible: boolean }>;
const tr = (mo: string, items: Partial<Record<Item, Stages>>, over: Partial<FloorTrOrder> = {}): FloorTrOrder => ({
  mo, bom: "B-1", soi: "S01-1", kva: "500", colorRal: null, status: "open", urgent: false, onHold: false, required: 10,
  items: Object.fromEntries(ITEMS.map((it) => [it, { cut: 0, weld: 0, shp: 0, paint: 0, delivered: 0, excluded: false, eligible: it !== "AR" && it !== "MB", ...items[it] }])) as FloorTrOrder["items"],
  ...over,
});
const lv = (mo: string, state: Partial<LvState>, over: Partial<FloorLvOrder> = {}): FloorLvOrder => ({
  mo, bom: "LV-1", soi: null, product: "USS", colorRal: null, status: "open", urgent: false, onHold: false, mbKind: null,
  state: { required: 20, punch: 0, bend: 0, paint: 0, delivered: 0, ...state }, parts: null,
  ...over,
});
const at = (lots: ReturnType<typeof floorLots>, zone: string) => lots.filter((l) => l.zone === zone).map((l) => `${l.qty} ${l.part}`);

describe("the plan's machines", () => {
  it("leave everyone room: nobody stands at a machine inside another machine", () => {
    const stood = FLOOR_PLAN.fixtures.flatMap((f, i) => { const at = stationOf(f, i); return at ? [{ f, at }] : []; });
    expect(stood.length).toBeGreaterThan(10);
    for (const { f, at } of stood) for (const other of FLOOR_PLAN.fixtures) {
      if (other === f || other.kind === "crane" || other.kind === "door" || other.kind === "truck") continue;
      // someone is some 0.4 m across
      const inside = Math.abs(at[0] - other.x) < other.w / 2 + 0.2 && Math.abs(at[1] - other.z) < other.d / 2 + 0.2;
      expect(inside, `the ${f.kind} at ${f.x},${f.z} has its operator in the ${other.kind} at ${other.x},${other.z}`).toBe(false);
    }
  });
  it("carry the codes the machines list knows them by, one a machine but the presses' shared one", () => {
    const codes = FLOOR_PLAN.fixtures.flatMap((f) => (f.machine ? [f.machine] : []));
    expect(codes.filter((c) => c !== "BND-1")).toHaveLength(new Set(codes.filter((c) => c !== "BND-1")).size);
    expect(new Set(codes)).toEqual(new Set(["B4-10", "B4-09", "B4-07", "B4-12", "B4-11", "B4-06", "B4-05", "B4-04", "B4-03", "BND-1", "SB-1", "SB-2", "PL-1", "PL-2"]));
  });
});

describe("floorDeliveredOn", () => {
  const rec = (mo: string, item: string, qty: number, d = 200, dept = "Delivered") => ({ mo, item, dept, d, qty });
  const orders = [tr("MO-1", {}), tr("MO-2", { TC: { excluded: true } }), tr("MO-9", {}, { status: "closed" })];
  const panels = [lv("LV-1", {}), lv("LV-9", {}, { status: "closed" })];

  it("counts the day's delivery records as the Delivered figure counts: a component an open order takes, a panel whole", () => {
    const out = floorDeliveredOn([
      rec("MO-1", "TN", 3), rec("MO-1", "CF", 2), rec("MO-2", "TN", 1),
      // not counted: another day's, another stage's, a component the order leaves out or does not take, a closed order's
      rec("MO-1", "TN", 5, 199), rec("MO-1", "TN", 4, 200, "Painting"), rec("MO-2", "TC", 6), rec("MO-1", "AR", 7), rec("MO-9", "TN", 8),
      // a panel whole; a part's own record is not a box delivered
      rec("LV-1", "PNL", 4), rec("LV-1", "MB-DOOR", 9), rec("LV-9", "PNL", 2),
    ], orders, panels, 200);
    expect(out).toEqual({ TR: { pieces: 6, orders: 2 }, LV: { pieces: 4, orders: 1 } });
  });
  it("is net of what was taken back that day, and counts no order that sent nothing net", () => {
    expect(floorDeliveredOn([rec("MO-1", "TN", 3), rec("MO-1", "TN", -1), rec("MO-2", "TN", -2)], orders, panels, 200)).toEqual({ TR: { pieces: 2, orders: 1 }, LV: { pieces: 0, orders: 0 } });
    expect(floorDeliveredOn([], orders, panels, 200)).toEqual({ TR: { pieces: 0, orders: 0 }, LV: { pieces: 0, orders: 0 } });
  });
});

describe("how long a lot has stood", () => {
  /** An order's records, "item|dept" → [day, pieces]. */
  const ledger = (rows: Record<string, [number, number][]>) => (_mo: string, item: string, dept: string) => (rows[`${item}|${dept}`] ?? []).map(([d, qty]) => ({ d, qty }));
  const lot = { line: "TR", mo: "MO-1", item: "TN", zone: "Welding", next: "ShotBlast" } as const;

  it("reads a transformer's wait off its bay's records and the next stage's", () => {
    expect(lotWaitKeys(lot)).toEqual({ came: [["TN", "Welding", 1]], went: [["TN", "ShotBlast", 1]] });
    // painted pieces wait for delivery; the core frame goes from shot blast to delivery
    expect(lotWaitKeys({ ...lot, zone: "Painting", next: "Dispatch" }).went).toEqual([["TN", "Delivered", 1]]);
    expect(lotWaitKeys({ ...lot, item: "CF", zone: "ShotBlast", next: "Dispatch" })).toEqual({ came: [["CF", "ShotBlast", 1]], went: [["CF", "Delivered", 1]] });
  });
  it("stands since the day its bay recorded the oldest piece the next stage has not taken", () => {
    const dated = ledger({ "TN|Welding": [[100, 4], [104, 3], [108, 2]], "TN|ShotBlast": [[105, 5]] });
    // shot blast took 5: the four of day 100 and one of day 104 — two of day 104 are the oldest left
    expect(lotWait(lot, dated, 110)).toEqual({ sinceISO: expect.any(String), ageDays: 6, late: 0 });
    // a week on, those two have stood a week and more — the two of day 108 not yet
    expect(lotWait(lot, dated, 113)).toMatchObject({ ageDays: 9, late: 2 });
    expect(lotWait(lot, ledger({ "TN|Welding": [[100, 4]], "TN|ShotBlast": [[101, 4]] }), 110)).toBeNull();
    // no dated record at the bay (an import, a figure typed on the tracker with none): no wait to tell
    expect(lotWait(lot, ledger({}), 110)).toBeNull();
  });
  it("reads a panel's as its tracker counts it: a whole-box record on a part, the punch for the press", () => {
    const panel = { line: "LV", mo: "LV-1", item: "PNL", zone: "Cut", next: "Bending" } as const;
    expect(lotWaitKeys(panel)).toEqual({ came: [["PNL", "Punching", 1]], went: [["PNL", "Bending", 1]] });
    expect(lotWaitKeys({ ...panel, zone: "Painting", next: "Dispatch" })).toEqual({ came: [["PNL", "Painting", 1]], went: [["PNL", "Delivered", 1]] });
    // a box's hinge covers: three a box, so a whole-box record counts three
    const hinge = { ...panel, item: "MB-HNG" };
    expect(lotWaitKeys(hinge).came).toEqual([["PNL", "Punching", 3], ["MB-HNG", "Punching", 1]]);
    expect(lotWait(hinge, ledger({ "PNL|Punching": [[100, 2]], "MB-HNG|Punching": [[103, 4]], "MB-HNG|Bending": [[104, 6]] }), 105)).toEqual({ sinceISO: expect.any(String), ageDays: 2, late: 0 });
  });
  it("is put on each lot, and colours it: fresh, three days and more, a week and more", () => {
    const lots = floorLots([tr("MO-1", { TN: { cut: 5, weld: 2 } })], [], (l) => (l.zone === "Cut" ? { sinceISO: "2026-11-10", ageDays: 8, late: 9 } : null));
    // never more late pieces than stand there: the ledger is not capped as the tracker's figures are
    expect(lots.map((l) => [l.zone, l.item, l.qty, l.sinceISO, l.ageDays, l.late])).toEqual([["Cut", "TN", 3, "2026-11-10", 8, 3], ["Welding", "TN", 2, null, null, 0]]);
    expect(lots.map(lotWaitTone)).toEqual(["bad", null]);
    expect([0, 2, 3, 6, 7].map((ageDays) => lotWaitTone({ ageDays }))).toEqual(["fresh", "fresh", "warn", "warn", "bad"]);
    expect(lotColor(lots[0], "wait")).toBe(FLOOR_WAIT_COLOR.bad);
    expect(lotColor(lots[1], "wait")).toBe(FLOOR_FINISH_COLOR.plate);
  });
});

describe("floorLots", () => {
  it("stands a transformer's pieces at the last department that finished them", () => {
    const lots = floorLots([tr("MO-1", { TN: { cut: 10, weld: 7, shp: 4, paint: 3, delivered: 1 } })], []);
    expect(at(lots, "Cut")).toEqual(["3 Tank"]);
    expect(at(lots, "Welding")).toEqual(["3 Tank"]);
    expect(at(lots, "ShotBlast")).toEqual(["1 Tank"]);
    expect(at(lots, "Painting")).toEqual(["2 Tank"]);
    // cut plates are a kit; once welded the tank is itself
    expect(lots.find((l) => l.zone === "Cut")?.shape).toBe("KIT");
    expect(lots.find((l) => l.zone === "Welding")?.shape).toBe("TN");
  });

  it("keeps the core frame at shot blast until it is delivered — it is never painted", () => {
    const lots = floorLots([tr("MO-1", { CF: { cut: 8, weld: 8, shp: 6, delivered: 2 } })], []);
    expect(at(lots, "Welding")).toEqual(["2 Core Frame"]);
    expect(at(lots, "ShotBlast")).toEqual(["4 Core Frame"]);
    expect(at(lots, "Painting")).toEqual([]);
  });

  it("leaves out closed orders and the components an order does not take, and keeps a held order's pieces", () => {
    const lots = floorLots([
      tr("MO-closed", { TN: { cut: 5 } }, { status: "closed" }),
      tr("MO-na", { TN: { cut: 5, excluded: true }, AR: { cut: 5 }, TC: { cut: 2 } }),
      tr("MO-hold", { CB: { cut: 4, weld: 1 } }, { onHold: true }),
    ], []);
    expect(lots.map((l) => `${l.mo} ${l.zone} ${l.qty} ${l.part}`)).toEqual(["MO-hold Cut 3 Cable Box", "MO-na Cut 2 Top Cover", "MO-hold Welding 1 Cable Box"]);
    expect(lots[0].onHold).toBe(true);
  });

  it("never counts a stage recorded past the one before it as pieces standing", () => {
    const lots = floorLots([tr("MO-1", { TC: { cut: 2, weld: 5, shp: 5, paint: 5, delivered: 5 } })], []);
    expect(lots).toEqual([]);
  });

  it("stands a panel at the punches, the bending corner and the paint block — never at the welding bays", () => {
    const lots = floorLots([], [lv("LV-1", { punch: 12, bend: 9, paint: 4, delivered: 1 })]);
    // bent and not painted, a panel waits at bending
    expect(lots.map((l) => `${l.zone} ${l.qty} ${l.shape}`)).toEqual(["Cut 3 SHEET", "Bending 5 BENT", "Painting 3 PNL"]);
    expect(lots.every((l) => l.line === "LV" && l.part === "Panel")).toBe(true);
  });

  it("stands a meter box part by part, the punched and the pressed both at the punches", () => {
    const state = (s: Partial<LvState>): LvState => ({ required: 100, punch: 0, bend: 0, paint: 0, delivered: 0, ...s });
    const lots = floorLots([], [lv("LV-MB", {}, {
      product: "DMB", mbKind: "D",
      parts: [
        { part: "BOX", item: "MB-BOX", state: state({ punched: 60, punch: 40, bend: 10 }) },
        { part: "DOOR", item: "MB-DOOR", state: state({ punch: 30, bend: 30, paint: 20 }) },
      ],
    })]);
    expect(lots.map((l) => `${l.zone} ${l.qty} ${l.part}`)).toEqual(["Cut 50 DM Box assy", "Bending 10 DM Box assy", "Bending 10 Main doors", "Painting 20 Main doors"]);
    expect(lots.every((l) => l.shape === "PART")).toBe(true);
  });

  it("takes a delivered box's pieces off a part a box takes several of", () => {
    const state = (s: Partial<LvState>): LvState => ({ required: 30, punch: 30, bend: 30, paint: 30, delivered: 0, ...s });
    // ten boxes, three hinge covers each, all painted; six boxes delivered took eighteen
    const lots = floorLots([], [lv("LV-MB", {}, { mbKind: "D", parts: [{ part: "HNG", item: "MB-HNG", state: state({ delivered: 6 }) }, { part: "DOOR", item: "MB-DOOR", state: state({ required: 10, punch: 10, bend: 10, paint: 10, delivered: 6 }) }] })]);
    expect(lots.map((l) => [l.zone, l.qty, l.item])).toEqual([["Painting", 12, "MB-HNG"], ["Painting", 4, "MB-DOOR"]]);
  });

  it("knows where each lot goes next: the bay of its next stage, the dispatch door once finished", () => {
    const next = (lots: ReturnType<typeof floorLots>) => lots.map((l) => `${l.part} ${l.zone}>${l.next}`);
    expect(next(floorLots([tr("MO-1", { TN: { cut: 4, weld: 3, shp: 2, paint: 1 }, CF: { cut: 4, weld: 3, shp: 2 } })], []))).toEqual([
      "Core Frame Cut>Welding", "Tank Cut>Welding", "Core Frame Welding>ShotBlast", "Tank Welding>ShotBlast",
      // the core frame is never painted: shot blast is its last stage
      "Core Frame ShotBlast>Dispatch", "Tank ShotBlast>Painting", "Tank Painting>Dispatch",
    ]);
    expect(next(floorLots([], [lv("LV-1", { punch: 8, bend: 6, paint: 2 })]))).toEqual(["Panel Cut>Bending", "Panel Bending>Painting", "Panel Painting>Dispatch"]);
  });

  it("lists the urgent first in a bay, the bays in the order a piece passes them", () => {
    const lots = floorLots([tr("MO-2", { TN: { cut: 3 } }), tr("MO-1", { TN: { cut: 1 } }, { urgent: true }), tr("MO-3", { TN: { cut: 2, weld: 2 } })], []);
    expect(lots.map((l) => `${l.zone} ${l.mo}`)).toEqual(["Cut MO-1", "Cut MO-2", "Welding MO-3"]);
  });
});

describe("floorDelivered", () => {
  it("counts what the open orders have delivered, a line: each component an order takes, a panel whole", () => {
    expect(floorDelivered(
      [
        tr("MO-1", { TN: { paint: 5, delivered: 4 }, CF: { shp: 5, delivered: 3 }, AR: { delivered: 9 }, TC: { delivered: 2, excluded: true } }),
        tr("MO-closed", { TN: { delivered: 7 } }, { status: "closed" }),
      ],
      [lv("LV-1", { paint: 6, delivered: 5 }), lv("LV-closed", { delivered: 8 }, { status: "closed" })],
    )).toEqual({ TR: 7, LV: 5 });
    expect(floorDelivered([], [])).toEqual({ TR: 0, LV: 0 });
  });
});

describe("zoneSummaries", () => {
  it("totals every bay, an empty one included, the parts with the most first", () => {
    const lots = floorLots([tr("MO-1", { TN: { cut: 3 }, TC: { cut: 9 } }), tr("MO-2", { TN: { cut: 4 } })], [lv("LV-1", { punch: 5 })]);
    const zones = zoneSummaries(lots);
    expect(zones.map((z) => z.zone)).toEqual([...FLOOR_ZONES]);
    expect(zones[0]).toMatchObject({ pieces: 21, orders: 3 });
    expect(zones[0].parts.map((p) => `${p.pieces} ${p.part}`)).toEqual(["9 Top Cover", "7 Tank", "5 Panel"]);
    expect(zones[2]).toMatchObject({ zone: "Welding", pieces: 0, orders: 0, parts: [] });
  });
});

describe("lotMatches", () => {
  const [lot] = floorLots([tr("PF01/MO/4111", { TN: { cut: 2 } })], []);
  it("finds an order by letters of its MO, its code or its SOI", () => {
    expect(lotMatches(lot, "")).toBe(true);
    expect(lotMatches(lot, " mo/41 ")).toBe(true);
    expect(lotMatches(lot, "b-1")).toBe(true);
    expect(lotMatches(lot, "s01")).toBe(true);
    expect(lotMatches(lot, "4999")).toBe(false);
  });
});

describe("packZone", () => {
  const rect: FloorRect = { x: 0, z: 0, w: 12, d: 8 };
  const inside = (r: FloorRect, p: { x: number; z: number }, shape: keyof typeof PIECE_SIZE) =>
    p.x - PIECE_SIZE[shape].w / 2 >= r.x - r.w / 2 && p.x + PIECE_SIZE[shape].w / 2 <= r.x + r.w / 2 &&
    p.z - PIECE_SIZE[shape].d / 2 >= r.z - r.d / 2 && p.z + PIECE_SIZE[shape].d / 2 <= r.z + r.d / 2;

  it("draws every piece where the bay has the room, inside it, the flat ones stacked", () => {
    const { pieces, drawn } = packZone([rect], [{ index: 0, shape: "TN", qty: 4 }, { index: 1, shape: "TC", qty: 10 }]);
    expect(drawn).toEqual([4, 10]);
    expect(pieces).toHaveLength(14);
    expect(pieces.every((p) => inside(rect, p, p.shape))).toBe(true);
    // ten covers stand on two spots: eight to a stack
    expect(new Set(pieces.filter((p) => p.lot === 1).map((p) => `${p.x}|${p.z}`)).size).toBe(2);
    expect(Math.max(...pieces.filter((p) => p.lot === 1).map((p) => p.y))).toBeCloseTo(7 * PIECE_SIZE.TC.h);
    expect(pieces.filter((p) => p.lot === 0).every((p) => p.y === 0)).toBe(true);
  });

  it("never puts two spots on top of each other", () => {
    const { pieces } = packZone([rect], [{ index: 0, shape: "TN", qty: 6 }, { index: 1, shape: "CF", qty: 6 }, { index: 2, shape: "CB", qty: 9 }]);
    const spots = pieces.filter((p) => p.y === 0);
    for (let i = 0; i < spots.length; i++) for (let j = i + 1; j < spots.length; j++) {
      const a = spots[i], b = spots[j];
      const apart = Math.abs(a.x - b.x) >= (PIECE_SIZE[a.shape].w + PIECE_SIZE[b.shape].w) / 2 || Math.abs(a.z - b.z) >= (PIECE_SIZE[a.shape].d + PIECE_SIZE[b.shape].d) / 2;
      expect(apart, `${i} over ${j}`).toBe(true);
    }
  });

  it("draws a crowded bay thinner by the same share, never a lot with no piece", () => {
    const { pieces, drawn } = packZone([rect], [{ index: 0, shape: "TN", qty: 400 }, { index: 1, shape: "TN", qty: 100 }, { index: 2, shape: "CB", qty: 1 }]);
    expect(drawn[0]).toBeLessThan(400);
    expect(drawn[0]).toBeGreaterThan(drawn[1]);
    expect(drawn[2]).toBe(1);
    expect(pieces).toHaveLength(drawn.reduce((s, n) => s + n, 0));
    expect(pieces.every((p) => inside(rect, p, p.shape))).toBe(true);
  });

  it("goes on to the department's second bay when the first is full", () => {
    const a: FloorRect = { x: 0, z: 0, w: 6, d: 3 };
    const b: FloorRect = { x: 0, z: 10, w: 6, d: 3 };
    const { pieces, drawn } = packZone([a, b], [{ index: 0, shape: "TN", qty: 4 }]);
    expect(drawn).toEqual([4]);
    expect(pieces.filter((p) => inside(a, p, "TN"))).toHaveLength(2);
    expect(pieces.filter((p) => inside(b, p, "TN"))).toHaveLength(2);
  });

  it("draws one piece a lot, as many lots as fit, when there are more lots than spots", () => {
    const tiny: FloorRect = { x: 0, z: 0, w: 6.2, d: 2.6 };
    const lots = Array.from({ length: 5 }, (_, index) => ({ index, shape: "TN" as const, qty: 3 }));
    expect(packZone([tiny], lots).drawn).toEqual([1, 1, 0, 0, 0]);
    expect(packZone([tiny], []).pieces).toEqual([]);
  });
});

describe("the plant's layout", () => {
  const rects = FLOOR_ZONES.flatMap((z) => FLOOR_PLAN.zones[z].pads.map((r) => ({ z, r })));
  it("keeps every bay inside the building and off the others", () => {
    for (const { z, r } of rects) {
      expect(Math.abs(r.x) + r.w / 2, z).toBeLessThanOrEqual(FLOOR_PLAN.w / 2);
      expect(Math.abs(r.z) + r.d / 2, z).toBeLessThanOrEqual(FLOOR_PLAN.d / 2);
    }
    for (let i = 0; i < rects.length; i++) for (let j = i + 1; j < rects.length; j++) {
      const a = rects[i].r, b = rects[j].r;
      const apart = Math.abs(a.x - b.x) >= (a.w + b.w) / 2 || Math.abs(a.z - b.z) >= (a.d + b.d) / 2;
      expect(apart, `${rects[i].z} over ${rects[j].z}`).toBe(true);
    }
  });
  it("has no welding bay for the panels: one Welding zone, the transformers', and a lane from bending straight to paint", () => {
    expect(FLOOR_ZONES).toEqual(["Cut", "Bending", "Welding", "ShotBlast", "Painting"]);
    expect(Object.keys(FLOOR_PLAN.zones).sort()).toEqual([...FLOOR_ZONES].sort());
    expect(FLOOR_ZONE_LABEL.Welding).toBe("Welding");
    // the transformers' welding took over the panels' old pad
    expect(FLOOR_PLAN.zones.Welding.pads).toHaveLength(3);
    expect(FLOOR_PLAN.zones.Welding.stand).toHaveLength(3);
    expect(FLOOR_PLAN.routes.map((r) => `${r.from}>${r.to}`)).toEqual([
      "Cut>Welding", "Cut>Bending", "Bending>Painting", "Welding>ShotBlast", "ShotBlast>Painting", "ShotBlast>Dispatch", "Painting>Dispatch",
    ]);
  });
  it("stands every bay's pieces inside the bay, clear of its machines and the paint lines", () => {
    const overlap = (a: FloorRect, b: FloorRect) => Math.abs(a.x - b.x) < (a.w + b.w) / 2 && Math.abs(a.z - b.z) < (a.d + b.d) / 2;
    // a crane rides over the floor and the door is a gap in a wall: neither takes floor
    const solid = FLOOR_PLAN.fixtures.filter((f) => f.kind !== "crane" && f.kind !== "door");
    for (const z of FLOOR_ZONES) {
      const { pads, stand } = FLOOR_PLAN.zones[z];
      for (const s of stand ?? pads) {
        expect(pads.some((p) => Math.abs(s.x - p.x) + s.w / 2 <= p.w / 2 + 1e-9 && Math.abs(s.z - p.z) + s.d / 2 <= p.d / 2 + 1e-9), z).toBe(true);
        for (const f of solid) expect(overlap(s, f), `${z} over a ${f.kind}`).toBe(false);
      }
    }
  });
  it("keeps every machine inside the building, each on a bay's floor", () => {
    const pads = FLOOR_ZONES.flatMap((z) => FLOOR_PLAN.zones[z].pads);
    for (const f of FLOOR_PLAN.fixtures) {
      // the truck waits outside, at the dispatch door
      if (f.kind === "truck") {
        expect(Math.abs(f.x) - f.w / 2).toBeGreaterThan(FLOOR_PLAN.w / 2);
        continue;
      }
      expect(Math.abs(f.x) + f.w / 2, f.kind).toBeLessThanOrEqual(FLOOR_PLAN.w / 2 + 0.2);
      if (f.kind === "crane" || f.kind === "door") continue;
      expect(pads.some((p) => Math.abs(f.x - p.x) + f.w / 2 <= p.w / 2 && Math.abs(f.z - p.z) + f.d / 2 <= p.d / 2), `${f.kind} at ${f.x},${f.z}`).toBe(true);
    }
  });
  it("lays every lot in its own bay", () => {
    const lots = floorLots([tr("MO-1", { TN: { cut: 30, weld: 20, shp: 12, paint: 6 }, CF: { cut: 9, weld: 9, shp: 9 } })], [lv("LV-1", { punch: 30, bend: 20, paint: 4 })]);
    const { pieces, drawn } = layFloor(FLOOR_PLAN, lots);
    expect(drawn).toEqual(lots.map((l) => l.qty));
    for (const p of pieces) {
      const zone = FLOOR_PLAN.zones[lots[p.lot].zone];
      expect((zone.stand ?? zone.pads).some((r) => Math.abs(p.x - r.x) <= r.w / 2 && Math.abs(p.z - r.z) <= r.d / 2), lots[p.lot].zone).toBe(true);
    }
  });
});

describe("how a lot looks", () => {
  it("reads a plan's paint as its colour, however it is written", () => {
    expect(ralHex("RAL-7035")).toBe("#c5c7c4");
    expect(ralHex("ral 7033")).toBe("#7f8274");
    expect(ralHex("7035")).toBe("#c5c7c4");
    expect(ralHex("RAL 9005")).toBe("#0e0e10");
    expect(ralHex("RAL-1234")).toBeNull();
    expect(ralHex("-")).toBeNull();
    expect(ralHex(null)).toBeNull();
    // the code after the word RAL, not a year before it; two bare codes name neither
    expect(ralCode("2026 spec, RAL 7033")).toBe("7033");
    expect(ralCode("7035 / 6011")).toBeNull();
    expect(ralCode("70351")).toBeNull();
  });
  it("gives a piece its bay's finish, a painted one its order's paint", () => {
    expect(FLOOR_ZONES.map((z) => FLOOR_ZONE_FINISH[z])).toEqual(["plate", "plate", "raw", "blasted", "painted"]);
    const lots = floorLots([tr("MO-1", { TN: { cut: 4, weld: 3, shp: 2, paint: 1 } }, { colorRal: "RAL-7033" }), tr("MO-2", { TC: { cut: 1, weld: 1, shp: 1, paint: 1 } })], []);
    const colour = (mo: string, zone: string) => lotColor(lots.find((l) => l.mo === mo && l.zone === zone)!, "real");
    expect(colour("MO-1", "Cut")).toBe(FLOOR_FINISH_COLOR.plate);
    expect(colour("MO-1", "Welding")).toBe(FLOOR_FINISH_COLOR.raw);
    expect(colour("MO-1", "ShotBlast")).toBe(FLOOR_FINISH_COLOR.blasted);
    expect(colour("MO-1", "Painting")).toBe("#7f8274");
    // an order whose plan names no paint takes the scene's own
    expect(colour("MO-2", "Painting")).toBe(FLOOR_FINISH_COLOR.painted);
  });
  it("paints a panel in its plan's paint too", () => {
    const [lot] = floorLots([], [lv("LV-1", { punch: 2, bend: 2, paint: 2 }, { colorRal: "RAL 7032" })]);
    expect(lotColor(lot, "real")).toBe("#b5b0a1");
  });
  it("keeps the paint as its RAL code, and says a lot's finish and paint in words", () => {
    const lots = floorLots([tr("MO-1", { TN: { cut: 2, weld: 1 } }, { colorRal: "ral 7033" }), tr("MO-2", { TC: { cut: 1 } }, { colorRal: "grey" })], []);
    expect(lots.map((l) => l.ral)).toEqual(["7033", null, "7033"]);
    expect(lotFinishWords(lots[2])).toEqual({ finish: "Welded, raw steel", paint: "RAL 7033" });
    expect(lotFinishWords(lots[1])).toEqual({ finish: "Cut sheet", paint: null });
  });
  it("gives each drawn piece its bay's finish", () => {
    const lots = floorLots([tr("MO-1", { TN: { cut: 2, weld: 1 } })], []);
    expect(layFloor(FLOOR_PLAN, lots).pieces.map((p) => `${lots[p.lot].zone} ${p.finish}`)).toEqual(["Cut plate", "Welding raw"]);
  });
  it("gives each piece its product's colour when asked", () => {
    const [lot] = floorLots([tr("MO-1", { TN: { cut: 1 } })], []);
    expect(lotColor(lot, "product")).toBe("var(--prod-1)");
  });
});
