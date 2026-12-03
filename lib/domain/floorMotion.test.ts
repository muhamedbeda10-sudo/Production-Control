import { describe, expect, it } from "vitest";
import { FLOOR_PLAN, FLOOR_ZONES, PACK, floorLots, type FloorLot, type FloorPoint as Point, type FloorRect, type FloorStop } from "./floor3d";
import { FORKLIFT, TRAILER, TRAILER_PARKED, assignRuns, floorRuns, forkliftPose, laneWay, parkBox, parkedForklifts, pointAlong, routeLength, stepForklifts, trailerLoad, trailerPose, type FloorRun, type Forklift, type ForkliftPose, type LanePlan } from "./floorMotion";

const FLOOR_ROUTES = FLOOR_PLAN.routes;

const lot = (zone: FloorLot["zone"], shape: FloorLot["shape"], qty: number, next: FloorStop, over: Partial<FloorLot> = {}): FloorLot =>
  ({ zone, line: "TR", mo: "MO-1", bom: "B-1", soi: null, spec: null, part: shape, item: shape, product: "Tank", shape, qty, next, ral: null, urgent: false, onHold: false, sinceISO: null, ageDays: null, late: 0, ...over });

describe("floorRuns", () => {
  it("finds work only on a lane whose bay holds pieces bound that way, carrying the largest lot's piece", () => {
    const lots = [lot("Cut", "KIT", 3, "Welding"), lot("Welding", "TC", 2, "ShotBlast"), lot("Welding", "TN", 9, "ShotBlast"), lot("ShotBlast", "CF", 4, "Dispatch"), lot("Cut", "SHEET", 5, "Bending", { line: "LV" })];
    const runs = floorRuns(FLOOR_ROUTES, lots).map((r) => `${FLOOR_ROUTES[r.route].from}>${FLOOR_ROUTES[r.route].to} ${r.shape} #${r.lot}`);
    expect(runs).toEqual(["Cut>Welding KIT #0", "Cut>Bending SHEET #4", "Welding>ShotBlast TN #2", "ShotBlast>Dispatch CF #3"]);
    expect(floorRuns(FLOOR_ROUTES, [])).toEqual([]);
  });
  it("moves nothing of an order on hold, and only the lots asked for", () => {
    const lots = [lot("Cut", "KIT", 9, "Welding", { onHold: true }), lot("Cut", "KIT", 2, "Welding"), lot("Welding", "TN", 4, "ShotBlast")];
    expect(floorRuns(FLOOR_ROUTES, lots).map((r) => r.lot)).toEqual([1, 2]);
    expect(floorRuns(FLOOR_ROUTES, lots, new Set([2])).map((r) => r.lot)).toEqual([2]);
    expect(floorRuns(FLOOR_ROUTES, lots, new Set([0]))).toEqual([]);
  });
  it("has a lane for every way a lot can go next", () => {
    const stages = { cut: 9, weld: 7, shp: 5, paint: 3, delivered: 1, excluded: false, eligible: true };
    const state = { required: 9, punch: 9, bend: 7, paint: 3, delivered: 1 };
    const lots = floorLots(
      [{ mo: "MO-1", bom: "B", soi: null, kva: null, colorRal: null, status: "open", urgent: false, onHold: false, required: 9, items: { CF: stages, TC: stages, TN: stages, CB: stages, AR: stages, MB: stages } }],
      [{ mo: "LV-1", bom: "B", soi: null, product: "USS", colorRal: null, status: "open", urgent: false, onHold: false, mbKind: null, state, parts: null }],
    );
    const ways = new Set(FLOOR_ROUTES.map((r) => `${r.from}>${r.to}`));
    expect(lots.length).toBeGreaterThan(20);
    for (const l of lots) expect(ways, `${l.line} ${l.part} at ${l.zone}`).toContain(`${l.zone}>${l.next}`);
  });
});

/** Whether a leg, as wide as `half` each side, runs through a patch of floor. */
/** Half a forklift's width, and how far its body reaches back and forward of where it is — its forks left out. */
const { half: HALF, back: BACK } = FORKLIFT.body;
const NOSE = 0.75;
const crosses = (a: Point, b: Point, r: FloorRect, half = HALF) => {
  const steps = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 0.1);
  for (let i = 0; i <= steps; i++) {
    const x = a[0] + ((b[0] - a[0]) * i) / steps, z = a[1] + ((b[1] - a[1]) * i) / steps;
    if (Math.abs(x - r.x) < r.w / 2 + half && Math.abs(z - r.z) < r.d / 2 + half) return true;
  }
  return false;
};
const stands = FLOOR_ZONES.flatMap((z) => (FLOOR_PLAN.zones[z].stand ?? FLOOR_PLAN.zones[z].pads).map((r) => ({ what: `${z}'s pieces`, r })));
// a crane rides overhead; a door is a gap, crossed between its posts
const machines = FLOOR_PLAN.fixtures.filter((f) => f.kind !== "crane" && f.kind !== "door").map((f) => ({ what: `a ${f.kind}`, r: f as FloorRect }));
const parked = FLOOR_PLAN.parking.map((p) => ({ what: "a parked forklift", r: parkBox(p) }));

describe("the lanes on the plan", () => {
  it("keep clear of every bay's pieces, every machine and the forklifts' parking", () => {
    for (const route of FLOOR_ROUTES) for (let i = 1; i < route.path.length; i++) {
      for (const { what, r } of [...stands, ...machines, ...parked]) expect(crosses(route.path[i - 1], route.path[i], r), `${route.from}>${route.to} leg ${i} through ${what}`).toBe(false);
    }
  });
  it("pass a door between its posts", () => {
    const doors = FLOOR_PLAN.fixtures.filter((f) => f.kind === "door");
    const hall = doors.find((d) => !d.turn)!;
    const out = doors.find((d) => d.turn)!;
    for (const route of FLOOR_ROUTES) for (let i = 1; i < route.path.length; i++) {
      const [a, b] = [route.path[i - 1], route.path[i]];
      // crossing the fabrication hall's wall line, or the outer wall
      if ((a[1] - hall.z) * (b[1] - hall.z) < 0) expect(Math.abs(a[0] - hall.x), `${route.from}>${route.to}`).toBeLessThan(hall.w / 2 - 0.8);
      if ((a[0] - out.x) * (b[0] - out.x) < 0) expect(Math.abs(a[1] - out.z), `${route.from}>${route.to}`).toBeLessThan(out.d / 2 - 0.8);
    }
  });
  it("start at the bay they leave and stay inside the building until the dispatch door", () => {
    for (const route of FLOOR_ROUTES) {
      const [x, z] = route.path[0];
      expect(FLOOR_PLAN.zones[route.from].pads.some((p) => Math.abs(x - p.x) <= p.w / 2 + 1.2 && Math.abs(z - p.z) <= p.d / 2 + 1.2), `${route.from}>${route.to}`).toBe(true);
      const inside = route.to === "Dispatch" ? route.path.slice(0, -1) : route.path;
      for (const [px, pz] of inside) expect(Math.abs(px) < FLOOR_PLAN.w / 2 && Math.abs(pz) < FLOOR_PLAN.d / 2).toBe(true);
    }
  });
  it("park the forklifts inside the plant, clear of every bay and machine and of each other", () => {
    expect(FLOOR_PLAN.parking).toHaveLength(2);
    const bays = FLOOR_ZONES.flatMap((z) => FLOOR_PLAN.zones[z].pads);
    FLOOR_PLAN.parking.forEach((p, i) => {
      const box = parkBox(p);
      const hits = (r: FloorRect) => Math.abs(box.x - r.x) < (box.w + r.w) / 2 && Math.abs(box.z - r.z) < (box.d + r.d) / 2;
      expect(Math.abs(box.x) + box.w / 2 < FLOOR_PLAN.w / 2 && Math.abs(box.z) + box.d / 2 < FLOOR_PLAN.d / 2).toBe(true);
      expect([...bays, ...machines.map((m) => m.r)].some(hits), `spot ${i}`).toBe(false);
      for (const q of FLOOR_PLAN.parking.slice(i + 1)) expect(hits(parkBox(q))).toBe(false);
    });
  });
});

describe("laneWay", () => {
  const way = (from: number, to: number) => laneWay(FLOOR_PLAN, FLOOR_ROUTES[from].path.at(-1)!, FLOOR_ROUTES[to].path[0]);
  it("joins every lane's end to every lane's start along the lanes' own legs", () => {
    const onALane = (a: Point, b: Point) => FLOOR_ROUTES.some((r) => r.path.some((p, i) => {
      if (i === 0) return false;
      const q = r.path[i - 1];
      const len = Math.hypot(p[0] - q[0], p[1] - q[1]);
      const on = (c: Point) => Math.abs(Math.hypot(c[0] - q[0], c[1] - q[1]) + Math.hypot(p[0] - c[0], p[1] - c[1]) - len) < 1e-6;
      return on(a) && on(b);
    }));
    FLOOR_ROUTES.forEach((from, i) => FLOOR_ROUTES.forEach((to, j) => {
      const w = way(i, j);
      expect(w[0], `${i}>${j}`).toEqual(from.path.at(-1));
      expect(w.at(-1), `${i}>${j}`).toEqual(to.path[0]);
      for (let k = 1; k < w.length; k++) expect(onALane(w[k - 1], w[k]), `${i}>${j} leg ${k}`).toBe(true);
    }));
  });
  it("takes the shortest way: back up a lane to its own start, one point where a lane starts where another ended", () => {
    FLOOR_ROUTES.forEach((r, i) => expect(routeLength(way(i, i)), `${r.from}>${r.to}`).toBeLessThanOrEqual(routeLength(r.path) + 1e-9));
    // Welding > Shot Blast ends where Shot Blast > Painting starts
    expect(way(3, 4)).toEqual([FLOOR_ROUTES[4].path[0]]);
    // a lane's leg that passes over another lane's point meets it there: painted pieces' lane starts on the core frames' way out
    expect(way(4, 6)).toEqual([FLOOR_ROUTES[4].path.at(-1), FLOOR_ROUTES[6].path[0]]);
    expect(laneWay(FLOOR_PLAN, [0, 0], FLOOR_ROUTES[0].path[0])).toEqual([]);
  });
});

describe("the forklifts", () => {
  const S = FORKLIFT.side;
  // two lanes round a corner, the parking up the plan from the first lane's start
  const plan: LanePlan = {
    routes: [{ from: "Cut", to: "Welding", path: [[0, 0], [0, 6], [9, 6]] }, { from: "Welding", to: "ShotBlast", path: [[9, 6], [9, 12]] }],
    parking: [[S, -6], [S - 3, -6]],
  };
  const run = (route: number, lot = route): FloorRun => ({ route, lot, shape: "TN" });
  const drive = 15 / FORKLIFT.speed;
  const P = FORKLIFT.pause;
  /** A forklift `t` seconds into its round, its way there behind it. */
  const at = (f: Forklift, t: number) => forkliftPose({ ...f, clock: f.leadFor + t });
  const send = (p: LanePlan, runs: FloorRun[]) => assignRuns(p, parkedForklifts(p), runs);
  const ALL = FLOOR_ROUTES.map((_, i) => run(i));

  it("measures a lane and finds a point along it", () => {
    const path = plan.routes[0].path;
    expect(routeLength(path)).toBe(15);
    expect(pointAlong(path, 3)).toEqual([0, 3]);
    expect(pointAlong(path, 9)).toEqual([3, 6]);
    expect(pointAlong(path, 99)).toEqual([9, 6]);
    expect(pointAlong(path, -1)).toEqual([0, 0]);
  });
  it("are as many as the parking spots, sharing the lanes with work in the plan's order", () => {
    const lanes = (runs: FloorRun[]) => send(FLOOR_PLAN, runs).map((f) => f.jobs.map((j) => j.route));
    expect(lanes(ALL)).toEqual([[0, 1, 2, 3], [4, 5, 6]]);
    expect(lanes([run(1), run(3), run(6)])).toEqual([[1, 3], [6]]);
    expect(lanes([run(5)])).toEqual([[5], []]);
    expect(lanes([])).toEqual([[], []]);
  });
  it("stand parked, nose up the plan, with no lane to serve", () => {
    let trucks = send(plan, [run(0)]);
    const parked = { x: S - 3, z: -6, heading: FORKLIFT.parked, lift: 0, job: null };
    expect(forkliftPose(trucks[1])).toEqual(parked);
    for (let i = 0; i < 300; i++) trucks = stepForklifts(trucks, 0.1);
    expect(forkliftPose(trucks[1])).toEqual(parked);
    // the other one has left its spot
    expect(forkliftPose(trucks[0]).z).toBeGreaterThan(-3);
  });
  it("lift a piece at a lane's start, carry it down the lane on its right, set it down and drive back empty", () => {
    const [f] = send(plan, [run(0)]);
    expect(f.roundFor).toBeCloseTo(2 * (drive + P));
    // it came back up the lane, facing −z: the piece goes up, then it turns to the lane
    const lifting = at(f, P / 4);
    expect(lifting).toMatchObject({ lift: 0.5, job: 0 });
    expect(Math.cos(lifting.heading)).toBeCloseTo(-1);
    expect(lifting.x).toBeCloseTo(S);
    expect(lifting.z).toBeCloseTo(0);
    expect(at(f, (P * 3) / 4)).toMatchObject({ lift: 1 });
    // half way round its turn
    expect(Math.cos(at(f, (P * 3) / 4).heading)).toBeCloseTo(0);
    // heading +z on the first leg, right of its middle
    const out = at(f, P + 2);
    expect(out).toMatchObject({ lift: 1, job: 0 });
    expect(out.heading).toBeCloseTo(0);
    expect(out.x).toBeCloseTo(-S);
    expect(out.z).toBeCloseTo(3);
    // at the end it sets the piece down, then turns round
    const down = at(f, P + drive + P / 4);
    expect(down).toMatchObject({ lift: 0.5, job: 0 });
    expect(down.heading).toBeCloseTo(Math.PI / 2);
    expect(down.x).toBeCloseTo(9);
    expect(down.z).toBeCloseTo(6 + S);
    expect(at(f, P + drive + (P * 3) / 4)).toMatchObject({ lift: 0, job: null });
    // facing −x on the way back, on the lane's other side
    const back = at(f, 2 * P + drive + 2);
    expect(back).toMatchObject({ lift: 0, job: null });
    expect(back.heading).toBeCloseTo(-Math.PI / 2);
    expect(back.x).toBeCloseTo(6);
    expect(back.z).toBeCloseTo(6 - S);
  });
  it("turn into a corner, and go round again", () => {
    const [f] = send(plan, [run(0)]);
    expect(at(f, P + 6 / FORKLIFT.speed).heading).toBeCloseTo(Math.PI / 4);
    const again = at(f, f.roundFor + 1), first = at(f, 1);
    expect(again.x).toBeCloseTo(first.x);
    expect(again.z).toBeCloseTo(first.z);
    expect(Math.cos(again.heading - first.heading)).toBeCloseTo(1);
  });
  it("carry each lane's own piece, and drive straight on where a lane starts at the last one's end", () => {
    const [f] = assignRuns(plan, parkedForklifts(plan).slice(0, 1), [run(0, 7), run(1, 8)]);
    expect(f.jobs.map((j) => j.lot)).toEqual([7, 8]);
    // set down at the corner and turned to the next lane, it lifts the next piece without turning again
    const second = P + drive + P;
    expect(at(f, second + P - 0.01)).toMatchObject({ lift: 1, job: 1 });
    expect(at(f, second + P - 0.01).heading).toBeCloseTo(0);
    expect(at(f, second + P + 1)).toMatchObject({ job: 1 });
    // then empty, the short way back to the first lane's start: 21 m, with a turn on the spot at neither corner
    expect(at(f, second + P + 6 / FORKLIFT.speed + P + 1)).toMatchObject({ job: null });
    expect(f.roundFor).toBeCloseTo(4 * P + (15 + 6 + 21) / FORKLIFT.speed);
  });
  it("back out of the parking and drive to their first lane, and back into it when the work is gone", () => {
    let [f] = send(plan, [run(0)]);
    // parked until it moves, then backing: nose still up the plan, going down it
    expect(forkliftPose(f)).toMatchObject({ x: S, z: -6, job: null });
    [f] = stepForklifts([f], 1);
    const backing = forkliftPose(f);
    expect(backing.x).toBeCloseTo(S);
    expect(backing.z).toBeCloseTo(-6 + FORKLIFT.speed);
    expect(Math.cos(backing.heading - FORKLIFT.parked)).toBeCloseTo(1);
    // its way there ends where its round starts, facing as the round would have it
    const there = forkliftPose({ ...f, clock: f.leadFor }), round = at(f, 0);
    expect(there.x).toBeCloseTo(round.x);
    expect(there.z).toBeCloseTo(round.z);
    // the work gone, it drives back and stands parked
    [f] = assignRuns(plan, [{ ...f, clock: f.leadFor + P + 3 }], []);
    expect(f.round).toEqual([]);
    expect(f.leadFor).toBeGreaterThan(3);
    expect(forkliftPose({ ...f, clock: f.leadFor })).toEqual({ x: S, z: -6, heading: FORKLIFT.parked, lift: 0, job: null });
  });
  it("keep their place when given the same lanes again, whatever lot is carried down them", () => {
    let trucks = send(FLOOR_PLAN, ALL);
    for (let i = 0; i < 400; i++) trucks = stepForklifts(trucks, 0.1);
    const again = assignRuns(FLOOR_PLAN, trucks, ALL.map((r) => ({ ...r, lot: r.lot + 10 })));
    expect(again.map(forkliftPose)).toEqual(trucks.map(forkliftPose));
    expect(again[0].jobs[0].lot).toBe(10);
  });

  /** The plant's forklifts driven through one set of lanes after another, `seconds` each: every pose on the way. */
  function driven(sets: FloorRun[][], seconds: number, each: (poses: ForkliftPose[], trucks: Forklift[], t: number) => void) {
    let trucks = parkedForklifts(FLOOR_PLAN);
    let t = 0;
    for (const runs of sets) {
      trucks = assignRuns(FLOOR_PLAN, trucks, runs);
      for (let i = 0; i < seconds * 10; i++, t += 0.1) {
        each(trucks.map(forkliftPose), trucks, t);
        trucks = stepForklifts(trucks, 0.1);
      }
    }
    return trucks;
  }
  // the bay picked, the search, the lines left out: the lanes with work come and go
  const SETS = [ALL, [ALL[0], ALL[1]], [ALL[4], ALL[5], ALL[6]], [], [ALL[2]], ALL, [ALL[3], ALL[6]], [ALL[5]], [ALL[1], ALL[2], ALL[3], ALL[4]], []];

  it("never jump, whatever lanes come and go: every way on the plan is driven a step at a time", () => {
    let last: ForkliftPose[] | null = null;
    const jumps: string[] = [];
    driven(SETS, 47, (poses, _, t) => {
      poses.forEach((now, k) => {
        if (!last) return;
        // its speed, and the swing of a turn
        if (Math.hypot(now.x - last[k].x, now.z - last[k].z) >= 0.5) jumps.push(`forklift ${k} at ${t.toFixed(1)}s`);
        if (Math.cos(now.heading - last[k].heading) <= 0.85) jumps.push(`forklift ${k} turning at ${t.toFixed(1)}s`);
      });
      last = poses;
    });
    expect(jumps).toEqual([]);
  });
  it("end up parked when the work is gone, and are never held up for good", () => {
    const trucks = driven([ALL, []], 240, () => {});
    expect(trucks.map(forkliftPose)).toEqual(FLOOR_PLAN.parking.map(([x, z]) => ({ x, z, heading: FORKLIFT.parked, lift: 0, job: null })));
    // with work for both, both get round: a round and more in the time two rounds take
    const busy = driven([ALL], 600, () => {});
    for (const f of busy) expect(f.clock - f.leadFor, `lanes ${f.jobs.map((j) => j.route)}`).toBeGreaterThan(f.roundFor);
  });
  /** The corners of a truck's own body — its forks left out — where it stands. */
  const chassis = (p: ForkliftPose): Point[] => {
    const sin = Math.sin(p.heading), cos = Math.cos(p.heading);
    return ([[-HALF, -BACK], [HALF, -BACK], [HALF, NOSE], [-HALF, NOSE]] as const).map(([side, along]) => [p.x + cos * side + sin * along, p.z - sin * side + cos * along]);
  };
  const overlap = (a: Point[], b: Point[]) => [a, b].every((box) => box.every(([x1, z1], i) => {
    const [x2, z2] = box[(i + 1) % box.length];
    const across = (p: Point) => p[0] * (z2 - z1) - p[1] * (x2 - x1);
    const as = a.map(across), bs = b.map(across);
    return Math.max(...as) >= Math.min(...bs) && Math.max(...bs) >= Math.min(...as);
  }));
  it("give way to each other: with work that stays, the two never stand in each other", () => {
    let nearest = Infinity, hits = 0;
    driven([ALL, [ALL[0], ALL[1]], [ALL[2], ALL[4]], [ALL[0], ALL[3], ALL[5], ALL[6]], [ALL[1], ALL[2], ALL[3], ALL[4]]], 300, (poses) => {
      nearest = Math.min(nearest, Math.hypot(poses[0].x - poses[1].x, poses[0].z - poses[1].z));
      if (overlap(chassis(poses[0]), chassis(poses[1]))) hits++;
    });
    expect(hits).toBe(0);
    // no nearer than a truck is wide: passing on a lane, each on its right, they are 1.4 m apart
    expect(nearest).toBeGreaterThan(2 * HALF);
  });
  it("give way to each other while the work comes and goes: sent off their lanes half way, they brush at most, and seldom", () => {
    let hits = 0, steps = 0;
    const every: FloorRun[][] = Array.from({ length: 128 }, (_, mask) => ALL.filter((_, i) => mask & (1 << i)));
    // long enough for most of a round, and far too short for one
    for (const seconds of [45, 17]) driven(every, seconds, (poses) => {
      steps++;
      if (overlap(chassis(poses[0]), chassis(poses[1]))) hits++;
    });
    // of every thousand moments, less than one
    expect(hits / steps).toBeLessThan(0.001);
    // 128 fleets driven twice: seconds of work on a busy CI runner
  }, 30_000);
  it("keep clear, on their side of the lane, of every machine, each other's parking and where the pieces stand", () => {
    // where a bay's pieces stand: inside its patch by the margin the layout keeps
    const pieces = stands.map(({ what, r }) => ({ what, r: { ...r, w: r.w - 2 * PACK.margin, d: r.d - 2 * PACK.margin } }));
    const inside = (x: number, z: number, r: FloorRect) => Math.abs(x - r.x) < r.w / 2 + HALF && Math.abs(z - r.z) < r.d / 2 + HALF;
    // the trailer in the yard is where the pieces go: the forks reach its bed
    const fixed = machines.filter((m) => m.what !== "a truck");
    // the other's truck where it parks: as wide as a truck in its box
    const others = parked.map(({ r }) => ({ ...r, w: 2 * HALF }));
    const hits: string[] = [];
    driven(SETS, 47, (poses, trucks, t) => {
      poses.forEach((p, k) => {
        // standing at a lane's end its forks are under the pieces: on the move it is clear of them
        const moving = trucks[k].clock > 0 && p.lift === (p.job === null ? 0 : 1);
        for (const { what, r } of moving ? [...fixed, ...pieces] : fixed) if (inside(p.x, p.z, r)) hits.push(`forklift ${k} in ${what} at ${t.toFixed(1)}s`);
        others.forEach((r, spot) => { if (spot !== k && inside(p.x, p.z, r)) hits.push(`forklift ${k} in the other's parking at ${t.toFixed(1)}s`); });
      });
    });
    expect(hits).toEqual([]);
  });
});

describe("the trailer", () => {
  it("is loaded with the pieces the lanes bring to the delivery door, turn about", () => {
    const lots = [lot("ShotBlast", "CF", 4, "Dispatch"), lot("Painting", "TN", 9, "Dispatch"), lot("Cut", "KIT", 3, "Welding")];
    const runs = floorRuns(FLOOR_ROUTES, lots);
    expect(trailerLoad(FLOOR_ROUTES, runs).map((r) => r.shape)).toEqual(["CF", "TN", "CF", "TN"]);
    // nothing bound for the door: an empty bed
    expect(trailerLoad(FLOOR_ROUTES, floorRuns(FLOOR_ROUTES, [lots[2]]))).toEqual([]);
  });
  it("stands loaded at the door while the floor stands still", () => {
    expect(TRAILER_PARKED).toEqual({ offset: 0, load: TRAILER.slots, here: true });
  });
  it("drives in, is loaded a piece at a time, drives off loaded, and the next comes", () => {
    expect(trailerPose(0)).toEqual({ offset: -TRAILER.run, load: 0, here: true });
    const coming = trailerPose(TRAILER.arrive / 2);
    expect(coming.offset).toBeLessThan(0);
    expect(coming.offset).toBeGreaterThan(-TRAILER.run);
    const loads = [0, 0.21, 0.41, 0.61, 0.81, 0.99].map((k) => trailerPose(TRAILER.arrive + k * TRAILER.load));
    expect(loads.every((p) => p.offset === 0 && p.here)).toBe(true);
    expect(loads.map((p) => p.load)).toEqual([0, 1, 2, 3, 4, 4]);
    const off = trailerPose(TRAILER.arrive + TRAILER.load + TRAILER.leave / 2);
    expect(off).toMatchObject({ load: TRAILER.slots, here: true });
    expect(off.offset).toBeGreaterThan(0);
    expect(trailerPose(TRAILER.arrive + TRAILER.load + TRAILER.leave + 1)).toMatchObject({ load: 0, here: false });
    const round = TRAILER.arrive + TRAILER.load + TRAILER.leave + TRAILER.away;
    expect(trailerPose(round + 3)).toEqual(trailerPose(3));
  });
});
