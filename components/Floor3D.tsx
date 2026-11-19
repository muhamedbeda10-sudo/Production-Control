"use client";

import { useEffect, useRef } from "react";
import * as THREE from "three";
import { MapControls } from "three/examples/jsm/controls/MapControls.js";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { FLOOR_FINISHES, FLOOR_PLAN, FLOOR_ZONES, FLOOR_ZONE_COLOR, PIECE_SIZE, type FloorFinish, type FloorPiece, type FloorPlan, type FloorRect, type FloorShape, type FloorZone } from "@/lib/domain/floor3d";
import { FINISH_SURFACE, PAINT_Y, PALLET_H, PLANT, WALL_H, buildPlant, palletGeometry, shapeGeometry, type Plant } from "@/components/floorScene";
import { buildMovers, type Movers } from "@/components/floorMovers";
import type { MachineState } from "@/lib/domain/floorMachines";
import type { FloorRun } from "@/lib/domain/floorMotion";
import { lessMotionNow, readVar, watchTheme } from "@/components/webgl";

// The plant's floor drawn in three.js as it stands: the building and its
// machines (components/floorScene.ts), each bay marked on the concrete in its
// stage's colour, and in each bay the pieces it has finished and the next has
// not taken (lib/domain/floor3d.ts lays them out) — a transformer's component
// as itself, a kit of cut plates before it is welded, a panel as sheets, bent
// shells, then a cabinet; the flat and small ones on pallets. A piece wears
// its finish (cut sheet, raw steel, shot blasted, painted) and the colour the
// page gives its lot. Every shape and finish is one instanced mesh.
// What moves — the plant's two forklifts on their lanes, the cranes, the paint lines'
// conveyors, the welders' arcs — is components/floorMovers.ts, ticked by a
// frame loop that runs only while the page asks for motion.
// Loaded on its own (next/dynamic, no SSR) so three.js reaches only the 3D
// pages. Colours are the theme's tokens, read again when the theme changes.
// Still, the scene is drawn on demand — a turn, a pick, a resize, a flight to a bay.
// It is moved about as a map is: a drag slides the floor under the pointer, a
// right-drag (or two fingers) turns it, the wheel (or a pinch) zooms towards
// where the pointer is, and the arrow keys slide it — never off the plant.

export type FloorPick = { lot: number } | { zone: FloorZone } | null;

export interface Floor3DProps {
  pieces: readonly FloorPiece[];
  /** Each lot's colour (a CSS colour: a token of the theme, or a paint's own), by the lot's index. */
  colors: readonly string[];
  /** The lots lit — the rest fade into the floor; null lights every one. */
  lit: ReadonlySet<number> | null;
  /** The lot under the pointer, here or in the list beside. */
  hot: number | null;
  /** The bay picked: outlined, and the camera flies to it. */
  zone: FloorZone | null;
  /** Each bay's label over its pad. */
  labels: Record<FloorZone, string>;
  /** The lanes that have something to carry: the plant's forklifts share them. */
  runs: readonly FloorRun[];
  /** Whether the floor moves: off, everything stands where it is. */
  animate: boolean;
  /** Bumped to bring the camera back to the whole floor. */
  view: number;
  /** Each machine's state by its code: its lamp is lit in the state's colour, and out where the records do not say. */
  machines: Readonly<Record<string, MachineState | null>>;
  /** The people each bay has in today — null for a bay (or for all) while that is not known: someone stands at every station then. */
  crew: Readonly<Record<FloorZone, number | null>> | null;
  /** The paint each paint line is on now, by the line's machine code (a CSS colour). */
  linePaint: Readonly<Record<string, string | null>>;
  /** The wall screen's tour: the camera goes round the bays by itself, a bay at a time and the whole floor between rounds. */
  tour: boolean;
  /** The lanes the picked order's pieces take next (by their place among the plan's): drawn on the floor. */
  path: readonly number[];
  /** Said on the delivery door's sign after its name ("12 today") — null while nothing was delivered today, and no trailer waits at it then. */
  doorNote: string | null;
  onPick: (pick: FloorPick) => void;
  onHover: (lot: number | null) => void;
  /** The renderer could not start, or lost its context. */
  onFail: () => void;
  label: string;
}

interface Pad {
  zone: FloorZone;
  rect: FloorRect;
  fill: THREE.MeshStandardMaterial;
  line: THREE.MeshStandardMaterial;
  mesh: THREE.Mesh;
}

interface Built {
  scene: THREE.Scene;
  plant: Plant;
  movers: Movers;
  pads: Pad[];
  /** The pieces' materials, one a finish: each instance carries its own colour. */
  finishes: Record<FloorFinish, THREE.MeshStandardMaterial>;
  pallet: THREE.MeshStandardMaterial;
  geos: Map<FloorShape | "pallet", THREE.BufferGeometry>;
  /** The instanced meshes on the floor — one a shape and finish, and the
   *  pallets; userData.lots[i] is instance i's lot. */
  meshes: THREE.InstancedMesh[];
  /** The pieces were laid again: the next render draws their shadows afresh. */
  shadowsDue: boolean;
  /** The whole floor: the plant, and the truck in its yard — what the light and the first view hold. */
  whole: FloorRect;
}

/** How long the wall screen's tour stays on a bay, in milliseconds. */
const TOUR_MS = 12_000;

/** How high the camera's fit reckons what stands in a bay, in metres. */
const BAY_H = 3.2;

/** The patch that holds every one of `rects`. */
function boundsOf(rects: readonly FloorRect[]): FloorRect {
  const x0 = Math.min(...rects.map((r) => r.x - r.w / 2)), x1 = Math.max(...rects.map((r) => r.x + r.w / 2));
  const z0 = Math.min(...rects.map((r) => r.z - r.d / 2)), z1 = Math.max(...rects.map((r) => r.z + r.d / 2));
  return { x: (x0 + x1) / 2, z: (z0 + z1) / 2, w: x1 - x0, d: z1 - z0 };
}

function build(plan: FloorPlan): Built {
  const scene = new THREE.Scene();
  const plant = buildPlant(plan);
  const movers = buildMovers(plan, plant);
  scene.add(plant.group, movers.group);

  // each bay marked on the concrete: its outline painted in its stage's colour, a wash of it inside
  const pads = FLOOR_ZONES.flatMap((zone) => plan.zones[zone].pads.map((rect): Pad => {
    const fill = new THREE.MeshStandardMaterial({ roughness: 0.95, metalness: 0, transparent: true, depthWrite: false });
    const line = new THREE.MeshStandardMaterial({ roughness: 0.8, metalness: 0 });
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(rect.w, rect.d), fill);
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.set(rect.x, PAINT_Y.wash, rect.z);
    mesh.receiveShadow = true;
    mesh.userData.zone = zone;
    scene.add(mesh);
    for (const [w, d, x, z] of [
      [rect.w, 0.12, rect.x, rect.z - rect.d / 2], [rect.w, 0.12, rect.x, rect.z + rect.d / 2],
      [0.12, rect.d, rect.x - rect.w / 2, rect.z], [0.12, rect.d, rect.x + rect.w / 2, rect.z],
    ] as const) {
      const r = new THREE.Mesh(new THREE.BoxGeometry(w, PAINT_Y.outline, d), line);
      r.position.set(x, PAINT_Y.wash + PAINT_Y.outline / 2, z);
      r.receiveShadow = true;
      scene.add(r);
    }
    return { zone, rect, fill, line, mesh };
  }));

  // daylight through the roof, and the sky's fill
  const span = Math.max(plan.w, plan.d);
  scene.add(new THREE.HemisphereLight(0xffffff, 0x777777, 0.6));
  // lower in the sky than overhead, so what stands on the floor throws a shadow that shows its shape
  const sun = new THREE.DirectionalLight(0xffffff, 2.5);
  sun.position.set(span * 0.42, span * 0.8, span * 0.5);
  sun.castShadow = true;
  sun.shadow.mapSize.setScalar(2048);
  sun.shadow.normalBias = 0.03;
  sun.shadow.radius = 2.5;
  // the shadow map holds the plant and no more: its box, as the light sees it
  const eye = sun.shadow.camera;
  eye.position.copy(sun.position);
  eye.lookAt(0, 0, 0);
  eye.updateMatrixWorld();
  const seen = new THREE.Box3();
  const corner = new THREE.Vector3();
  // … and the truck in its yard
  const yard = boundsOf([{ x: 0, z: 0, w: plan.w, d: plan.d }, ...plan.fixtures.filter((f) => f.kind === "truck")]);
  for (const x of [-1, 1]) for (const z of [-1, 1]) for (const y of [0, WALL_H + 1]) {
    seen.expandByPoint(corner.set(yard.x + (x * yard.w) / 2, y, yard.z + (z * yard.d) / 2).applyMatrix4(eye.matrixWorldInverse));
  }
  Object.assign(eye, { left: seen.min.x - 1, right: seen.max.x + 1, bottom: seen.min.y - 1, top: seen.max.y + 1, near: Math.max(0.5, -seen.max.z - 1), far: -seen.min.z + 1 });
  eye.updateProjectionMatrix();
  scene.add(sun);

  const finishes = Object.fromEntries(
    FLOOR_FINISHES.map((f) => [f, new THREE.MeshStandardMaterial({ ...FINISH_SURFACE[f], vertexColors: true })]),
  ) as Record<FloorFinish, THREE.MeshStandardMaterial>;
  const pallet = new THREE.MeshStandardMaterial({ roughness: 0.9, metalness: 0 });
  return { scene, plant, movers, pads, finishes, pallet, geos: new Map(), meshes: [], shadowsDue: true, whole: yard };
}

/** Puts the pieces on the floor: one instanced mesh a shape and finish, the
 *  flat and small ones on pallets. */
function place(b: Built, pieces: readonly FloorPiece[]) {
  for (const m of b.meshes) {
    b.scene.remove(m);
    m.dispose();
  }
  b.meshes = [];
  b.shadowsDue = true;
  const geoOf = (key: FloorShape | "pallet") => {
    let geo = b.geos.get(key);
    if (!geo) {
      geo = key === "pallet" ? palletGeometry() : shapeGeometry(key);
      b.geos.set(key, geo);
    }
    return geo;
  };
  const add = (geo: THREE.BufferGeometry, material: THREE.Material, of: readonly FloorPiece[], matrix: (p: FloorPiece, m: THREE.Matrix4) => void) => {
    const mesh = new THREE.InstancedMesh(geo, material, of.length);
    const m4 = new THREE.Matrix4();
    of.forEach((p, i) => { matrix(p, m4); mesh.setMatrixAt(i, m4); });
    mesh.instanceMatrix.needsUpdate = true;
    mesh.computeBoundingSphere();
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.userData.lots = of.map((p) => p.lot);
    b.scene.add(mesh);
    b.meshes.push(mesh);
    return mesh;
  };
  // one pass: the pieces by shape and finish, and the foot of every stack that stands on a pallet
  const groups = new Map<string, FloorPiece[]>();
  const feet: FloorPiece[] = [];
  for (const p of pieces) {
    const key = `${p.shape}|${p.finish}`;
    const g = groups.get(key);
    if (g) g.push(p); else groups.set(key, [p]);
    if (p.y === 0 && PIECE_SIZE[p.shape].pallet) feet.push(p);
  }
  for (const of of groups.values()) {
    const { shape, finish } = of[0];
    const lift = PIECE_SIZE[shape].pallet ? PALLET_H : 0;
    add(geoOf(shape), b.finishes[finish], of, (p, m) => m.makeTranslation(p.x, p.y + lift, p.z));
  }
  if (feet.length) {
    const at = new THREE.Vector3(), turn = new THREE.Quaternion(), size = new THREE.Vector3();
    add(geoOf("pallet"), b.pallet, feet, (p, m) => m.compose(at.set(p.x, 0, p.z), turn, size.set(PIECE_SIZE[p.shape].w + 0.06, 1, PIECE_SIZE[p.shape].d + 0.06))).userData.pallet = true;
  }
}

type Paint = Pick<Floor3DProps, "colors" | "lit" | "hot" | "zone">;
const WHITE = new THREE.Color(0xffffff);

/** Colours the plant, the bays and every piece: its lot's colour, faded when
 *  its lot is not lit, brightened under the pointer. */
function paint(b: Built, p: Paint, render: () => void) {
  const css = getComputedStyle(document.documentElement);
  b.plant.paint(css);
  b.movers.paint(css, p.colors);
  const floor = b.plant.concrete;
  for (const pad of b.pads) {
    const tone = new THREE.Color(readVar(css, FLOOR_ZONE_COLOR[pad.zone]));
    const picked = p.zone === pad.zone;
    pad.fill.color.copy(tone);
    pad.fill.opacity = picked ? 0.34 : 0.1;
    pad.line.color.copy(tone);
    pad.line.emissive.copy(tone);
    pad.line.emissiveIntensity = picked ? 0.8 : 0.15;
  }
  const tones = new Map<string, THREE.Color>();
  const toneOf = (value: string) => {
    let c = tones.get(value);
    if (!c) {
      c = new THREE.Color(readVar(css, value));
      tones.set(value, c);
    }
    return c;
  };
  // a pallet is timber whatever stands on it
  const wood = toneOf(PLANT.wood.token);
  const c = new THREE.Color();
  for (const mesh of b.meshes) {
    const lots = mesh.userData.lots as number[];
    const pallet = mesh.userData.pallet === true;
    lots.forEach((lot, i) => {
      c.copy(pallet ? wood : toneOf(p.colors[lot] ?? "var(--prod-other)"));
      if (p.lit && !p.lit.has(lot)) c.lerp(floor, 0.82);
      if (p.hot === lot) c.lerp(WHITE, pallet ? 0.15 : 0.4);
      mesh.setColorAt(i, c);
    });
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  }
  render();
}

interface Stage {
  built: Built;
  render: () => void;
  /** Starts or stops the frame loop that moves the floor. */
  play: (on: boolean) => void;
  home: () => void;
  fly: (zone: FloorZone) => void;
  setLabels: (labels: Record<FloorZone, string>) => void;
  setDoorNote: (note: string | null) => void;
  /** Puts the camera back on the whole floor at once, as the stage's size has it — no flight: the stage is about to change size. */
  settle: () => void;
  /** The machines' lamps, the people in each bay and the paint lines' paint — what the plant's records say of today. */
  setToday: (today: Pick<Floor3DProps, "machines" | "crew" | "linePaint">) => void;
}

export default function Floor3D({ pieces, colors, lit, hot, zone, labels, runs, animate, view, machines, crew, linePaint, path, tour, doorNote, onPick, onHover, onFail, label }: Floor3DProps) {
  const host = useRef<HTMLDivElement>(null);
  const stage = useRef<Stage | null>(null);
  const picks = useRef({ onPick, onHover, onFail });
  useEffect(() => {
    picks.current = { onPick, onHover, onFail };
  }, [onPick, onHover, onFail]);
  // the latest props, for the paint the theme observer runs
  const props = useRef<Paint>({ colors, lit, hot, zone });
  const firstPieces = useRef(pieces);
  const firstLabels = useRef(labels);
  const latestRuns = useRef(runs);
  // "back to the whole floor": every bump after the first render
  const firstView = useRef(view);
  useEffect(() => {
    if (view !== firstView.current) stage.current?.home();
  }, [view]);
  // a bay picked: the camera flies to it
  useEffect(() => {
    if (zone) stage.current?.fly(zone);
  }, [zone]);
  useEffect(() => {
    firstLabels.current = labels;
    stage.current?.setLabels(labels);
  }, [labels]);
  const today = useRef({ machines, crew, linePaint });
  useEffect(() => {
    today.current = { machines, crew, linePaint };
    stage.current?.setToday(today.current);
  }, [machines, crew, linePaint]);
  const latestPath = useRef(path);
  useEffect(() => {
    latestPath.current = path;
    const s = stage.current;
    if (!s) return;
    s.built.plant.setPath(path);
    s.render();
  }, [path]);
  // the tour: the whole floor, then each bay in turn — not for a device that asks for less motion
  useEffect(() => {
    if (!tour || lessMotionNow()) return;
    const stops: (FloorZone | null)[] = [null, ...FLOOR_ZONES];
    let at = 0;
    // from the whole floor, whatever was in view
    stage.current?.home();
    const id = window.setInterval(() => {
      at = (at + 1) % stops.length;
      const stop = stops[at];
      if (stop) stage.current?.fly(stop); else stage.current?.home();
    }, TOUR_MS);
    return () => {
      window.clearInterval(id);
      // the stage shrinks back into the page: a flight would end where the wall's size had the floor
      stage.current?.settle();
    };
  }, [tour]);
  const firstDoorNote = useRef(doorNote);
  useEffect(() => {
    firstDoorNote.current = doorNote;
    stage.current?.setDoorNote(doorNote);
  }, [doorNote]);

  useEffect(() => {
    const el = host.current;
    if (!el) return;
    let renderer: THREE.WebGLRenderer;
    // no WebGL after all (a blocked GPU, a lost context): the page says so in its place
    const fail = () => picks.current.onFail();
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    } catch {
      fail();
      return;
    }
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    // neutral: the products' colours keep their hue under the light
    renderer.toneMapping = THREE.NeutralToneMapping;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    // the shadows move only when the pieces do (shadowsDue), not with every turn of the camera
    renderer.shadowMap.autoUpdate = false;
    el.appendChild(renderer.domElement);
    Object.assign(renderer.domElement.style, { display: "block", touchAction: "none", width: "100%", height: "100%" });
    renderer.domElement.addEventListener("webglcontextlost", fail);

    const plan = FLOOR_PLAN;
    const built = build(plan);
    place(built, firstPieces.current);
    const span = Math.max(plan.w, plan.d);
    const camera = new THREE.PerspectiveCamera(38, 1, 0.5, span * 8);
    const pmrem = new THREE.PMREMGenerator(renderer);
    const env = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    built.scene.environment = env;
    built.scene.environmentIntensity = 0.45;
    // as a map: a drag slides the floor under the pointer, a right-drag or two fingers turn it, the wheel
    // zooms towards the pointer, the arrow keys slide it (while the stage has the keyboard)
    const controls = new MapControls(camera, renderer.domElement);
    controls.minDistance = 4;
    controls.maxDistance = span * 3;
    controls.maxPolarAngle = Math.PI / 2 - 0.12;
    controls.zoomToCursor = true;
    controls.keyPanSpeed = 14;
    renderer.domElement.tabIndex = 0;
    renderer.domElement.setAttribute("aria-label", "The plant's floor — arrow keys slide it");
    controls.listenToKeyEvents(renderer.domElement);
    // the point looked at stays over the plant and its yard: the floor is never slid out of sight
    const keep = new THREE.Box3(new THREE.Vector3(-plan.w / 2 - 6, 0, -plan.d / 2 - 6), new THREE.Vector3(plan.w / 2 + 12, 0, plan.d / 2 + 6));
    const clamped = new THREE.Vector3();
    const keepIn = () => {
      clamped.copy(controls.target).clamp(keep.min, keep.max);
      if (clamped.equals(controls.target)) return;
      // the camera moves with the point, so the view slides back rather than turning
      camera.position.add(clamped.clone().sub(controls.target));
      controls.target.copy(clamped);
    };
    controls.addEventListener("change", keepIn);

    // each department's name and count, over the far edge of its first bay
    const layer = document.createElement("div");
    layer.className = "model-labels";
    layer.setAttribute("aria-hidden", "true");
    el.appendChild(layer);
    // a name's size is read when its words change, not on every frame
    const tagAt = (where: THREE.Vector3, sign = false) => {
      const tag = document.createElement("span");
      tag.className = sign ? "model-label model-label-sign" : "model-label model-label-bay";
      layer.appendChild(tag);
      return { tag, where, half: 0, tall: 0 };
    };
    const say = (t: { tag: HTMLSpanElement; half: number; tall: number }, text: string) => {
      t.tag.hidden = false;
      t.tag.textContent = text;
      t.half = t.tag.offsetWidth / 2;
      t.tall = t.tag.offsetHeight;
    };
    // one name a department, over the first of its bays, with a dot of its colour
    const padTags = FLOOR_ZONES.map((zone) => {
      const rect = plan.zones[zone].pads[0];
      const t = tagAt(new THREE.Vector3(rect.x, 0, rect.z - rect.d / 2));
      t.tag.style.setProperty("--tone", FLOOR_ZONE_COLOR[zone]);
      return { zone, ...t };
    });
    const signTags = built.plant.signs.map((sign) => {
      const t = tagAt(sign.at, true);
      say(t, sign.label);
      return { ...t, sign };
    });
    // the delivery door's sign says what went out of it today, and a trailer waits at it then
    const setDoorNote = (note: string | null) => {
      for (const t of signTags) if (t.sign.door) say(t, note ? `${t.sign.label} · ${note}` : t.sign.label);
      built.movers.setDelivering(note !== null);
      render();
    };
    const setLabels = (text: Record<FloorZone, string>) => {
      for (const t of padTags) say(t, text[t.zone]);
    };
    setLabels(firstLabels.current);
    const at = new THREE.Vector3();
    const allTags = [...padTags, ...signTags];
    let w = 1, h = 1;
    const placeLabels = () => {
      // a narrow stage has no room for the fixtures' names among the bays'
      for (const { tag } of signTags) tag.hidden = w < 520;
      // each name over its spot; one that would cover another drops under it
      const placed: { x0: number; x1: number; y0: number; y1: number }[] = [];
      for (const { tag, where, half, tall } of w < 520 ? padTags : allTags) {
        at.copy(where).project(camera);
        // behind the camera, or off the stage: not drawn
        tag.hidden = at.z > 1 || Math.abs(at.x) > 1.1 || Math.abs(at.y) > 1.1;
        if (tag.hidden) continue;
        const x = ((at.x + 1) / 2) * w;
        let y = ((1 - at.y) / 2) * h;
        for (let tries = 0; tries < placed.length; tries++) {
          const hit = placed.find((r) => x + half > r.x0 && x - half < r.x1 && y > r.y0 && y - tall < r.y1);
          if (!hit) break;
          y = hit.y1 + tall + 2;
        }
        placed.push({ x0: x - half, x1: x + half, y0: y - tall, y1: y });
        tag.style.transform = `translate(${x}px, ${y}px) translate(-50%, -100%)`;
      }
    };
    /** Draws the scene as it stands — all a frame of the moving floor needs. */
    const draw = () => {
      if (built.shadowsDue) {
        renderer.shadowMap.needsUpdate = true;
        built.shadowsDue = false;
      }
      renderer.render(built.scene, camera);
    };
    // the floor in motion: a frame loop, some thirty frames a second, only
    // while it is asked for and the stage is on screen
    let raf = 0;
    /** Draws it after the camera or the page changed something: the walls and the names follow the camera. */
    const render = () => {
      // an outer wall shows only from inside the plant: none stands between the camera and the floor
      for (const wall of built.plant.walls) wall.group.visible = wall.inside(camera.position);
      // in motion, the next frame draws it
      if (!raf) draw();
      placeLabels();
    };
    controls.addEventListener("change", render);

    // how far the camera stands from the middle of a patch of floor, looking
    // at it from `toward`, for the whole patch (and what stands on it) to be
    // in view with room for its label: the nearest distance that holds its corners
    const FRONT = new THREE.Vector3(0.22, 0.86, 0.95).normalize();
    // a stage about as tall as it is wide (a phone) looks along the floor, so its long side runs up the screen
    const SIDE = new THREE.Vector3(0.95, 1.05, 0.2).normalize();
    // whichever of the two shows the whole floor from nearer, for the stage's shape
    const homeDir = () => (distanceFor(whole, SIDE, WALL_H) < distanceFor(whole, FRONT, WALL_H) ? SIDE : FRONT);
    const probe = camera.clone();
    const corner = new THREE.Vector3();
    const distanceFor = (r: FloorRect, toward: THREE.Vector3, tall = BAY_H) => {
      probe.aspect = camera.aspect;
      probe.updateProjectionMatrix();
      const holds = (distance: number) => {
        probe.position.copy(toward).multiplyScalar(distance).add(corner.set(r.x, 0, r.z));
        probe.lookAt(r.x, 0, r.z);
        probe.updateMatrixWorld();
        for (const sx of [-1, 1]) for (const sz of [-1, 1]) for (const y of [0, tall]) {
          corner.set(r.x + (sx * r.w) / 2, y, r.z + (sz * r.d) / 2).project(probe);
          if (corner.z > 1 || Math.abs(corner.x) > 0.94 || corner.y > 0.8 || corner.y < -0.94) return false;
        }
        return true;
      };
      let near = controls.minDistance, far = controls.maxDistance;
      for (let i = 0; i < 18; i++) {
        const mid = (near + far) / 2;
        if (holds(mid)) far = mid; else near = mid;
      }
      return far;
    };
    const whole = built.whole;
    let flight = 0;
    const from = { at: new THREE.Vector3(), look: new THREE.Vector3() };
    const to = { at: new THREE.Vector3(), look: new THREE.Vector3() };
    const goTo = (look: THREE.Vector3, distance: number, toward: THREE.Vector3) => {
      cancelAnimationFrame(flight);
      to.look.copy(look);
      to.at.copy(toward).multiplyScalar(distance).add(look);
      const land = () => {
        controls.target.copy(to.look);
        camera.position.copy(to.at);
        controls.update();
        render();
      };
      if (lessMotionNow()) return land();
      from.at.copy(camera.position);
      from.look.copy(controls.target);
      const start = performance.now(), ms = 550;
      const step = (now: number) => {
        const k = Math.min(1, (now - start) / ms);
        const ease = k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2;
        controls.target.lerpVectors(from.look, to.look, ease);
        camera.position.lerpVectors(from.at, to.at, ease);
        controls.update();
        render();
        if (k < 1) flight = requestAnimationFrame(step);
      };
      flight = requestAnimationFrame(step);
    };
    const origin = new THREE.Vector3(whole.x, 0, whole.z);
    const home = () => {
      moved = false;
      goTo(origin, distanceFor(whole, homeDir(), WALL_H), homeDir());
    };
    const toward = new THREE.Vector3();
    const fly = (z: FloorZone) => {
      const r = boundsOf(plan.zones[z].pads);
      moved = true;
      // from where the camera stands now, so a turn the person made is kept
      toward.subVectors(camera.position, controls.target).normalize();
      goTo(new THREE.Vector3(r.x, 0, r.z), distanceFor(r, toward), toward);
    };
    let last = 0;
    const frame = (now: number) => {
      raf = requestAnimationFrame(frame);
      if (now - last < 32) return;
      last = now;
      built.movers.tick(now / 1000);
      draw();
    };
    let wanted = false;
    let inView = true;
    const sync = () => {
      const on = wanted && inView;
      if (on && !raf) raf = requestAnimationFrame(frame);
      if (!on && raf) {
        cancelAnimationFrame(raf);
        raf = 0;
        // the last frame of the motion is the still the page keeps
        render();
      }
    };
    const play = (on: boolean) => {
      wanted = on;
      // standing still, a trailer with a reason to be there waits at the door, whatever its round was
      built.movers.play(on);
      sync();
      // out of sight no frame is running to draw that: draw it once
      if (!raf) render();
    };
    // a stage scrolled out of sight (a phone's list under it) draws nothing
    const io = new IntersectionObserver(([entry]) => {
      inView = entry.isIntersecting;
      sync();
    });
    io.observe(el);
    built.movers.setRuns(latestRuns.current);
    let crewShown: Floor3DProps["crew"] | undefined;
    let manned: ReadonlySet<number> = new Set();
    const setToday: Stage["setToday"] = (t) => {
      built.plant.setMachines(t.machines);
      if (t.crew !== crewShown) {
        crewShown = t.crew;
        manned = built.plant.setCrew(t.crew);
        // the people stand elsewhere: their shadows with them
        built.shadowsDue = true;
      }
      built.movers.setWorking(manned, t.machines);
      built.movers.setLinePaint(t.linePaint);
      render();
    };
    // back on the whole floor at once, as the stage's size has it (called once the scene is up: `size` is set below)
    const settle = () => {
      cancelAnimationFrame(flight);
      moved = false;
      size();
    };
    stage.current = { built, render, play, home, fly, setLabels, setDoorNote, setToday, settle };
    setToday(today.current);
    built.plant.setPath(latestPath.current);
    setDoorNote(firstDoorNote.current);

    // until someone moves the camera it holds the whole floor, whatever size the stage takes
    let moved = false;
    const onStart = () => { moved = true; };
    controls.addEventListener("start", onStart);
    const size = () => {
      w = el.clientWidth || 1;
      h = el.clientHeight || 1;
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      if (moved) return render();
      controls.target.copy(origin);
      camera.position.copy(homeDir()).multiplyScalar(distanceFor(whole, homeDir(), WALL_H)).add(origin);
      controls.update();
      render();
    };
    const ro = new ResizeObserver(size);
    ro.observe(el);
    size();

    // a pick is a press and release without a drag: a piece's lot, else the bay under it
    const ray = new THREE.Raycaster();
    const ndc = new THREE.Vector2();
    const padMeshes = built.pads.map((p) => p.mesh);
    // what stands or moves in the plant: a click on it is not a click on the piece behind
    const blockers = [...built.plant.solids, built.movers.group];
    const shown = (o: THREE.Object3D | null): boolean => !o || (o.visible && shown(o.parent));
    const hit = (e: PointerEvent): FloorPick => {
      const r = renderer.domElement.getBoundingClientRect();
      ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
      ray.setFromCamera(ndc, camera);
      // a piece is picked only where no machine stands before it — asked of the machines only once a piece is under the pointer
      const piece = ray.intersectObjects(built.meshes, false)[0];
      if (piece && piece.instanceId !== undefined) {
        // … that is drawn: a forklift's forks hold a piece of each lane it serves, all but the one it carries hidden
        const before = ray.intersectObjects(blockers, true).find((x) => shown(x.object));
        if (!before || before.distance > piece.distance) return { lot: (piece.object.userData.lots as number[])[piece.instanceId] };
      }
      const pad = ray.intersectObjects(padMeshes, false)[0];
      return pad ? { zone: pad.object.userData.zone as FloorZone } : null;
    };
    let down: { x: number; y: number } | null = null;
    let hovered: number | null = null;
    const onDown = (e: PointerEvent) => { down = { x: e.clientX, y: e.clientY }; };
    const onUp = (e: PointerEvent) => {
      if (down && Math.hypot(e.clientX - down.x, e.clientY - down.y) < 6) picks.current.onPick(hit(e));
      down = null;
    };
    const onMove = (e: PointerEvent) => {
      if (e.buttons) return;
      const h = hit(e);
      const lot = h && "lot" in h ? h.lot : null;
      renderer.domElement.style.cursor = h ? "pointer" : "grab";
      if (lot !== hovered) {
        hovered = lot;
        picks.current.onHover(lot);
      }
    };
    const onLeave = () => {
      if (hovered !== null) { hovered = null; picks.current.onHover(null); }
    };
    renderer.domElement.addEventListener("pointerdown", onDown);
    renderer.domElement.addEventListener("pointerup", onUp);
    renderer.domElement.addEventListener("pointermove", onMove);
    renderer.domElement.addEventListener("pointerleave", onLeave);

    // the theme switch repaints the scene in the other theme's tokens
    const unwatch = watchTheme(() => paint(built, props.current, render));
    paint(built, props.current, render);

    return () => {
      unwatch();
      ro.disconnect();
      cancelAnimationFrame(flight);
      renderer.domElement.removeEventListener("pointerdown", onDown);
      renderer.domElement.removeEventListener("pointerup", onUp);
      renderer.domElement.removeEventListener("pointermove", onMove);
      renderer.domElement.removeEventListener("pointerleave", onLeave);
      renderer.domElement.removeEventListener("webglcontextlost", fail);
      layer.remove();
      controls.removeEventListener("start", onStart);
      controls.removeEventListener("change", keepIn);
      controls.stopListenToKeyEvents();
      controls.dispose();
      env.dispose();
      pmrem.dispose();
      for (const m of built.meshes) m.dispose();
      for (const g of built.geos.values()) g.dispose();
      for (const m of [...Object.values(built.finishes), built.pallet]) m.dispose();
      io.disconnect();
      cancelAnimationFrame(raf);
      built.movers.dispose();
      built.plant.dispose();
      for (const pad of built.pads) {
        pad.fill.dispose();
        pad.line.dispose();
      }
      // the pads and the lines painted round them
      built.scene.traverse((o) => {
        if (o instanceof THREE.Mesh && !(o instanceof THREE.InstancedMesh)) o.geometry.dispose();
      });
      renderer.dispose();
      // free the context now: browsers cap how many a page may hold
      renderer.forceContextLoss();
      renderer.domElement.remove();
      stage.current = null;
    };
  }, []);

  // the pieces moved (a refresh, a filter): laid again, then coloured
  useEffect(() => {
    const s = stage.current;
    if (!s) return;
    if (pieces !== firstPieces.current) {
      firstPieces.current = pieces;
      place(s.built, pieces);
    }
    // other lanes have something to carry: the forklifts share those
    if (runs !== latestRuns.current) {
      latestRuns.current = runs;
      s.built.movers.setRuns(runs);
    }
    props.current = { colors, lit, hot, zone };
    paint(s.built, props.current, s.render);
  }, [pieces, runs, colors, lit, hot, zone]);

  // after the scene is built: the floor moves, or stands still
  useEffect(() => {
    stage.current?.play(animate);
  }, [animate]);

  return <div ref={host} className="model-canvas" role="img" aria-label={label} />;
}
