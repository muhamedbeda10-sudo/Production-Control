import * as THREE from "three";
import { B, CRANE_Y, FINISH_SURFACE, LINE, PALLET_H, RAIL_Y, W, fuse, palletGeometry, shapeGeometry, type Plant, type PlantTone } from "@/components/floorScene";
import { FLOOR_ZONE_FINISH, PIECE_SIZE, fixtureFront, stationOf, type FloorPlan, type FloorShape } from "@/lib/domain/floor3d";
import type { MachineState } from "@/lib/domain/floorMachines";
import { TRAILER, TRAILER_PARKED, assignRuns, forkliftPose, parkedForklifts, stepForklifts, trailerLoad, trailerPose, type FloorRun } from "@/lib/domain/floorMotion";
import { radialCanvas, readVar } from "@/components/webgl";

// What MOVES on the 3D floor (components/Floor3D.tsx ticks it): the plant's
// two forklifts, sharing the lanes that have something to carry
// (lib/domain/floorMotion.ts says which, and where each is) and parked while
// there is nothing, a trailer at the delivery door loaded a piece at a
// time and driven off, the bridge cranes riding their halls, the paint
// lines' conveyors taking parts through booth and oven, the welders' arcs and
// the lasers' glow. None of it casts into the plant's shadow map, which is
// drawn only when the pieces move: a forklift carries a soft shadow of its own.

/** The colours that are light, not paint: a welding arc and a laser's glow, a forklift's beacon. */
const ARC = "--floor-arc";
const BEACON = "--floor-hivis";

/** A number in 0..1 that jumps about with `n` — the same for the same `n`. */
const flicker = (n: number) => {
  const s = Math.sin(n * 127.1) * 43758.5453;
  return s - Math.floor(s);
};

type Parts = Partial<Record<PlantTone, THREE.BufferGeometry[]>>;

/** A forklift's solids, facing +z, its forks apart: what rides on the truck, and what the mast lifts. */
function forkliftParts(): { body: Parts; forks: THREE.BufferGeometry[] } {
  const body: Parts = {
    // the chassis and its bonnet
    safety: [B(1.1, 0.5, 1.7, 0, 0.2, -0.15), B(1, 0.35, 0.7, 0, 0.7, -0.6)],
    dark: [
      // the counterweight, the wheels, the overhead guard on its four posts, the mast, the seat
      B(1.1, 0.7, 0.45, 0, 0.2, -1.15),
      ...[-0.5, 0.5].flatMap((x) => [W(0.3, 0.22, 0, 0.3, 0).rotateY(Math.PI / 2).translate(x, 0, 0.45), W(0.24, 0.2, 0, 0.24, 0).rotateY(Math.PI / 2).translate(x, 0, -0.85)]),
      ...[-0.48, 0.48].flatMap((x) => [-0.75, 0.3].map((z) => B(0.05, 1.3, 0.05, x, 0.7, z))),
      B(1.06, 0.05, 1.2, 0, 2, -0.22),
      ...[-0.36, 0.36].map((x) => B(0.09, 2.15, 0.11, x, 0.08, 0.78)),
      B(0.8, 0.07, 0.08, 0, 2.16, 0.78),
      B(0.5, 0.1, 0.5, 0, 0.9, -0.3),
      // the steering column and its wheel
      B(0.05, 0.5, 0.05, 0, 0.95, 0.08), B(0.26, 0.03, 0.26, 0, 1.42, 0.06),
    ],
    // the gas bottle across the counterweight, and the lamps on the guard
    steel: [new THREE.CylinderGeometry(0.16, 0.16, 0.8, 12).rotateZ(Math.PI / 2).translate(0, 1.08, -1.15)],
    machine: [-0.42, 0.42].map((x) => B(0.12, 0.1, 0.06, x, 1.86, 0.36)),
    // the driver
    hivis: [B(0.42, 0.55, 0.24, 0, 1, -0.38)],
    skin: [new THREE.SphereGeometry(0.11, 8, 6).translate(0, 1.7, -0.36)],
  };
  // the carriage with its load rest, and the two forks
  return { body, forks: [B(0.9, 0.5, 0.05, 0, 0, 0.87), ...[-0.26, 0.26].map((x) => B(0.1, 0.045, 1.15, x, 0, 1.45))] };
}

export interface Movers {
  group: THREE.Group;
  /** The lanes with work: the plant's forklifts share them, each carrying its lanes' pieces. */
  setRuns: (runs: readonly FloorRun[]) => void;
  /** Colours what moves in the theme's tokens, each load in its lot's colour (`colors`, by the lot's index). */
  paint: (css: CSSStyleDeclaration, colors: readonly string[]) => void;
  /** Puts everything where it is `seconds` into the day. */
  tick: (seconds: number) => void;
  /** The floor moves, or stands still: still, a trailer that has a reason to be at the door stands at it, whatever its round. */
  play: (moving: boolean) => void;
  /** Whether something was delivered today: a trailer waits at the door then, even with nothing bound for it now. */
  setDelivering: (on: boolean) => void;
  /** Who is at work: the fixtures with someone at them (by their place in the plan), and each machine's state by its
   *  code — a welder's arc shows only at a table someone stands at, a laser's glow not on one stopped or with no job. */
  setWorking: (manned: ReadonlySet<number>, states: Readonly<Record<string, MachineState | null>>) => void;
  /** The paint each paint line is on now, by the line's machine code (a CSS colour) — the scene's own painted grey where none is given. */
  setLinePaint: (paints: Readonly<Record<string, string | null>>) => void;
  dispose: () => void;
}

/** The longest a forklift is moved on in one frame, in seconds: a frame that comes late (a tab left and come back to) does not throw it down its lane. */
const STEP_MAX = 0.1;
/** How high the forks ride when carrying, above where they pick up. */
const LIFT = 0.45;
/** How many hangers a paint line's conveyor carries, and the seconds one takes from end to end. */
const HANGERS = 12;
const CONVEYOR_S = 70;

export function buildMovers(plan: FloorPlan, plant: Plant): Movers {
  const group = new THREE.Group();
  const made: { dispose: () => void }[] = [];
  const keep = <T extends { dispose: () => void }>(x: T) => { made.push(x); return x; };
  /** One mesh a tone, wearing the plant's own materials. */
  const meshes = (parts: Parts, into: THREE.Object3D) => {
    for (const tone of Object.keys(parts) as PlantTone[]) {
      const mesh = new THREE.Mesh(keep(fuse(parts[tone]!)), plant.materials[tone]);
      mesh.receiveShadow = true;
      into.add(mesh);
    }
  };
  // a soft round patch: white at its middle, clear at its edge
  const glow = keep(new THREE.CanvasTexture(radialCanvas(64, 0, [[0, "rgba(255,255,255,1)"], [0.35, "rgba(255,255,255,0.55)"], [1, "rgba(255,255,255,0)"]])));
  const light = keep(new THREE.SpriteMaterial({ map: glow, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }));
  const beacon = keep(new THREE.MeshBasicMaterial());
  const shade = keep(new THREE.MeshBasicMaterial({ map: glow, color: 0x000000, transparent: true, opacity: 0.45, depthWrite: false }));

  // ------------------------------------------------------------ the cranes
  const cranes = plan.fixtures.filter((f) => f.kind === "crane").map((f, i) => {
    // two girders on their end trucks; the trolley rides them with its hook
    const bridge = new THREE.Group();
    bridge.position.set(f.x, 0, f.z);
    meshes({ safety: [...[-1, 1].map((z) => B(f.w, 0.38, 0.22, 0, CRANE_Y, z * 0.45)), ...[-1, 1].map((x) => B(0.4, 0.4, 1.8, (x * f.w) / 2, CRANE_Y + 0.05, 0))] }, bridge);
    const trolley = new THREE.Group();
    meshes({ dark: [B(0.9, 0.4, 1.1, 0, CRANE_Y + 0.4, 0), B(0.03, 1.5, 0.03, 0, CRANE_Y - 1.5, 0)], safety: [B(0.25, 0.3, 0.25, 0, CRANE_Y - 1.8, 0)] }, trolley);
    bridge.add(trolley);
    group.add(bridge);
    return { bridge, trolley, z: f.z, reach: f.w * 0.32, i };
  });

  // ------------------------------------------------ the paint lines' conveyors
  // parts hung from the rail (a box of a part, seen from any side) go in shot blasted and come out of the oven painted
  const hung = keep(fuse([B(0.02, 0.4, 0.02, 0, RAIL_Y - 0.4, 0), B(0.5, 0.75, 0.3, 0, RAIL_Y - 1.15, 0)]));
  const hungMat = keep(new THREE.MeshStandardMaterial(FINISH_SURFACE.painted));
  const tones = { before: new THREE.Color(), after: new THREE.Color() };
  const lines = plan.fixtures.filter((f) => f.kind === "line").map((f) => {
    const mesh = new THREE.InstancedMesh(hung, hungMat, HANGERS);
    mesh.position.set(f.x, 0, f.z);
    mesh.frustumCulled = false;
    group.add(mesh);
    return { mesh, len: f.w, code: f.machine ?? null, paint: null as THREE.Color | null };
  });

  // ------------------------------------------------- arcs and the lasers' glow
  const sparks = plan.fixtures.flatMap((f, i) => {
    const at = f.kind === "bench" && stationOf(f, i) ? new THREE.Vector3(f.x - 0.2, 0.98, f.z + 0.05)
      : f.kind === "laser" ? new THREE.Vector3(f.x - f.w * 0.24, 1.38, fixtureFront(f, 0.06)) : null;
    if (!at) return [];
    const sprite = new THREE.Sprite(light);
    sprite.position.copy(at);
    group.add(sprite);
    return [{ sprite, weld: f.kind === "bench", i, machine: f.machine ?? null, on: true }];
  });

  // ------------------------------------------------------------ the forklifts
  const parts = forkliftParts();
  const bodyGeo = Object.fromEntries((Object.keys(parts.body) as PlantTone[]).map((t) => [t, keep(fuse(parts.body[t]!))])) as Partial<Record<PlantTone, THREE.BufferGeometry>>;
  const forkGeo = keep(fuse(parts.forks));
  const beaconGeo = keep(new THREE.SphereGeometry(0.07, 8, 6));
  const shadeGeo = keep(new THREE.PlaneGeometry(2.6, 4.2).rotateX(-Math.PI / 2));
  const palletGeo = keep(palletGeometry());
  const shapes = new Map<FloorShape, THREE.BufferGeometry>();
  const shapeOf = (shape: FloorShape) => {
    let g = shapes.get(shape);
    if (!g) {
      g = keep(shapeGeometry(shape));
      shapes.set(shape, g);
    }
    return g;
  };
  /** A piece as it is carried: on a pallet where it stands on one. */
  const loadOf = (shape: FloorShape, mat: THREE.Material) => {
    const load = new THREE.Group();
    const size = PIECE_SIZE[shape];
    const piece = new THREE.Mesh(shapeOf(shape), mat);
    piece.position.y = size.pallet ? PALLET_H : 0;
    load.add(piece);
    if (size.pallet) {
      const pallet = new THREE.Mesh(palletGeo, plant.materials.wood);
      pallet.scale.set(size.w + 0.06, 1, size.d + 0.06);
      load.add(pallet);
    }
    return load;
  };

  // ------------------------------------------------------------- the trailer
  // a tractor and its flatbed in the yard: built along x, its cab ahead, in a
  // dock that stands where the plan puts it and faces down the plan — so the
  // trailer only ever moves along its own length
  const dock = plan.fixtures.find((f) => f.kind === "truck");
  const trailer = new THREE.Group();
  /** The top of its bed, where each piece stands along it, and the pieces that stand there. */
  const bed = { y: 1.21, at: [] as number[], slots: [] as THREE.Group[] };
  if (dock) {
    const [long, wide] = dock.turn ? [dock.d, dock.w] : [dock.w, dock.d];
    bed.at = Array.from({ length: TRAILER.slots }, (_, i) => -long / 2 + 1.4 + (i * (long - 5.6)) / (TRAILER.slots - 1));
    const axles = [long / 2 - 0.9, long / 2 - 2.7, -long / 2 + 1, -long / 2 + 2.2, -long / 2 + 3.4];
    meshes({
      machine: [B(2.2, 2.3, wide - 0.2, long / 2 - 1.1, 0.55, 0)],
      // the cab's windscreen and side windows
      glass: [B(0.05, 0.85, wide - 0.7, long / 2 + 0.01, 1.75, 0), B(0.9, 0.65, wide - 0.16, long / 2 - 0.7, 1.85, 0)],
      dark: [
        B(0.14, 0.4, wide - 0.2, long / 2 + 0.04, 0.5, 0), B(3.3, 0.3, 1, long / 2 - 1.65, 0.45, 0), B(long - 3.2, 0.25, 0.9, -1.45, 0.8, 0),
        ...axles.flatMap((x) => [-1, 1].map((z) => W(0.5, 0.35, x, 0.5, z * (wide / 2 - 0.25)))),
      ],
      steel: [B(long - 2.9, 0.16, wide - 0.1, -1.45, 1.05, 0), B(0.1, 1, wide - 0.1, long / 2 - 2.95, bed.y, 0)],
    }, trailer);
    const under = new THREE.Mesh(shadeGeo, shade);
    under.rotation.y = Math.PI / 2;
    under.scale.set((wide + 1.8) / 2.6, 1, (long + 1.6) / 4.2);
    under.position.y = 0.02;
    trailer.add(under);
    const yard = new THREE.Group();
    yard.position.set(dock.x, 0, dock.z);
    yard.rotation.y = dock.turn ? -Math.PI / 2 : 0;
    yard.add(trailer);
    group.add(yard);
  }

  // the plant's forklifts: one a parking spot, built once — only what they carry changes with the work
  interface Lift { root: THREE.Group; forks: THREE.Group; lamp: THREE.Mesh; loads: THREE.Group[] }
  /** Where each is and what it serves (lib/domain/floorMotion.ts) — parked until there is work. */
  let trucks = parkedForklifts(plan);
  const lifts: Lift[] = trucks.map(() => {
    const root = new THREE.Group();
    for (const tone of Object.keys(bodyGeo) as PlantTone[]) root.add(new THREE.Mesh(bodyGeo[tone], plant.materials[tone]));
    const blob = new THREE.Mesh(shadeGeo, shade);
    blob.position.set(0, 0.03, 0.2);
    const lamp = new THREE.Mesh(beaconGeo, beacon);
    lamp.position.set(0.4, 2.1, -0.6);
    const forks = new THREE.Group();
    forks.add(new THREE.Mesh(forkGeo, plant.materials.dark));
    root.add(blob, lamp, forks);
    group.add(root);
    return { root, forks, lamp, loads: [] };
  });
  /** Each lane's piece wears one material — on the forks and on the trailer's bed: the finish of the bay it leaves, in its lot's colour. */
  let mats = new Map<FloorRun, THREE.MeshStandardMaterial>();
  const place = (runs: readonly FloorRun[]) => {
    for (const mat of mats.values()) mat.dispose();
    mats = new Map(runs.map((run) => [run, new THREE.MeshStandardMaterial({ ...FINISH_SURFACE[FLOOR_ZONE_FINISH[plan.routes[run.route].from]], vertexColors: true })]));
    // each drives on from where it is to the lanes it is given now
    trucks = assignRuns(plan, trucks, runs);
    lifts.forEach((t, k) => {
      for (const load of t.loads) t.forks.remove(load);
      // the piece of each lane it serves, on its forks only while it carries that one
      t.loads = trucks[k].jobs.map((run) => {
        const load = loadOf(run.shape, mats.get(run)!);
        load.position.set(0, 0.05, 0.92 + PIECE_SIZE[run.shape].d / 2);
        load.visible = false;
        t.forks.add(load);
        return load;
      });
    });
    // the trailer's bed: what the lanes bring to the delivery door, each in its lane's colour
    for (const m of bed.slots) trailer.remove(m);
    bed.slots = trailerLoad(plan.routes, runs).map((run, i) => {
      const load = loadOf(run.shape, mats.get(run)!);
      load.position.set(bed.at[i] ?? 0, bed.y, 0);
      trailer.add(load);
      return load;
    });
  };

  const m4 = new THREE.Matrix4();
  const tint = new THREE.Color();
  // the moment last drawn: what changes while the floor stands still is put on at that moment
  let now = performance.now() / 1000;
  let moving = false;
  let delivering = false;
  const tick = (s: number) => {
    // the forklifts drive only while the floor moves, a frame's worth at a time
    if (moving && s > now) trucks = stepForklifts(trucks, Math.min(STEP_MAX, s - now));
    now = s;
    lifts.forEach((t, k) => {
      const pose = forkliftPose(trucks[k]);
      t.root.position.set(pose.x, 0, pose.z);
      t.root.rotation.y = pose.heading;
      t.forks.position.y = 0.1 + pose.lift * LIFT;
      t.loads.forEach((load, job) => { load.visible = pose.job === job; });
      // its beacon turns while it works; parked, it is out
      t.lamp.visible = trucks[k].jobs.length > 0 && (s * 2.2 + k * 0.37) % 1 < 0.5;
    });
    // on its round while the floor moves and something is bound for the door; standing at it while
    // something is bound for it or went out of it today; else the yard is empty
    const pose = moving && bed.slots.length ? trailerPose(s) : TRAILER_PARKED;
    trailer.visible = pose.here && (bed.slots.length > 0 || delivering);
    trailer.position.x = pose.offset;
    for (let i = 0; i < bed.slots.length; i++) bed.slots[i].visible = i < pose.load;
    for (const c of cranes) {
      c.bridge.position.z = c.z + Math.sin(s * 0.11 + c.i * 2.1) * 2.6;
      c.trolley.position.x = Math.sin(s * 0.17 + c.i * 1.3) * c.reach;
    }
    for (const line of lines) {
      for (let i = 0; i < HANGERS; i++) {
        const x = (((s / CONVEYOR_S + i / HANGERS) % 1) - 0.5) * (line.len - 0.6);
        line.mesh.setMatrixAt(i, m4.makeTranslation(x, 0, 0));
        // painted once through the booth
        line.mesh.setColorAt(i, tint.copy(x > line.len * LINE.booth[0] ? line.paint ?? tones.after : tones.before));
      }
      line.mesh.instanceMatrix.needsUpdate = true;
      if (line.mesh.instanceColor) line.mesh.instanceColor.needsUpdate = true;
    }
    for (const k of sparks) {
      if (!k.on) {
        k.sprite.visible = false;
      } else if (k.weld) {
        // a weld runs a few seconds, then the welder moves on: the arc flickers while it runs
        const on = (s * 0.13 + k.i * 0.61) % 1 < 0.62 && flicker(Math.floor(s * 22) + k.i * 17) > 0.25;
        k.sprite.visible = on;
        k.sprite.scale.setScalar(0.5 + flicker(Math.floor(s * 30) + k.i) * 0.7);
      } else {
        k.sprite.visible = (s * 0.05 + k.i * 0.23) % 1 < 0.8;
        k.sprite.scale.setScalar(0.5 + 0.12 * Math.sin(s * 9 + k.i));
      }
    }
  };
  return {
    group,
    setRuns: (runs) => {
      place(runs);
      tick(now);
    },
    paint: (css, colors) => {
      light.color.set(readVar(css, ARC));
      beacon.color.set(readVar(css, BEACON));
      tones.before.set(readVar(css, "--floor-blasted"));
      tones.after.set(readVar(css, "--floor-paint"));
      for (const [run, mat] of mats) mat.color.set(readVar(css, colors[run.lot] ?? "var(--prod-other)"));
      tick(now);
    },
    tick,
    play: (on) => {
      if (on === moving) return;
      moving = on;
      tick(now);
    },
    setDelivering: (on) => {
      delivering = on;
      tick(now);
    },
    setWorking: (manned, states) => {
      for (const k of sparks) {
        const state = k.machine ? states[k.machine] ?? null : null;
        k.on = k.weld ? manned.has(k.i) : state !== "down" && state !== "idle";
      }
      tick(now);
    },
    setLinePaint: (paints) => {
      for (const line of lines) {
        const paint = line.code ? paints[line.code] : null;
        line.paint = paint ? new THREE.Color(paint) : null;
      }
      tick(now);
    },
    dispose: () => {
      for (const mat of mats.values()) mat.dispose();
      for (const line of lines) line.mesh.dispose();
      made.forEach((x) => x.dispose());
    },
  };
}
