// What MOVES on the 3D Floor (/floor): the plant's forklifts — as many as it
// has parking spots, two — carrying a bay's finished pieces on to the next one.
// A lane of the plan (FLOOR_PLAN.routes in lib/domain/floor3d.ts) joins two
// bays, or a bay and the delivery door, and has work only while the bay it
// leaves holds pieces bound that way: it shows where the pieces go NEXT. The
// forklifts share the lanes that have work between them, each going round its
// own — a piece carried down a lane, then empty along the lanes to the next.
// At the delivery door a trailer is loaded and driven off — delivery, as the
// floor shows it. Nothing moves in the records; the figures beside the scene are the Plan Trackers'
// own. Pure — the scene (components/floorMovers.ts) draws what this says.

import type { FloorLot, FloorPlan, FloorPoint, FloorRect, FloorRoute, FloorShape } from "./floor3d";

/** A lane with work: its index among the plan's, and the piece carried down
 *  it — the largest lot bound that way. */
export interface FloorRun {
  route: number;
  lot: number;
  shape: FloorShape;
}

/** The lanes with something to carry: every lane whose bay holds pieces bound
 *  for the lane's end, with the largest such lot's piece. An order on hold
 *  moves nothing; `only` keeps the work to some of the lots, by their index
 *  (the ones lit on the scene) — null for every lot. */
export function floorRuns(routes: readonly FloorRoute[], lots: readonly FloorLot[], only: ReadonlySet<number> | null = null): FloorRun[] {
  return routes.flatMap((r, route) => {
    let best = -1;
    lots.forEach((l, i) => {
      if (l.onHold || (only && !only.has(i))) return;
      if (l.zone === r.from && l.next === r.to && (best < 0 || l.qty > lots[best].qty)) best = i;
    });
    return best < 0 ? [] : [{ route, lot: best, shape: lots[best].shape }];
  });
}

/** How a forklift drives: metres a second, the seconds a stop takes (half to
 *  lift or set down, half to turn), how far ahead it looks to turn into a
 *  corner, and how far right of a lane's middle it keeps — so two that meet
 *  pass each other. Parked, it stands nose up the plan (`parked`, its
 *  heading). A corner sharper than `sharp` is turned on the spot. Its `body`
 *  is the room it takes on the floor, in metres from where it is: half its
 *  width, to its back, to the tips of its forks, and the room it leaves
 *  another — less than the two keep apart passing on a lane. It gives way to
 *  another it would run into at one of the moments it `sees` ahead, in seconds. */
export const FORKLIFT = {
  speed: 1.5, pause: 3, look: 0.7, side: 0.7, parked: Math.PI, sharp: 1.75,
  body: { half: 0.55, back: 1.4, front: 2.05, room: 0.12 },
  sees: [0.4, 0.8, 1.2, 1.6, 2, 2.4],
} as const;

/** The box painted on the floor for the parking spot a forklift stands at, nose up the plan
 *  (FORKLIFT.parked): its body, with room to walk round it. */
export function parkBox([x, z]: FloorPoint): FloorRect {
  const { half, back, front } = FORKLIFT.body;
  const behind = back + 0.2, ahead = front + 0.25;
  return { x, z: z + (behind - ahead) / 2, w: 2 * half + 0.7, d: behind + ahead };
}

/** How far into a round of `round` seconds the moment `t` is, whatever `t`'s sign. */
const phase = (t: number, round: number) => ((t % round) + round) % round;

const span = (a: FloorPoint, b: FloorPoint) => Math.hypot(b[0] - a[0], b[1] - a[1]);
/** The way from `a` to `b`, in radians from +z towards +x (three.js's rotation.y). */
const headingOf = (a: FloorPoint, b: FloorPoint) => Math.atan2(b[0] - a[0], b[1] - a[1]);

/** A lane's length, in metres — measured once a lane. */
const lengths = new WeakMap<readonly FloorPoint[], number>();
export function routeLength(path: readonly FloorPoint[]): number {
  let len = lengths.get(path);
  if (len === undefined) {
    len = 0;
    for (let i = 1; i < path.length; i++) len += span(path[i - 1], path[i]);
    lengths.set(path, len);
  }
  return len;
}

/** The point `s` metres along a lane (held at its ends). */
export function pointAlong(path: readonly FloorPoint[], s: number): FloorPoint {
  let left = Math.max(0, s);
  for (let i = 1; i < path.length; i++) {
    const [ax, az] = path[i - 1], [bx, bz] = path[i];
    const seg = span(path[i - 1], path[i]);
    if (left <= seg || i === path.length - 1) {
      const k = seg === 0 ? 0 : Math.min(1, left / seg);
      return [ax + (bx - ax) * k, az + (bz - az) * k];
    }
    left -= seg;
  }
  return path[0];
}

// ------------------------------------------------------- the lanes as a web

/** What the forklifts drive on: the plan's lanes and its parking spots. */
export type LanePlan = Pick<FloorPlan, "routes" | "parking">;

/** The lanes' points, each joined to the ones a leg takes it to — and each
 *  parking spot joined to the nearest point of a lane. */
interface LaneWeb {
  points: FloorPoint[];
  at: Map<string, number>;
  links: { to: number; len: number }[][];
  /** Where each parking spot's own way ends (pointKey): a forklift backs out of it. */
  parks: Set<string>;
}
const pointKey = (p: FloorPoint) => `${p[0]}|${p[1]}`;
const webs = new WeakMap<LanePlan, LaneWeb>();

/** To the right of a heading: where a forklift keeps, off the middle of its way. */
const rightOf = (heading: number): FloorPoint => [-Math.cos(heading), Math.sin(heading)];
/** Where a parking spot's way ends: the truck stands to its right, as on any lane. */
function parkEnd(park: FloorPoint): FloorPoint {
  const [rx, rz] = rightOf(FORKLIFT.parked);
  return [park[0] - FORKLIFT.side * rx, park[1] - FORKLIFT.side * rz];
}
/** The point `k` of the way from a to b (0 at a, 1 at b) — an end as the very point it is, so it stays one point of the web. */
const partWay = (a: FloorPoint, b: FloorPoint, k: number): FloorPoint => (k === 0 ? a : k === 1 ? b : [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k]);
/** The point of the leg a–b nearest to `p`. */
function nearestOn(a: FloorPoint, b: FloorPoint, p: FloorPoint): FloorPoint {
  const dx = b[0] - a[0], dz = b[1] - a[1];
  return partWay(a, b, Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dz) / (dx * dx + dz * dz || 1))));
}
/** Where the leg a–b crosses the line straight back from a parking spot's end — null where it does not. */
function behindOn(a: FloorPoint, b: FloorPoint, end: FloorPoint): FloorPoint | null {
  // straight back from the way it stands parked
  const ux = -Math.sin(FORKLIFT.parked), uz = -Math.cos(FORKLIFT.parked);
  const dx = b[0] - a[0], dz = b[1] - a[1];
  const cross = ux * dz - uz * dx;
  if (Math.abs(cross) < 1e-9) return null;
  const k = (ux * (a[1] - end[1]) - uz * (a[0] - end[0])) / -cross;
  const back = ((a[0] - end[0]) * dz - (a[1] - end[1]) * dx) / cross;
  return k < 0 || k > 1 || back <= 0 ? null : partWay(a, b, k);
}

/** Every lane's points joined along the lanes' legs — a leg that passes over
 *  another lane's point is joined to it there, so the lanes meet where they
 *  cross on the floor — and each parking spot joined to the lane behind it.
 *  Built once a plan. */
function laneWeb(plan: LanePlan): LaneWeb {
  let web = webs.get(plan);
  if (web) return web;
  const points: FloorPoint[] = [];
  const at = new Map<string, number>();
  const add = (p: FloorPoint) => {
    const had = at.get(pointKey(p));
    if (had !== undefined) return had;
    at.set(pointKey(p), points.length);
    points.push(p);
    return points.length - 1;
  };
  const legs = plan.routes.flatMap((r) => r.path.slice(1).map((b, i): [FloorPoint, FloorPoint] => [r.path[i], b]));
  for (const [a, b] of legs) { add(a); add(b); }
  // a parking spot's way: straight back from its end to the first lane behind it, so it
  // backs out as it stands — or, with no lane behind it, to the nearest point of any
  const nearest = (end: FloorPoint, of: FloorPoint[]) => of.reduce((best, p) => (span(end, p) < span(end, best) ? p : best));
  const spurs = legs.length ? plan.parking.map((park) => {
    const end = parkEnd(park);
    const behind = legs.map(([a, b]) => behindOn(a, b, end)).filter((p) => p !== null);
    const via = nearest(end, behind.length ? behind : legs.map(([a, b]) => nearestOn(a, b, end)));
    return [add(via), add(end)] as const;
  }) : [];
  const links: LaneWeb["links"] = points.map(() => []);
  const join = (a: number, b: number) => {
    if (a === b || links[a].some((l) => l.to === b)) return;
    const len = span(points[a], points[b]);
    links[a].push({ to: b, len });
    links[b].push({ to: a, len });
  };
  const parks = new Set(spurs.map(([, end]) => pointKey(points[end])));
  for (const [a, b] of legs) {
    const len = span(a, b);
    // the points this leg passes over, in the order it passes them — a parking spot's end is reached by its own way alone
    const on = points.flatMap((p, n) => (!parks.has(pointKey(p)) && Math.abs(span(a, p) + span(p, b) - len) < 1e-6 ? [{ n, s: span(a, p) }] : [])).sort((x, y) => x.s - y.s);
    for (let j = 1; j < on.length; j++) join(on[j - 1].n, on[j].n);
  }
  for (const [via, end] of spurs) join(via, end);
  web = { points, at, links, parks };
  webs.set(plan, web);
  return web;
}

/** The shortest way along the lanes from one of their points to another, both
 *  included (one point where they are the same) — [] where no lane joins them.
 *  A parking spot's own way is taken only to that spot, or from it. */
export function laneWay(plan: LanePlan, from: FloorPoint, to: FloorPoint): FloorPoint[] {
  const web = laneWeb(plan);
  const start = web.at.get(pointKey(from)), end = web.at.get(pointKey(to));
  if (start === undefined || end === undefined) return [];
  const far = web.points.map(() => Infinity);
  const via = web.points.map(() => -1);
  const done = web.points.map(() => false);
  far[start] = 0;
  for (;;) {
    let n = -1;
    for (let i = 0; i < far.length; i++) if (!done[i] && far[i] < Infinity && (n < 0 || far[i] < far[n])) n = i;
    if (n < 0 || n === end) break;
    done[n] = true;
    for (const l of web.links[n]) {
      if (far[n] + l.len < far[l.to]) {
        far[l.to] = far[n] + l.len;
        via[l.to] = n;
      }
    }
  }
  if (far[end] === Infinity) return [];
  const way: FloorPoint[] = [];
  for (let n = end; n >= 0; n = via[n]) way.unshift(web.points[n]);
  return way;
}

// ------------------------------------------------------------ the forklifts

/** A stretch of a forklift's way: a drive along the lanes — carrying a lane's
 *  piece or empty, nose first or backing — or a stop where it stands: a piece
 *  lifted (or set down) and then the turn from the way it came to the way it
 *  goes, or a turn alone. `job` is the lane whose piece is on its forks, by its place among the forklift's. */
type ForkliftStep =
  | { kind: "drive"; path: readonly FloorPoint[]; job: number | null; reverse: boolean; seconds: number }
  | { kind: "lift" | "drop" | "turn"; at: FloorPoint; job: number | null; from: number; to: number; seconds: number };

/** One of the plant's forklifts: the lanes it serves, and where it is on its way round them. */
export interface Forklift {
  /** Where it stands parked. */
  park: FloorPoint;
  /** The lanes it serves, in the order it goes round them — none: it parks. */
  jobs: readonly FloorRun[];
  /** Its way from where it was to where its round starts (or to its parking), driven once. */
  lead: readonly ForkliftStep[];
  /** Its round of its lanes, driven again and again. */
  round: readonly ForkliftStep[];
  /** The seconds the lead and one round take. */
  leadFor: number;
  roundFor: number;
  /** The seconds it has been on its way since it took these lanes — it stands still while it gives way. */
  clock: number;
}

/** The turn from one heading to another, the short way round. */
function turnBy(from: number, to: number): number {
  const d = phase(to - from, 2 * Math.PI);
  return d > Math.PI + 1e-9 ? d - 2 * Math.PI : d;
}

/** A turn on the spot — no step at all where the two headings are as good as one. */
function turnAt(at: FloorPoint, from: number, to: number, job: number | null = null): ForkliftStep[] {
  const by = Math.abs(turnBy(from, to));
  return by < 0.02 ? [] : [{ kind: "turn", at, job, from, to, seconds: (by / Math.PI) * (FORKLIFT.pause / 2) }];
}

/** The way along `points` as steps, and the headings it starts and ends on
 *  (null where it goes nowhere): one drive while the way bends gently, a turn
 *  on the spot at a corner sharper than FORKLIFT.sharp. A forklift goes nose
 *  first, but backs out of its parking spot — and goes on backing where it was (`backing`). */
function wayOf(web: LaneWeb, points: readonly FloorPoint[], job: number | null, backing = false): { steps: ForkliftStep[]; first: number | null; last: number | null } {
  // the stretches driven in one go, each with the heading of its last leg
  const runs: { path: FloorPoint[]; reverse: boolean; heading: number }[] = [];
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1], b = points[i];
    if (span(a, b) < 1e-9) continue;
    const run = runs[runs.length - 1];
    const reverse = web.parks.has(pointKey(a)) || (backing && !run);
    const heading = headingOf(a, b) + (reverse ? Math.PI : 0);
    if (run && run.reverse === reverse && Math.abs(turnBy(run.heading, heading)) <= FORKLIFT.sharp) {
      run.path.push(b);
      run.heading = heading;
    } else {
      runs.push({ path: [a, b], reverse, heading });
    }
  }
  const drives = runs.map((r): ForkliftStep => ({ kind: "drive", path: r.path, job, reverse: r.reverse, seconds: routeLength(r.path) / FORKLIFT.speed }));
  // the headings a drive really starts and ends on: near a corner it is already turning into it
  const starts = drives.map((d) => stepPose(d, 0).heading), ends = drives.map((d) => stepPose(d, d.seconds).heading);
  const steps = drives.flatMap((d, i) => (i === 0 ? [d] : [...turnAt(runs[i].path[0], ends[i - 1], starts[i], job), d]));
  return { steps, first: starts[0] ?? null, last: ends[ends.length - 1] ?? null };
}

const secondsOf = (steps: readonly ForkliftStep[]) => steps.reduce((s, x) => s + x.seconds, 0);

/** A forklift's round of its lanes: at each it lifts a piece, carries it down
 *  the lane, sets it down, and drives empty the shortest way along the lanes
 *  to the next (back up its own lane, where it serves one). */
function roundOf(plan: LanePlan, jobs: readonly FloorRun[]): ForkliftStep[] {
  const web = laneWeb(plan);
  const lanes = jobs.map((j) => plan.routes[j.route].path);
  const ways = lanes.map((lane, i) => wayOf(web, laneWay(plan, lane[lane.length - 1], lanes[(i + 1) % lanes.length][0]), null));
  return lanes.flatMap((lane, job) => {
    const came = ways[(job + lanes.length - 1) % lanes.length], goes = ways[job];
    const down = wayOf(web, lane, job);
    const out = down.first ?? 0, next = lanes[(job + 1) % lanes.length];
    return [
      // a lane that starts where the last one ended is driven straight on: the turn was made setting down
      { kind: "lift", at: lane[0], job, from: came.last ?? out, to: out, seconds: FORKLIFT.pause },
      ...down.steps,
      { kind: "drop", at: lane[lane.length - 1], job, from: down.last ?? out, to: goes.first ?? headingOf(next[0], next[1]), seconds: FORKLIFT.pause },
      ...goes.steps,
    ] satisfies ForkliftStep[];
  });
}

/** The step a forklift is on and the seconds it is into it — null while it stands parked. */
function locate(f: Forklift): { step: ForkliftStep; at: number } | null {
  let at = f.clock, steps = f.lead;
  if (at >= f.leadFor) {
    if (f.round.length === 0) return null;
    at = phase(at - f.leadFor, f.roundFor);
    steps = f.round;
  }
  for (const step of steps) {
    if (at < step.seconds) return { step, at };
    at -= step.seconds;
  }
  const last = steps[steps.length - 1];
  return { step: last, at: last.seconds };
}

/** The middle of its way and its heading `at` seconds into a step, what it carries and how high. */
function stepPose(step: ForkliftStep, at: number): { mid: FloorPoint; heading: number; job: number | null; lift: number } {
  if (step.kind === "drive") {
    const s = Math.min(at, step.seconds) * FORKLIFT.speed;
    // it faces where it will be a moment on, so a corner is turned, not snapped
    const heading = headingOf(pointAlong(step.path, s - FORKLIFT.look), pointAlong(step.path, s + FORKLIFT.look)) + (step.reverse ? Math.PI : 0);
    return { mid: pointAlong(step.path, s), heading, job: step.job, lift: step.job === null ? 0 : 1 };
  }
  if (step.kind === "turn") {
    return { mid: step.at, heading: step.from + turnBy(step.from, step.to) * Math.min(1, at / step.seconds), job: step.job, lift: step.job === null ? 0 : 1 };
  }
  // half the stop lifts the piece (or sets it down), the other half turns
  const half = step.seconds / 2;
  const raise = Math.min(1, at / half);
  const heading = step.from + turnBy(step.from, step.to) * (Math.max(0, at - half) / half);
  return step.kind === "lift" ? { mid: step.at, heading, job: step.job, lift: raise } : { mid: step.at, heading, job: at < half ? step.job : null, lift: 1 - raise };
}

export interface ForkliftPose {
  x: number;
  z: number;
  /** The way it faces, in radians from +z towards +x (three.js's rotation.y). */
  heading: number;
  /** How high the forks are: 0 down, 1 raised to carry. */
  lift: number;
  /** Which of its lanes' pieces it carries (the lane's place among its jobs) — null while empty. */
  job: number | null;
}

/** Where a forklift is now: at a lane's start it lifts a piece and turns to
 *  the lane, carries it to the lane's end, sets it down, turns and drives
 *  empty to its next lane — facing the way it goes, turning into each corner,
 *  and keeping to the right of the lane's middle. With no lane it drives to
 *  its parking spot and stands there. */
export function forkliftPose(f: Forklift): ForkliftPose {
  const on = locate(f);
  if (!on) return { x: f.park[0], z: f.park[1], heading: FORKLIFT.parked, lift: 0, job: null };
  const { mid, heading, job, lift } = stepPose(on.step, on.at);
  const [rx, rz] = rightOf(heading);
  return { x: mid[0] + FORKLIFT.side * rx, z: mid[1] + FORKLIFT.side * rz, heading, lift, job };
}

/** The plant's forklifts, one a parking spot — parked, with no lane to serve yet. */
export function parkedForklifts(plan: LanePlan): Forklift[] {
  return plan.parking.map((park) => ({ park, jobs: [], lead: [], round: [], leadFor: 0, roundFor: 0, clock: 0 }));
}

/** A forklift given other lanes: from where it is now it drives on to the next
 *  point of its way, then the shortest way along the lanes to where its new
 *  round starts — or to its parking spot, with no lane left. Out of its
 *  parking it backs. What it carried stays behind. */
function sentTo(plan: LanePlan, f: Forklift, jobs: readonly FloorRun[]): Forklift {
  const web = laneWeb(plan);
  const round = roundOf(plan, jobs);
  const target = jobs.length ? plan.routes[jobs[0].route].path[0] : parkEnd(f.park);
  // the heading it must end on: the one its round starts from, or parked
  const aim = round.length && round[0].kind !== "drive" ? round[0].from : FORKLIFT.parked;
  const on = locate(f);
  let from: FloorPoint[] = [parkEnd(f.park)], heading: number = FORKLIFT.parked, backing = false;
  if (on) {
    heading = stepPose(on.step, on.at).heading;
    if (on.step.kind === "drive") {
      const path = on.step.path;
      const s = Math.min(on.at, on.step.seconds) * FORKLIFT.speed;
      // the next point of the way it is driving
      let i = 1, gone = 0;
      for (; i < path.length - 1 && gone + span(path[i - 1], path[i]) <= s; i++) gone += span(path[i - 1], path[i]);
      from = [pointAlong(path, s), path[i]];
      backing = on.step.reverse;
    } else {
      from = [on.step.at];
    }
  }
  const rest = laneWay(plan, from[from.length - 1], target);
  const way = wayOf(web, [...from.slice(0, -1), ...(rest.length ? rest : from.slice(-1))], null, backing);
  // with no way to drive, the one turn that is left is made where it stands
  const lead = [...turnAt(from[0], heading, way.first ?? aim), ...way.steps, ...turnAt(target, way.last ?? aim, aim)];
  return { park: f.park, jobs, lead, round, leadFor: secondsOf(lead), roundFor: secondsOf(round), clock: 0 };
}

/** The lanes with work shared between the plant's forklifts, in the plan's
 *  order and as evenly as they go, so each keeps to its end of the floor. One
 *  that keeps its lanes carries on where it is; one given others drives to
 *  them from where it is; one left with none drives to its parking spot. */
export function assignRuns(plan: LanePlan, forklifts: readonly Forklift[], runs: readonly FloorRun[]): Forklift[] {
  const share = (k: number) => Math.ceil((k * runs.length) / forklifts.length);
  return forklifts.map((f, k) => {
    const jobs = runs.slice(share(k), share(k + 1));
    const same = jobs.length === f.jobs.length && jobs.every((j, i) => j.route === f.jobs[i].route);
    return same ? { ...f, jobs } : sentTo(plan, f, jobs);
  });
}

/** The corners of the room a forklift takes on the floor where it stands. */
function bodyOf(p: ForkliftPose): FloorPoint[] {
  const { half, back, front, room } = FORKLIFT.body;
  const sin = Math.sin(p.heading), cos = Math.cos(p.heading);
  return ([[-1, -back - room], [1, -back - room], [1, front + room], [-1, front + room]] as const)
    .map(([side, along]) => [p.x + cos * side * (half + room) + sin * along, p.z - sin * side * (half + room) + cos * along]);
}

/** Whether two such rooms run into each other: no line along a side of either keeps them apart. */
function touching(a: readonly FloorPoint[], b: readonly FloorPoint[]): boolean {
  for (const box of [a, b]) for (let i = 0; i < box.length; i++) {
    const [x1, z1] = box[i], [x2, z2] = box[(i + 1) % box.length];
    const across = (p: FloorPoint) => p[0] * (z2 - z1) - p[1] * (x2 - x1);
    const as = a.map(across), bs = b.map(across);
    if (Math.max(...as) < Math.min(...bs) || Math.max(...bs) < Math.min(...as)) return false;
  }
  return true;
}

/** The forklifts `dt` seconds on. One that is driving gives way — stands
 *  where it is — while going on would run it into another where that one
 *  stands now; and a later one of the plant's waits for an earlier one where
 *  the two would meet, were both to go on. Of two already in each other's way
 *  the earlier goes on — so one always moves, and at worst the two brush past
 *  each other for a moment where the work has just changed under them. */
export function stepForklifts(forklifts: readonly Forklift[], dt: number): Forklift[] {
  const steps = forklifts.map((f) => locate(f)?.step ?? null);
  const poses = forklifts.map(forkliftPose);
  // two further apart than both can drive and reach in the seconds they see ahead cannot be in each other's way
  const reach = 2 * (FORKLIFT.speed * FORKLIFT.sees[FORKLIFT.sees.length - 1] + FORKLIFT.body.front + FORKLIFT.side + 1);
  const near = (k: number, j: number) => Math.hypot(poses[k].x - poses[j].x, poses[k].z - poses[j].z) < reach;
  // where each stands, and where it would be over the next seconds, were it to go on — worked out only for one with another near
  const bodies = forklifts.map((_, k) => (forklifts.some((_, j) => j !== k && near(k, j)) ? bodyOf(poses[k]) : null));
  const ahead = forklifts.map((f, k) => (bodies[k] && steps[k] ? FORKLIFT.sees.map((s) => bodyOf(forkliftPose({ ...f, clock: f.clock + s }))) : []));
  /** Going on, `k` would run into `j` where `j` stands now — a parked one stands in its box, off every lane, and is never waited for. */
  const into = (k: number, j: number) => steps[j] !== null && ahead[k].some((body) => touching(body, bodies[j]!));
  /** Both going on, the two would be in one place at one time (or a moment apart). */
  const meet = (k: number, j: number) => ahead[k].some((body, i) => [i - 1, i, i + 1].some((n) => ahead[j][n] !== undefined && touching(body, ahead[j][n])));
  // only one that is driving can wait: one lifting, setting down or turning stays its time and goes
  const driving = steps.map((step) => step?.kind === "drive");
  return forklifts.map((f, k) => {
    const waits = driving[k] && forklifts.some((_, j) => {
      if (j === k || !near(k, j)) return false;
      // in each other's way, both driving: the earlier goes on
      if (into(k, j)) return k > j || !(driving[j] && into(j, k));
      // the later keeps out of the earlier's way — unless it stands in it already, and must clear it
      return k > j && !into(j, k) && meet(k, j);
    });
    return waits ? f : { ...f, clock: f.clock + dt };
  });
}

/** How a trailer comes and goes at the delivery door, in seconds: it drives
 *  in, stands while it is loaded a piece at a time, drives off, and the yard
 *  is empty a moment before the next — over `run` metres of the yard each way. */
export const TRAILER = { arrive: 8, load: 25, leave: 8, away: 5, run: 44, slots: 4 } as const;

/** What stands on a trailer's bed, a slot each: the pieces the lanes bring to
 *  the delivery door, turn about — nothing while no lane ends there. */
export function trailerLoad(routes: readonly FloorRoute[], runs: readonly FloorRun[]): FloorRun[] {
  const out = runs.filter((r) => routes[r.route].to === "Dispatch");
  return out.length ? Array.from({ length: TRAILER.slots }, (_, i) => out[i % out.length]) : [];
}

export interface TrailerPose {
  /** How far along the yard it is from the door, in metres: 0 standing at it, less on its way in, more driven off. */
  offset: number;
  /** How many pieces are on its bed. */
  load: number;
  /** Whether it is in the yard at all. */
  here: boolean;
}

/** A trailer standing at the door, loaded: how it waits while the floor stands
 *  still, or while nothing is bound for the door (its bed is then empty anyway). */
export const TRAILER_PARKED: TrailerPose = { offset: 0, load: TRAILER.slots, here: true };

/** Where the trailer is `t` seconds into its round: delivery, as the floor shows it. */
export function trailerPose(t: number): TrailerPose {
  const round = TRAILER.arrive + TRAILER.load + TRAILER.leave + TRAILER.away;
  const at = phase(t, round);
  if (at < TRAILER.arrive) {
    // slowing as it comes up to the door
    const left = 1 - at / TRAILER.arrive;
    return { offset: -TRAILER.run * left * left, load: 0, here: true };
  }
  if (at < TRAILER.arrive + TRAILER.load) {
    // a piece at a time, the last stretch of the stop fully loaded
    const step = TRAILER.load / (TRAILER.slots + 1);
    return { offset: 0, load: Math.floor((at - TRAILER.arrive) / step), here: true };
  }
  if (at < TRAILER.arrive + TRAILER.load + TRAILER.leave) {
    const k = (at - TRAILER.arrive - TRAILER.load) / TRAILER.leave;
    return { offset: TRAILER.run * k * k, load: TRAILER.slots, here: true };
  }
  return { offset: TRAILER.run, load: 0, here: false };
}
