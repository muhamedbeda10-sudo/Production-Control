import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { FIXTURE_ZONE, FLOOR_ZONES, fixtureFront, stationOf, type FloorFinish, type FloorFixture, type FloorPlan, type FloorShape, type FloorZone } from "@/lib/domain/floor3d";
import { MACHINE_STATES, MACHINE_STATE_COLOR, type MachineState } from "@/lib/domain/floorMachines";
import { parkBox } from "@/lib/domain/floorMotion";
import { readVar } from "@/components/webgl";

// What the 3D floor's scene is made of (components/Floor3D.tsx draws it):
// the plant itself — a concrete slab on the ground round it, a road past the
// delivery door, cladded walls on steel columns, each bay's machines, the
// paint lines, the cranes' runways, the forklifts' lanes and parking painted
// on the floor, the people at their stations — and the solids
// of the pieces that stand in it. What moves (the forklifts, the trailers at
// the delivery door, the cranes, the paint lines' conveyors) is
// components/floorMovers.ts. Built in
// code, no CAD file, after the plan in lib/domain/floor3d.ts. three.js: this
// file is fetched only with the scene.

/** A box standing on `y`, centred on x and z. */
export const B = (w: number, h: number, d: number, x = 0, y = 0, z = 0) => new THREE.BoxGeometry(w, h, d).translate(x, y + h / 2, z);
/** One solid out of many, the many let go; `spare` where there is nothing to join. */
export function fuse(parts: THREE.BufferGeometry[], spare: () => THREE.BufferGeometry = () => new THREE.BufferGeometry()): THREE.BufferGeometry {
  const one = parts.length ? mergeGeometries(parts) : null;
  parts.forEach((x) => x.dispose());
  return one ?? spare();
}
/** An upright cylinder standing on `y`. */
const C = (r: number, h: number, x = 0, y = 0, z = 0) => new THREE.CylinderGeometry(r, r, h, 16).translate(x, y + h / 2, z);
/** A wheel on its axle across z, its middle at `y`. */
export const W = (r: number, wide: number, x = 0, y = 0, z = 0) => new THREE.CylinderGeometry(r, r, wide, 16).rotateX(Math.PI / 2).translate(x, y, z);

/** How a finish takes the light: bright cut sheet, dull raw steel, the matt
 *  grey shot blast leaves, the soft sheen of powder paint. */
export const FINISH_SURFACE: Record<FloorFinish, { roughness: number; metalness: number }> = {
  plate: { roughness: 0.42, metalness: 0.75 },
  raw: { roughness: 0.66, metalness: 0.45 },
  blasted: { roughness: 0.92, metalness: 0.3 },
  painted: { roughness: 0.5, metalness: 0.08 },
};

// ------------------------------------------------------------- the pieces

/** A piece's box with a shade of its own (1 the piece's colour, less darker),
 *  so its base, fins and seams read under one colour. */
function P(w: number, h: number, d: number, x = 0, y = 0, z = 0, shade = 1): THREE.BufferGeometry {
  const g = B(w, h, d, x, y, z);
  const n = g.getAttribute("position").count;
  g.setAttribute("color", new THREE.Float32BufferAttribute(new Float32Array(n * 3).fill(shade), 3));
  return g;
}

/** A shape's solid, its foot on the floor at the origin — inside its
 *  PIECE_SIZE footprint, so the layout's spots never overlap. */
export function shapeGeometry(shape: FloorShape): THREE.BufferGeometry {
  const g: THREE.BufferGeometry[] = [];
  switch (shape) {
    case "TN": {
      // the tank on its base channels, the corrugated fins on its back and one
      // end, the frame the cover bolts to, its lifting lugs and drain valve
      const L = 1.33, W = 0.625, H = 1.5, BASE = 0.2, FIN = 0.36;
      const cx = FIN / 2, cz = FIN / 2;
      g.push(P(L, H, W, cx, BASE, cz), P(L + 0.08, 0.05, W + 0.08, cx, BASE + H - 0.05, cz, 0.9));
      for (const z of [-0.25, 0.25]) g.push(P(L - 0.1, BASE, 0.06, cx, 0, cz + z, 0.6));
      for (const x of [-0.5, 0.5]) g.push(P(0.06, BASE * 0.6, W, cx + x, 0, cz, 0.6));
      for (let i = 0; i < 16; i++) g.push(P(0.018, H * 0.9, FIN, cx - L / 2 + 0.05 + (i * (L - 0.1)) / 15, BASE + 0.07, cz - W / 2 - FIN / 2, 0.82));
      for (let i = 0; i < 7; i++) g.push(P(FIN, H * 0.9, 0.018, cx - L / 2 - FIN / 2, BASE + 0.07, cz - W / 2 + 0.05 + (i * (W - 0.1)) / 6, 0.82));
      // the stiffeners on the front wall
      g.push(P(L - 0.12, 0.05, 0.03, cx, BASE + 0.62, cz + W / 2 + 0.015, 0.9));
      for (const x of [-0.33, 0.33]) g.push(P(0.05, 0.7, 0.03, cx + x, BASE + 0.3, cz + W / 2 + 0.015, 0.9));
      for (const x of [-L / 2 + 0.08, L / 2 - 0.08]) for (const z of [-W / 2 - 0.02, W / 2 + 0.02]) g.push(P(0.12, 0.13, 0.02, cx + x, BASE + H, cz + z, 0.75));
      g.push(P(0.06, 0.06, 0.1, cx + L / 2 - 0.2, BASE + 0.06, cz + W / 2 + 0.05, 0.55));
      break;
    }
    case "TC":
      g.push(P(1.4, 0.035, 0.7), P(0.1, 0.03, 0.03, 0, 0.035, 0, 0.75));
      for (const x of [-0.45, 0, 0.45]) g.push(P(0.12, 0.012, 0.12, x, 0.035, 0.18, 0.7));
      break;
    case "CF":
      // the pressing beams, the rods between them, the feet and the lifting lugs
      for (const z of [-0.12, 0.12]) {
        g.push(P(1.31, 0.16, 0.03, 0, 0.06, z), P(1.31, 0.2, 0.03, 0, 0.78, z));
        for (const x of [-0.62, 0.62]) g.push(P(0.02, 0.56, 0.02, x, 0.22, z, 0.8));
      }
      for (const x of [-0.5, 0.5]) g.push(P(0.1, 0.05, 0.45, x, 0, 0, 0.7));
      g.push(P(0.05, 0.04, 0.3, 0, 0.98, 0, 0.85));
      for (const x of [-0.535, 0.535]) g.push(P(0.03, 0.17, 0.25, x, 0.98, 0, 0.85));
      break;
    case "CB":
      g.push(P(0.26, 0.04, 0.3, 0, 0, 0, 0.7), P(0.3, 0.88, 0.36, 0, 0.04, 0), P(0.02, 0.92, 0.4, 0.16, 0.02, 0, 0.88));
      break;
    case "AR":
      for (const x of [-0.2, 0.2]) g.push(P(0.04, 0.2, 0.04, x, 0, 0, 0.85));
      g.push(P(0.5, 0.04, 0.07, 0, 0.2, 0));
      break;
    case "MB":
      g.push(P(0.92, 0.02, 0.22), P(0.92, 0.02, 0.22, 0, 0.38, 0), P(0.92, 0.4, 0.015, 0, 0, -0.11, 0.85));
      for (const x of [-0.45, 0.45]) g.push(P(0.02, 0.4, 0.22, x, 0, 0, 0.92));
      g.push(P(1, 0.03, 0.02, 0, 0.385, 0.11, 0.8), P(1, 0.03, 0.02, 0, 0, 0.11, 0.8));
      break;
    case "KIT":
      // the cut plates of one unit, laid on each other
      g.push(P(1.2, 0.03, 0.8), P(1.1, 0.02, 0.7, -0.03, 0.03, 0.02, 0.92), P(0.9, 0.02, 0.62, 0.08, 0.05, -0.04, 0.84));
      break;
    case "SHEET":
      g.push(P(1.22, 0.022, 0.82));
      break;
    case "BENT":
      g.push(P(0.78, 0.02, 0.58), P(0.78, 0.27, 0.02, 0, 0, -0.28, 0.88));
      for (const x of [-0.38, 0.38]) g.push(P(0.02, 0.27, 0.58, x, 0, 0, 0.94));
      break;
    case "PNL":
      // a cabinet on its plinth: two doors with their handles, the roof over them
      g.push(P(0.76, 0.1, 0.56, 0, 0, 0, 0.6), P(0.8, 1.85, 0.6, 0, 0.1, 0), P(0.84, 0.03, 0.64, 0, 1.95, 0, 0.85));
      for (const x of [-0.195, 0.195]) g.push(P(0.37, 1.7, 0.02, x, 0.17, 0.305, 0.93));
      for (const x of [-0.04, 0.04]) g.push(P(0.02, 0.16, 0.03, x, 0.95, 0.32, 0.45));
      break;
    case "PART":
      g.push(P(0.48, 0.06, 0.38));
      break;
  }
  return fuse(g, () => P(0.4, 0.4, 0.4));
}

/** A timber pallet one metre square, 14 cm high — scaled to the stack it carries. */
export const PALLET_H = 0.14;
export function palletGeometry(): THREE.BufferGeometry {
  const g = [B(1, 0.03, 1, 0, PALLET_H - 0.03, 0), B(1, 0.025, 1, 0, 0, 0)];
  for (const x of [-0.42, 0, 0.42]) g.push(B(0.12, PALLET_H - 0.055, 1, x, 0.025, 0));
  return fuse(g, () => B(1, PALLET_H, 1));
}

// ------------------------------------------------------------- the plant

/** What the plant is made of: each tone's theme token (app/globals.css), so
 *  the scene follows light and dark, and how its surface takes the light. */
export const PLANT = {
  concrete: { token: "--floor-concrete", roughness: 0.86, metalness: 0 },
  wall: { token: "--floor-wall", roughness: 0.75, metalness: 0.25 },
  band: { token: "--brand", roughness: 0.7, metalness: 0.2 },
  steel: { token: "--model-steel", roughness: 0.6, metalness: 0.5 },
  machine: { token: "--floor-machine", roughness: 0.5, metalness: 0.25 },
  dark: { token: "--floor-machine-dark", roughness: 0.6, metalness: 0.4 },
  safety: { token: "--floor-safety", roughness: 0.55, metalness: 0.15 },
  hivis: { token: "--floor-hivis", roughness: 0.85, metalness: 0 },
  skin: { token: "--floor-skin", roughness: 0.9, metalness: 0 },
  wood: { token: "--floor-wood", roughness: 0.9, metalness: 0 },
  lane: { token: "--floor-lane", roughness: 0.8, metalness: 0 },
  // the yellow paint of the floor's markings
  line: { token: "--floor-line", roughness: 0.7, metalness: 0 },
  // a machine's own colour, on its head or its ram, and the glass of a window
  accent: { token: "--floor-accent", roughness: 0.45, metalness: 0.2 },
  glass: { token: "--floor-glass", roughness: 0.12, metalness: 0.6 },
  ground: { token: "--floor-ground", roughness: 1, metalness: 0 },
  asphalt: { token: "--floor-asphalt", roughness: 0.95, metalness: 0 },
} as const;
export type PlantTone = keyof typeof PLANT;
const TONES = Object.keys(PLANT) as PlantTone[];

/** How high the walls stand (cut low, to see in), and a crane's girders ride. */
export const WALL_H = 5;
export const CRANE_Y = 4.1;
/** How far a crane's runway reaches each way from the middle of its hall, in metres — past where its bridge rides. */
const CRANE_RUN = 4;

type Parts = Record<PlantTone, THREE.BufferGeometry[]>;

/** One machine (or line, door) at the origin, by what it is: `w` its long
 *  side, `d` across it. A crane and the trailer are not built here — they move (floorMovers.ts). */
function fixtureParts(kind: FloorFixture["kind"], w: number, d: number, add: (tone: PlantTone, ...g: THREE.BufferGeometry[]) => void) {
  switch (kind) {
    case "laser":
      // the enclosed cutting cabin with its window under a band of its maker's colour, the
      // shuttle table beside it carrying a sheet, the console with its screen
      add("machine", B(w * 0.52, 2, d, -w * 0.24, 0, 0), B(w * 0.4, 0.02, d * 0.7, w * 0.26, 0.87, 0), B(0.45, 1.3, 0.35, -w * 0.5 + 0.3, 0, d / 2 + 0.3));
      add("glass", B(w * 0.36, 0.55, 0.04, -w * 0.24, 1.02, d / 2 + 0.02), B(0.32, 0.26, 0.02, -w * 0.5 + 0.3, 0.96, d / 2 + 0.48));
      add("accent", B(w * 0.52 + 0.03, 0.2, d + 0.03, -w * 0.24, 1.7, 0));
      add("dark", B(w * 0.44, 0.85, d * 0.8, w * 0.26, 0, 0), B(w * 0.52, 0.12, d + 0.04, -w * 0.24, 0, 0));
      add("safety", B(0.08, 0.45, 0.08, -w * 0.46, 2, d * 0.4));
      break;
    case "punch":
      // a turret punch: the C-frame over its brush table
      add("dark", B(w * 0.9, 0.85, d * 0.75), B(0.5, 0.25, 0.5, 0, 1.3, 0.15));
      add("machine", B(w, 0.06, d, 0, 0.85, 0), B(0.8, 2.1, 0.7, 0, 0, -d / 2 + 0.4));
      add("accent", B(0.82, 0.55, 1.4, 0, 1.55, -0.2));
      break;
    case "press":
      // a press brake: two side frames, the bed and the ram between them
      for (const x of [-1, 1]) add("machine", B(0.2, 2.2, d * 0.8, (x * (w - 0.2)) / 2, 0, 0));
      add("machine", B(w, 0.3, d * 0.6, 0, 2.2, 0));
      add("accent", B(w - 0.4, 0.7, 0.22, 0, 1.3, 0.2));
      add("dark", B(w - 0.4, 0.9, 0.3, 0, 0, 0.2), B(0.35, 0.45, 0.08, w / 2 - 0.3, 1.25, d / 2 + 0.1));
      add("glass", B(0.27, 0.3, 0.02, w / 2 - 0.3, 1.33, d / 2 + 0.18));
      break;
    case "bench":
      // a welding table with its screen behind, the power source under it and a gas bottle
      add("dark", B(w, 0.06, d, 0, 0.84, 0));
      for (const x of [-1, 1]) for (const z of [-1, 1]) add("dark", B(0.07, 0.84, 0.07, x * (w / 2 - 0.08), 0, z * (d / 2 - 0.08)));
      add("steel", B(w + 0.3, 1.7, 0.04, 0, 0.15, -d / 2 - 0.2));
      for (const x of [-1, 1]) add("dark", B(0.05, 1.9, 0.05, (x * (w + 0.3)) / 2, 0, -d / 2 - 0.2));
      add("machine", B(0.4, 0.55, 0.5, w / 2 - 0.4, 0, 0), C(0.11, 1.35, -w / 2 - 0.25, 0, -d / 2));
      break;
    case "blast":
      // the blast cabinet, its elevator, and the dust collector piped to it
      add("machine", B(w * 0.7, 3.2, d, -w * 0.15, 0, 0));
      add("steel", C(0.55, 3, w / 2 - 0.55, 0, d / 2 - 0.6));
      add("accent", B(0.7, 4.2, 0.7, w * 0.1, 0, -d / 2 + 0.4), B(w * 0.7 + 0.03, 0.3, d + 0.03, -w * 0.15, 2.5, 0));
      add("dark", B(1.3, 0.3, 0.3, w * 0.25, 3, d / 2 - 0.6), B(0.06, 2.6, d * 0.7, -w / 2 + 0.06, 0.2, 0));
      break;
    case "line":
      // the powder booth, then the curing oven with its stacks; the conveyor's
      // rail runs the line's length, through both, open where parts are hung and taken off
      add("machine", B(w * LINE.booth[1], 2.8, d, w * LINE.booth[0], 0, 0));
      // the booth's windows, front and back, and the band round the oven's eaves
      add("glass", B(w * LINE.booth[1] * 0.55, 0.9, d + 0.04, w * LINE.booth[0], 1.2, 0));
      add("accent", B(w * LINE.oven[1] + 0.03, 0.28, d * 0.9 + 0.03, w * LINE.oven[0], 2.1, 0));
      add("dark", B(w * LINE.oven[1], 2.6, d * 0.9, w * LINE.oven[0], 0, 0), B(w * LINE.booth[1] * 0.7, 0.1, d * 0.5, w * LINE.booth[0], 2.8, 0));
      for (const x of [-0.25, 0.25]) add("steel", C(0.22, 1.6, w * (LINE.oven[0] + x * LINE.oven[1]), 2.6, 0));
      add("steel", B(w, 0.08, 0.08, 0, RAIL_Y, 0));
      for (const x of [-1, 1]) add("steel", B(0.1, RAIL_Y, 0.1, (x * (w - 0.1)) / 2, 0, 0));
      break;
    case "door":
      for (const x of [-1, 1]) add("steel", B(0.3, 3.2, 0.3, (x * w) / 2, 0, 0));
      add("steel", B(w + 0.3, 0.3, 0.3, 0, 3.2, 0));
      break;
  }
}

/** How high a paint line's conveyor rail runs: through the booth and the oven. */
export const RAIL_Y = 2.3;
/** A paint line along its length (1 = the whole line, 0 its middle): where the
 *  booth and the oven stand, each its middle and its length. Parts are hung
 *  before the booth, flash off between the two, and cool past the oven. */
export const LINE = { booth: [-0.27, 0.19], oven: [0.13, 0.38] } as const;

/** Someone in a hi-vis vest and a hard hat, 1.75 m to the top of the hat, standing at the origin — by the tone of each part. */
function personParts(): Partial<Record<PlantTone, THREE.BufferGeometry[]>> {
  return {
    dark: [-1, 1].flatMap((side) => [B(0.14, 0.84, 0.2, side * 0.09, 0, 0), B(0.1, 0.5, 0.13, side * 0.26, 0.86, 0)]),
    hivis: [B(0.4, 0.58, 0.24, 0, 0.84, 0)],
    skin: [new THREE.SphereGeometry(0.11, 8, 6).translate(0, 1.54, 0)],
    safety: [new THREE.SphereGeometry(0.13, 8, 4, 0, Math.PI * 2, 0, Math.PI / 2).translate(0, 1.58, 0)],
  };
}

/** How high a machine's lamp stands, by what the machine is: over its tallest part. */
const LAMP_Y: Partial<Record<FloorFixture["kind"], number>> = { laser: 2.75, punch: 2.4, press: 2.8, blast: 4.5, line: 3.2 };

/** How far apart the slab's joints run, in metres. */
const JOINT = 6;

/** The concrete's grain and its joints: one panel of the slab between its
 *  joints, laid again and again (white where plain — it shades the slab's colour). */
function concreteMap(plan: FloorPlan): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = c.height = 512;
  const g = c.getContext("2d");
  if (g) {
    g.fillStyle = "#fff";
    g.fillRect(0, 0, 512, 512);
    // a fixed sequence, so the floor looks the same on every visit
    let seed = 20261117;
    const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
    for (let i = 0; i < 2600; i++) {
      const v = 205 + Math.floor(rnd() * 40);
      g.fillStyle = `rgba(${v},${v},${v},${0.12 + rnd() * 0.2})`;
      g.fillRect(rnd() * 512, rnd() * 512, 2 + rnd() * 6, 2 + rnd() * 6);
    }
    // the joint, along two edges of the panel
    g.fillStyle = "rgba(120,120,120,0.5)";
    g.fillRect(0, 0, 512, 3);
    g.fillRect(0, 0, 3, 512);
  }
  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(plan.w / JOINT, plan.d / JOINT);
  map.anisotropy = 4;
  return map;
}

export interface Plant {
  group: THREE.Group;
  /** The plant's materials, one a tone — for what moves in it to wear the same. */
  materials: Record<PlantTone, THREE.MeshStandardMaterial>;
  /** Colours every material of the plant in the theme's tokens, as they stand now. */
  paint: (css: CSSStyleDeclaration) => void;
  /** The slab's colour, as last painted — what a faded piece fades into. */
  concrete: THREE.Color;
  /** Each outer wall with its columns, and the side of it the plant is on:
   *  shown only to a camera on that side, so no wall stands in the way. */
  walls: { group: THREE.Group; inside: (camera: THREE.Vector3) => boolean }[];
  /** What stands in the plant — the machines, the lines, the cranes, the
   *  people: a click on one is not a click on the piece behind it. */
  solids: THREE.Mesh[];
  /** The fixtures that carry a name, and where it sits — `door` on the delivery door's, the way out of the plant. */
  signs: { label: string; at: THREE.Vector3; door?: boolean }[];
  /** Lights each machine's lamp in its state's colour, by the machine's code — out where the records do not say. */
  setMachines: (states: Readonly<Record<string, MachineState | null>>) => void;
  /** Draws the lanes an order's pieces take next (by their place among the plan's) over the floor's paint — none for [] . */
  setPath: (routes: readonly number[]) => void;
  /** Stands as many people in each bay as it has in today, at its machines in turn — at every station of a bay
   *  while its people are not known (null). Says which fixtures (by their place in the plan) have someone at them. */
  setCrew: (people: Readonly<Record<FloorZone, number | null>> | null) => ReadonlySet<number>;
  dispose: () => void;
}

/** How far the ground reaches past the slab, how wide a forklift's lane is
 *  painted, and how wide the yellow line along its edges, in metres. */
const APRON = 16;
const LANE_W = 2.6;
const LINE_W = 0.12;
/** How high each coat of paint lies on the slab, in metres — far enough apart to stay apart from the far end of the yard:
 *  a lane's yellow edge under its grey, both under a bay's wash and the line painted round it (a strip `outline` thick,
 *  standing on the wash's height — components/Floor3D.tsx), the parking boxes and the doors' dashes over them all. */
export const PAINT_Y = { line: 0.002, lane: 0.005, wash: 0.01, outline: 0.006, mark: 0.02, path: 0.026 } as const;
/** How wide the stripe that draws an order's way down a lane is, in metres. */
const PATH_W = 0.5;
/** The road past the delivery door: how wide, and how far it runs each way — as far as a trailer drives. */
const ROAD = { w: 6, run: 40 } as const;

/** A canvas white in its middle and fading to black towards its edges — over
 *  `x` of its width at each side, `y` of its height at top and bottom (0 for
 *  none): where a patch of ground shows, and where it fades out. */
function fadeCanvas(x: number, y: number): HTMLCanvasElement {
  const c = document.createElement("canvas");
  c.width = c.height = 128;
  const g = c.getContext("2d");
  if (g) {
    const band = (across: boolean, edge: number) => {
      const r = across ? g.createLinearGradient(0, 0, 128, 0) : g.createLinearGradient(0, 0, 0, 128);
      for (const [at, tone] of [[0, "#000"], [edge, "#fff"], [1 - edge, "#fff"], [1, "#000"]] as const) r.addColorStop(at, tone);
      g.fillStyle = r;
      g.fillRect(0, 0, 128, 128);
    };
    g.fillStyle = "#fff";
    g.fillRect(0, 0, 128, 128);
    if (x > 0) band(true, x);
    g.globalCompositeOperation = "multiply";
    if (y > 0) band(false, y);
  }
  return c;
}
/** How high the dispatch door's opening stands. */
const GATE_H = 3.4;

/** The plant: its slab on its apron, walls and columns, the forklifts' lanes,
 *  every standing fixture of the plan and the people at them. */
export function buildPlant(plan: FloorPlan): Plant {
  const group = new THREE.Group();
  const map = concreteMap(plan);
  const materials = Object.fromEntries(
    TONES.map((t) => [t, new THREE.MeshStandardMaterial({ roughness: PLANT[t].roughness, metalness: PLANT[t].metalness, ...(t === "concrete" ? { map } : {}) })]),
  ) as Record<PlantTone, THREE.MeshStandardMaterial>;
  const made: THREE.BufferGeometry[] = [];
  /** One mesh a tone out of the parts gathered, added to `into`. */
  const meshes = (parts: Parts, into: THREE.Object3D, shadow = true) => {
    for (const tone of TONES) {
      if (parts[tone].length === 0) continue;
      const geo = fuse(parts[tone]);
      made.push(geo);
      const mesh = new THREE.Mesh(geo, materials[tone]);
      mesh.castShadow = shadow;
      mesh.receiveShadow = true;
      into.add(mesh);
    }
  };
  const bucket = () => Object.fromEntries(TONES.map((t) => [t, [] as THREE.BufferGeometry[]])) as Parts;

  // the slab
  const slab = new THREE.Mesh(new THREE.BoxGeometry(plan.w, 0.3, plan.d), materials.concrete);
  slab.position.y = -0.15;
  slab.receiveShadow = true;
  made.push(slab.geometry);
  group.add(slab);

  // the ground round it, fading out at its edge, and the road the trailers take past the delivery door
  const fades = [new THREE.CanvasTexture(fadeCanvas(0.14, 0.18)), new THREE.CanvasTexture(fadeCanvas(0, 0.36))];
  Object.assign(materials.ground, { alphaMap: fades[0], transparent: true, depthWrite: false });
  Object.assign(materials.asphalt, { alphaMap: fades[1], transparent: true, depthWrite: false });
  const flat = (w: number, d: number, x: number, y: number, z: number, material: THREE.Material) => {
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, d), material);
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.set(x, y, z);
    mesh.receiveShadow = true;
    made.push(mesh.geometry);
    group.add(mesh);
    return mesh;
  };
  const apron = flat(plan.w + 2 * APRON, plan.d + 2 * APRON, 0, -0.04, 0, materials.ground);
  const dock = plan.fixtures.find((f) => f.kind === "truck");
  const road = dock ? flat(ROAD.w, 2 * ROAD.run, dock.x, -0.02, dock.z, materials.asphalt) : null;
  // both fade, so neither writes depth: drawn in this order from wherever the camera stands, under every shadow
  apron.renderOrder = -2;
  if (road) road.renderOrder = -1;

  // what is painted on the concrete: the forklifts' lanes — a strip along every
  // leg, rounded at its corners, a yellow line along its edges — the boxes the
  // forklifts park in, and a dashed line across each door's threshold
  const laneShape = (wide: number, y: number) => {
    const strips: THREE.BufferGeometry[] = [];
    const drawn = new Set<string>();
    for (const route of plan.routes) {
      route.path.forEach(([x, z], i) => {
        if (!drawn.has(`${x}|${z}`)) strips.push(new THREE.CircleGeometry(wide / 2, 24).rotateX(-Math.PI / 2).translate(x, y, z));
        drawn.add(`${x}|${z}`);
        if (i === 0) return;
        const [ax, az] = route.path[i - 1];
        const leg = [`${ax}|${az}`, `${x}|${z}`].sort().join(">");
        if (drawn.has(leg)) return;
        drawn.add(leg);
        strips.push(new THREE.PlaneGeometry(Math.hypot(x - ax, z - az), wide).rotateX(-Math.PI / 2).rotateY(-Math.atan2(z - az, x - ax)).translate((ax + x) / 2, y, (az + z) / 2));
      });
    }
    return strips;
  };
  /** A strip of paint on the floor. */
  const mark = (w: number, d: number, x: number, z: number) => new THREE.PlaneGeometry(w, d).rotateX(-Math.PI / 2).translate(x, PAINT_Y.mark, z);
  const marks = laneShape(LANE_W + 2 * LINE_W, PAINT_Y.line);
  for (const box of plan.parking.map(parkBox)) {
    for (const side of [-1, 1]) marks.push(mark(LINE_W, box.d, box.x + (side * box.w) / 2, box.z), mark(box.w + LINE_W, LINE_W, box.x, box.z + (side * box.d) / 2));
  }
  for (const f of plan.fixtures) {
    if (f.kind !== "door") continue;
    // squares a pace apart, post to post
    const wide = f.turn ? f.d : f.w;
    const n = Math.floor((wide - 0.6) / 0.7);
    for (let i = 0; i <= n; i++) {
      const at = (i - n / 2) * 0.7;
      marks.push(f.turn ? mark(0.3, 0.35, f.x, f.z + at) : mark(0.35, 0.3, f.x + at, f.z));
    }
  }
  const painted = [new THREE.Mesh(fuse(marks), materials.line), new THREE.Mesh(fuse(laneShape(LANE_W, PAINT_Y.lane)), materials.lane)];
  for (const mesh of painted) {
    mesh.receiveShadow = true;
    made.push(mesh.geometry);
    group.add(mesh);
  }
  // an order's way: a stripe down the middle of each lane, one mesh a lane, shown for the lanes its pieces take next
  const pathTone = new THREE.MeshBasicMaterial();
  const paths = plan.routes.map((route) => {
    const strips = route.path.flatMap(([x, z], i) => {
      const joint = new THREE.CircleGeometry(PATH_W / 2, 12).rotateX(-Math.PI / 2).translate(x, PAINT_Y.path, z);
      if (i === 0) return [joint];
      const [ax, az] = route.path[i - 1];
      return [joint, new THREE.PlaneGeometry(Math.hypot(x - ax, z - az), PATH_W).rotateX(-Math.PI / 2).rotateY(-Math.atan2(z - az, x - ax)).translate((ax + x) / 2, PAINT_Y.path, (az + z) / 2)];
    });
    const mesh = new THREE.Mesh(fuse(strips), pathTone);
    mesh.visible = false;
    made.push(mesh.geometry);
    group.add(mesh);
    return mesh;
  });
  const flats: THREE.Object3D[] = [slab, apron, ...painted, ...paths, ...(road ? [road] : [])];

  // the machines, the lines, the cranes, the door — and where someone stands at them, a bay
  const inside = bucket();
  const signs: Plant["signs"] = [];
  const stations = Object.fromEntries(FLOOR_ZONES.map((z) => [z, [] as { at: [number, number]; fixture: number }[]])) as Record<FloorZone, { at: [number, number]; fixture: number }[]>;
  plan.fixtures.forEach((f, i) => {
    // built along x, then turned where its long side runs down the plan
    const [w, d] = f.turn ? [f.d, f.w] : [f.w, f.d];
    fixtureParts(f.kind, w, d, (tone, ...g) => inside[tone].push(...g.map((x) => (f.turn ? x.rotateY(Math.PI / 2) : x).translate(f.x, 0, f.z))));
    const at = stationOf(f, i);
    const zone = FIXTURE_ZONE[f.kind];
    if (at && zone) stations[zone].push({ at, fixture: i });
    if (f.label) signs.push({ label: f.label, at: new THREE.Vector3(f.x, f.kind === "line" ? 1.3 : 0, fixtureFront(f)), ...(f.kind === "door" && f.turn ? { door: true } : {}) });
    // a crane's runway: a beam under each end of its bridge, as far as it rides, on a column at each end
    if (f.kind === "crane") {
      for (const x of [f.x - f.w / 2, f.x + f.w / 2]) {
        inside.safety.push(B(0.3, 0.32, 2 * CRANE_RUN, x, CRANE_Y - 0.3, f.z));
        for (const z of [f.z - CRANE_RUN + 0.15, f.z + CRANE_RUN - 0.15]) inside.steel.push(B(0.26, CRANE_Y - 0.3, 0.26, x, 0, z));
      }
    }
  });
  if (plan.parking.length) {
    const xs = plan.parking.map((p) => p[0]);
    const box = parkBox(plan.parking[0]);
    signs.push({ label: "Forklifts", at: new THREE.Vector3((Math.min(...xs) + Math.max(...xs)) / 2, 0, box.z + box.d / 2) });
  }
  meshes(inside, group);

  // the people: one instanced mesh a tone, an instance a station — as many drawn as the bays have people in
  const body = personParts();
  const spots = FLOOR_ZONES.flatMap((zone) => stations[zone].map((s) => ({ zone, ...s })));
  const people = (Object.keys(body) as PlantTone[]).map((tone) => {
    const geo = fuse(body[tone]!);
    made.push(geo);
    const mesh = new THREE.InstancedMesh(geo, materials[tone], Math.max(1, spots.length));
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
    return mesh;
  });
  const m4 = new THREE.Matrix4();
  const setCrew: Plant["setCrew"] = (crew) => {
    const left: Partial<Record<FloorZone, number | null>> = { ...crew };
    // a bay's stations in turn, while it still has someone to stand at them — all of them while its people are not known
    const shown = spots.filter((s) => {
      const n = left[s.zone] ?? null;
      if (n === null) return true;
      left[s.zone] = n - 1;
      return n > 0;
    });
    for (const mesh of people) {
      shown.forEach((s, i) => mesh.setMatrixAt(i, m4.makeTranslation(s.at[0], 0, s.at[1])));
      mesh.count = shown.length;
      mesh.instanceMatrix.needsUpdate = true;
      mesh.computeBoundingSphere();
    }
    return new Set(shown.map((s) => s.fixture));
  };
  setCrew(null);
  const solids = group.children.filter((o): o is THREE.Mesh => o instanceof THREE.Mesh && !flats.includes(o));

  // a lamp over each machine the plan names: lit in its state's colour, out while that is not known
  // a light, not a painted thing: it shows its colour whatever the sun does to the floor
  const lampGeo = fuse([new THREE.SphereGeometry(0.27, 14, 10).translate(0, 0.42, 0), C(0.04, 0.3)]);
  made.push(lampGeo);
  const lampTones = Object.fromEntries(MACHINE_STATES.map((s) => [s, new THREE.MeshBasicMaterial()])) as Record<MachineState, THREE.MeshBasicMaterial>;
  const lamps = plan.fixtures.flatMap((f) => {
    const y = LAMP_Y[f.kind];
    if (!f.machine || y === undefined) return [];
    const mesh = new THREE.Mesh(lampGeo, lampTones.idle);
    // over the booth on a paint line, the cabin on a laser; over the middle of the others
    const off = f.kind === "line" ? f.w * LINE.booth[0] : f.kind === "laser" ? -f.w * 0.24 : 0;
    mesh.position.set(f.x + off, y, f.z);
    mesh.visible = false;
    group.add(mesh);
    return [{ code: f.machine, mesh }];
  });
  const setMachines: Plant["setMachines"] = (states) => {
    for (const lamp of lamps) {
      const state = states[lamp.code] ?? null;
      lamp.mesh.visible = state !== null;
      if (state) lamp.mesh.material = lampTones[state];
    }
  };

  // the outer walls: cladding over a band in the company's green, on steel columns
  const hw = plan.w / 2, hd = plan.d / 2;
  const sides: { along: "x" | "z"; at: number; inside: (c: THREE.Vector3) => boolean }[] = [
    { along: "x", at: -hd, inside: (c) => c.z > -hd },
    { along: "x", at: hd, inside: (c) => c.z < hd },
    { along: "z", at: -hw, inside: (c) => c.x > -hw },
    { along: "z", at: hw, inside: (c) => c.x < hw },
  ];
  const walls = sides.map((s) => {
    const parts = bucket();
    const len = (s.along === "x" ? plan.w : plan.d) + 0.3;
    const box = (tone: PlantTone, l: number, h: number, t: number, y: number, off = 0) =>
      parts[tone].push(s.along === "x" ? B(l, h, t, off, y, s.at) : B(t, h, l, s.at, y, off));
    // the doors that open in this wall: the stretches left out of it
    const gaps = plan.fixtures
      .filter((f) => f.kind === "door" && (s.along === "x" ? !f.turn && Math.abs(f.z - s.at) < 0.6 : !!f.turn && Math.abs(f.x - s.at) < 0.6))
      .map((f): [number, number] => (s.along === "x" ? [f.x - f.w / 2, f.x + f.w / 2] : [f.z - f.d / 2, f.z + f.d / 2]))
      .sort((a, b) => a[0] - b[0]);
    let from = -len / 2;
    for (const [a, b] of [...gaps, [len / 2, len / 2] as [number, number]]) {
      if (a > from) {
        box("band", a - from, 1.1, 0.16, 0, (from + a) / 2);
        box("wall", a - from, WALL_H - 1.1, 0.12, 1.1, (from + a) / 2);
      }
      // over a door, the wall carries on
      if (b > a) box("wall", b - a, WALL_H - GATE_H, 0.12, GATE_H, (a + b) / 2);
      from = b;
    }
    const bays = Math.round(len / 7.2);
    for (let i = 0; i <= bays; i++) {
      const at = -len / 2 + (i * len) / bays;
      if (!gaps.some(([a, b]) => at > a - 0.3 && at < b + 0.3)) box("steel", 0.3, WALL_H + 0.2, 0.34, 0, at);
      // a strip of windows in each bay of the cladding, high up
      if (i < bays) box("dark", len / bays - 1.6, 0.9, 0.2, WALL_H - 1.7, at + len / bays / 2);
    }
    // the eaves beam the cladding hangs from
    box("steel", len, 0.22, 0.26, WALL_H);
    const g = new THREE.Group();
    // a wall casts no shadow: the light comes in as through its roof lights
    meshes(parts, g, false);
    group.add(g);
    return { group: g, inside: s.inside };
  });

  return {
    group,
    materials,
    paint: (css) => {
      for (const t of TONES) materials[t].color.set(readVar(css, PLANT[t].token));
      for (const s of MACHINE_STATES) lampTones[s].color.set(readVar(css, MACHINE_STATE_COLOR[s]));
      pathTone.color.set(readVar(css, "--brand"));
    },
    concrete: materials.concrete.color,
    walls,
    solids,
    signs,
    setMachines,
    setCrew,
    setPath: (routes) => paths.forEach((mesh, i) => { mesh.visible = routes.includes(i); }),
    dispose: () => {
      made.forEach((g) => g.dispose());
      people.forEach((mesh) => mesh.dispose());
      Object.values(lampTones).forEach((m) => m.dispose());
      pathTone.dispose();
      map.dispose();
      fades.forEach((f) => f.dispose());
      Object.values(materials).forEach((m) => m.dispose());
    },
  };
}
