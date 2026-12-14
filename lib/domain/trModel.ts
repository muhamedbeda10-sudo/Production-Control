import { shapeBounds, type BoxModel, type BoxPart, type BoxShape, type ModelGroup } from "./boxModel";
import type { DrawnPlate, ShapeFrame } from "./drawnShape";

// A transformer drawn in 3D from its own BoM (#742, Beda's cards 14-12): no drawing of each model is kept; the tank,
// top cover, cable box, mono box and core frame are sized from the Planning library's cut parts the BoM's parts map
// lines link to, and every line is put where it sits by one placement table keyed by the TR map's standard line names
// (the parts map seed's). The layout is the plant's USS / pad tank as its general arrangement drawing lays it (1000 kVA
// USS, SAS141203L00X00): corrugated fins on the back long side and the fin-pocket short side, the cable box on the HV
// short side, the LV mono box on the front long side, base channels under the ends, the core frame inside. Shapes are
// plates and blocks (bends, corrugation, holes left out); a line the table does not know is still drawn, small, on its
// component, and marked approximate. Data only: the states are the BoM map's (lib/tracking/box3d.ts joins them).
//
// Axes in mm: x along the tank's length (fin-pocket side -> HV side), y floor -> up, z back (fins) -> front (LV).

/** A library cut part as a map line links it (the parts the size is read from). */
export interface TrCut {
  name: string; size: string; thk: number | null; qty: number; l?: number | null; w?: number | null;
  /** Its key in the library and its pieces as its drawing draws them (the Planning library's 3D shapes, #758; its group's
   *  reference BoM's, `from`, #763): drawn as they are. */
  id?: string; drawn?: readonly DrawnPlate[];
}
/** A line of the BoM's parts map (or a part its figures name) with its cut parts. */
export interface TrLine { id: string; no: number | null; name: string; perUnit: number; cut: readonly TrCut[] }
export interface TrComponent { component: string; lines: readonly TrLine[] }
/** A drawn library part no line of the map takes, under its assembly's component (#763). */
export interface TrOffMap { component: string; cut: TrCut }

type V3 = readonly [number, number, number];
const block = (at: V3, size: V3): BoxShape => ({ kind: "block", at, size: [Math.max(size[0], 1), Math.max(size[1], 1), Math.max(size[2], 1)] });
const cyl = (at: V3, r: number, h: number, axis: "x" | "y" | "z"): BoxShape => ({ kind: "cylinder", at, r, h, axis });
const clamp = (v: number, lo: number, hi: number) => Math.min(Math.max(v, lo), hi);
const near = (a: number, b: number, tol: number) => Math.abs(a - b) <= b * tol;

/** A line's name as the table keys it: lower case, "(temporary)" and spaces dropped. */
export const trLineKey = (name: string) => name.toLowerCase().replace(/\(temporary\)/g, "").replace(/\s+/g, " ").trim();
const compKey = (c: string) => c.toLowerCase().replace(/[^a-z]/g, "");

/** A cut part's flat size: its L and W, else the two largest numbers its size text writes after the thickness. */
export function cutDims(c: TrCut): [number, number] | null {
  if (c.l && c.w) return [Math.max(c.l, c.w), Math.min(c.l, c.w)];
  const nums = [...c.size.replace(/\d+\s*th/i, "").matchAll(/\d+(?:\.\d+)?/g)].map((m) => Number(m[0])).filter((n) => n >= 10);
  if (nums.length < 2) return null;
  const [a, b] = nums.sort((x, y) => y - x);
  return [a, b];
}
/** The largest flat size among a line's cut parts (by area). */
function biggest(cut: readonly TrCut[]): [number, number] | null {
  let best: [number, number] | null = null;
  for (const c of cut) {
    const d = cutDims(c);
    if (d && (!best || d[0] * d[1] > best[0] * best[1])) best = d;
  }
  return best;
}
const thkOf = (cut: readonly TrCut[], fallback: number) => Math.max(...cut.map((c) => c.thk ?? 0), 0) || fallback;

/** The transformer's sizes, read off its cut parts (the tank base, the walls, the top plate, the cable box's and the
 *  mono box's covers, the pressing beams); a size no cut part gives is a ratio of the tank's. */
export interface TrSize {
  L: number; W: number; H: number; base: number; wall: number; fin: number; top: number;
  cb: { w: number; h: number; d: number } | null; mb: { w: number; h: number; d: number } | null;
  core: { l: number; beam: number; h: number };
  /** Where the tank's drawing frame (its plan centre at the floor's top face) sits: the middle of the tank, or where the
   *  drawn tank's walls put it (#763). */
  at: V3;
  /** The tank's walls are drawn (#763): the fins go where its drawing has them, not on the front. */
  drawnWalls?: boolean;
  /** The tank's length and width came from no cut part. */
  guessed: boolean;
}

/** A line of a component by its table key. */
const lineIn = (comps: readonly TrComponent[], comp: string, ...keys: string[]) => {
  const c = comps.find((x) => compKey(x.component) === compKey(comp));
  return c?.lines.find((l) => keys.includes(trLineKey(l.name))) ?? null;
};
const hasComp = (comps: readonly TrComponent[], comp: string) => comps.some((x) => compKey(x.component) === compKey(comp));

export function trSizeOf(comps: readonly TrComponent[]): TrSize {
  const baseLine = lineIn(comps, "Tank", "tank base / base plate");
  const baseCut = baseLine?.cut.find((c) => /tank base|base plate/i.test(c.name) && !/side/i.test(c.name)) ?? null;
  const topLine = lineIn(comps, "Top Cover", "top plate");
  let dims = baseCut ? cutDims(baseCut) : baseLine ? biggest(baseLine.cut) : null;
  let guessed = false;
  if (!dims || dims[0] < 300) {
    const t = topLine ? biggest(topLine.cut) : null;
    dims = t && t[0] > 400 ? [t[0] - 80, t[1] - 80] : null;
  }
  if (!dims) { dims = [1300, 700]; guessed = true; }
  const [L, W] = dims;

  // the height: a wall's other side, where one of its sides is the tank's width (a short wall, its bends with it) or its length
  const walls = [lineIn(comps, "Tank", "tank walls (hv / lv / front / back)"), lineIn(comps, "Tank", "short side walls (fin pocket)")]
    .flatMap((l) => l?.cut ?? []).filter((c) => /wall/i.test(c.name) && !/bottom|base|drain|pocket side/i.test(c.name));
  let H = 0;
  for (const c of walls) {
    const d = cutDims(c);
    if (!d) continue;
    const [a, b] = d;
    const h = near(b, W, 0.25) ? a : near(a, W, 0.25) ? b : near(a, L, 0.1) ? b : near(b, L, 0.1) ? a : 0;
    if (h > H) H = h;
  }
  H = H ? clamp(H, 0.5 * L, 2.5 * L) : Math.round(1.1 * L);

  const wall = clamp(thkOf(walls, 5), 3, 12);
  const base = clamp(Math.round(0.08 * H), 80, 160);
  const fin = clamp(Math.round(0.3 * W), 120, 300);
  const topCut = topLine?.cut ?? [];
  const top = clamp(thkOf(topCut.filter((c) => (cutDims(c)?.[0] ?? 0) > 0.6 * L), 6), 3, 16);

  const cbCover = lineIn(comps, "Cable Box", "front cover");
  const cbDims = cbCover ? biggest(cbCover.cut) : null;
  const cbBody = lineIn(comps, "Cable Box", "main body / main sheet");
  const cbDepth = cbBody ? biggest(cbBody.cut)?.[1] ?? 0 : 0;
  const cb = hasComp(comps, "Cable Box") ? {
    w: clamp(cbDims?.[1] ?? 0.85 * W, 0.4 * W, W + 120),
    h: clamp(cbDims?.[0] ?? 0.6 * H, 0.3 * H, 0.85 * H),
    d: cbDepth >= 200 && cbDepth <= 600 ? cbDepth : clamp(Math.round(0.45 * W), 250, 450),
  } : null;

  const mbCover = lineIn(comps, "Mono Box", "cover plate / top & front");
  const mbSide = lineIn(comps, "Mono Box", "side plates / walls");
  const mbDims = mbCover ? biggest(mbCover.cut) : null;
  const mbDepth = mbSide ? biggest(mbSide.cut)?.[1] ?? 0 : 0;
  const mb = hasComp(comps, "Mono Box") ? {
    w: clamp(mbDims?.[0] ?? 0.7 * L, 0.3 * L, 0.9 * L),
    h: clamp(mbDims?.[1] ?? 0.3 * H, 0.15 * H, 0.45 * H),
    d: mbDepth >= 120 && mbDepth <= 450 ? mbDepth : 260,
  } : null;

  const beamLine = lineIn(comps, "Core", "pressing beam upper (hv / lv)");
  const beam = beamLine ? biggest(beamLine.cut) : null;
  const core = { l: clamp(beam?.[0] ?? 0.85 * L, 0.5 * L, L - 60), beam: clamp(Math.round((beam?.[1] ?? 300) * 0.5), 70, 220), h: Math.round(0.78 * H) };
  return drawnTank(comps, { L, W, H, base, wall, fin, top, cb, mb, core, at: [L / 2, base, W / 2], guessed });
}

/** The sizes a drawn tank gives (#763): its shell's plates (walls, base) its length, width and, with its walls, its
 *  height over the floor; its lowest plate (the base channels) the floor's height; the frame's place from them. */
function drawnTank(comps: readonly TrComponent[], s: TrSize): TrSize {
  const tank = comps.filter((c) => compKey(c.component) === "tank").flatMap((c) => c.lines);
  const boxOf = (ls: readonly TrLine[]) => bounds([{ shapes: ls.flatMap((l) => l.cut.flatMap((c) => c.drawn ?? [])).filter((p) => p.frame === "tank").map((p) => plateAt(p, [0, 0, 0])) }]);
  const shell = tank.filter((l) => SHELL.has(trLineKey(l.name)));
  const box = boxOf(shell);
  if (!(box.max[0] > box.min[0])) return s;
  const walls = shell.filter((l) => trLineKey(l.name) !== "tank base / base plate");
  const drawnWalls = boxOf(walls).max[1] > 0, H = drawnWalls ? box.max[1] : s.H;
  const low = boxOf(tank).min[1];
  const base = low < -20 ? -low : s.base;
  return { ...s, L: box.max[0] - box.min[0], W: box.max[2] - box.min[2], H, base, guessed: false, drawnWalls, at: [-box.min[0], base, -box.min[2]] };
}

/** A drawn plate as a shape, its frame's origin at `o`. */
const plateAt = (p: DrawnPlate, o: V3): BoxShape => ({ kind: "plate", at: [o[0] + p.at[0], o[1] + p.at[1], o[2] + p.at[2]], plane: p.plane, outline: p.outline, holes: p.holes, thk: p.thk });

/** How far the core frame and the cover lift when it opens: the core clear of the tank, the cover clear of the core. */
const coreLift = (s: TrSize) => Math.round(0.9 * s.H);
const coverLift = (s: TrSize) => Math.round(coreLift(s) - 0.22 * s.H + 200);

/** Where a line sits and how it moves when the transformer opens: its shapes in the tank's frame (a template: the
 *  pieces are brought to the line's count by `drawnOf`), `per` shapes to a piece (an angle's two legs; 1 left out). */
interface Placed { shapes: BoxShape[]; explode: V3; per?: number }
type Rule = (s: TrSize, line: TrLine) => Placed;

/** The groups: the map's components, in the order the transformer is built. */
const GROUPS: readonly ModelGroup[] = [
  { key: "tank", label: "Tank" }, { key: "fins", label: "Fins" }, { key: "top", label: "Top Cover" }, { key: "core", label: "Core frame" },
  { key: "cb", label: "Cable Box" }, { key: "mb", label: "Mono Box" }, { key: "arrester", label: "Arrester Bracket" }, { key: "other", label: "Other components" },
  { key: "context", label: "Not on the papers" },
];
const GROUP_OF: Record<string, string> = { tank: "tank", fins: "fins", topcover: "top", core: "core", cablebox: "cb", monobox: "mb", arresterbracket: "arrester" };

/** The places of the tank's own parts: walls, base, channels, frame, lugs and the plates on its walls. */
function tankRules(s: TrSize, hasShort: boolean): Record<string, Rule> {
  const { L, W, H, base: y0, wall: t } = s;
  const top = y0 + H;
  const out: V3 = [0, 0, 0];
  const front = (x: number, y: number, w: number, h: number, ex = 120): Placed => ({ shapes: [block([x, y, W], [w, h, 3])], explode: [0, 0, ex] });
  const longWalls = (): BoxShape[] => [block([0, y0, 0], [L, H, t]), block([0, y0, W - t], [L, H, t])];
  const shortWalls = (): BoxShape[] => [block([0, y0, t], [t, H, W - 2 * t]), block([L - t, y0, t], [t, H, W - 2 * t])];
  return {
    // the long walls alone when the short ones are a line of their own
    "tank walls (hv / lv / front / back)": () => ({ shapes: hasShort ? longWalls() : [...longWalls(), ...shortWalls()], explode: out }),
    "short side walls (fin pocket)": () => ({ shapes: shortWalls(), explode: out }),
    "tank base / base plate": () => ({ shapes: [block([0, y0 - 8, 0], [L, 8, W])], explode: [0, -160, 0] }),
    "base channels (+ support)": () => ({ shapes: [0.1, 0.9].map((f) => block([f * L - 40, 0, -30], [80, y0 - 8, W + 60])), explode: [0, -320, 0] }),
    "skid c-type base + stiffener": () => ({ shapes: [0.15, 0.85].map((f) => block([-40, 0, f * W - 40], [L + 80, y0 - 8, 80])), explode: [0, -320, 0] }),
    "curbs (long / short)": () => ({ shapes: [block([-20, top - 40, -20], [L + 40, 40, 20]), block([-20, top - 40, W], [L + 40, 40, 20]), block([-20, top - 40, 0], [20, 40, W]), block([L, top - 40, 0], [20, 40, W])], explode: [0, 60, 0] }),
    "frame angles long side": () => ({ shapes: [block([-50, top - 8, -50], [L + 100, 8, 50]), block([-50, top - 75, -8], [L + 100, 75, 8]), block([-50, top - 8, W], [L + 100, 8, 50]), block([-50, top - 75, W], [L + 100, 75, 8])], explode: [0, 90, 0], per: 2 }),
    "frame angles short side": () => ({ shapes: [block([-50, top - 8, 0], [50, 8, W]), block([-8, top - 75, 0], [8, 75, W]), block([L, top - 8, 0], [50, 8, W]), block([L, top - 75, 0], [8, 75, W])], explode: [0, 90, 0], per: 2 }),
    "tank corner angle": () => ({ shapes: [[0, 0], [L - 50, 0], [0, W - 50], [L - 50, W - 50]].map(([x, z]) => block([x, y0, z], [50, H - 80, 50])), explode: out }),
    "clamping angles / hv angle": () => ({ shapes: [[t, t], [L - t - 65, t], [t, W - t - 65], [L - t - 65, W - t - 65]].map(([x, z]) => block([x, top - 140, z], [65, 60, 65])), explode: [0, 220, 0] }),
    "lifting lugs (+ stiffener)": () => ({ shapes: [[40, -66], [L - 190, -66], [40, W + 50], [L - 190, W + 50]].map(([x, z]) => block([x, top - 150, z], [150, 210, 16])), explode: [0, 140, 0] }),
    "fin pocket covers": () => ({ shapes: [block([-s.fin, top - 90, 0], [s.fin, 8, W]), block([-s.fin, y0 + 30, 0], [s.fin, 8, W])], explode: [-200, 0, 0] }),
    "fin pocket side walls": () => ({ shapes: [block([-s.fin, y0 + 30, -5], [s.fin, H - 120, 5]), block([-s.fin, y0 + 30, W], [s.fin, H - 120, 5])], explode: [-200, 0, 0] }),
    "rating plate support": () => front(0.68 * L, y0 + 0.3 * H, 265, 120),
    "logo plate support": () => front(0.12 * L, y0 + 0.3 * H, 200, 125),
    "caution / marking support": () => front(0.42 * L, y0 + 0.22 * H, 102, 50),
    "earthing lug strip": () => ({ shapes: [block([20, y0 + 40, W], [60, 30, 40]), block([L - 80, y0 + 40, W], [60, 30, 40])], explode: [0, 0, 160] }),
    "panel support flat": () => ({ shapes: [0.3, 0.7].map((f) => block([f * L - 25, y0 + 0.1 * H, W], [50, 0.5 * H, 10])), explode: [0, 0, 140] }),
    "pipe connection cover / pipe": () => ({ shapes: [cyl([-120, top - 220, 0.5 * W], 22, 120, "x"), block([-130, top - 245, 0.5 * W - 40], [4, 50, 80])], explode: [-240, 0, 0] }),
    "bushing / non-mag / ss plate": () => ({ shapes: [block([L, top - 0.35 * H, 0.5 * W - 0.3 * W], [5, 0.22 * H, 0.6 * W])], explode: [120, 0, 0] }),
    "drain valve cover + wall": () => ({ shapes: [block([0.82 * L, y0 + 20, W], [130, 170, 120])], explode: [0, 0, 220] }),
  };
}

/** The places of the parts on the cover. */
function topRules(s: TrSize): Record<string, Rule> {
  const { L, W, H, base: y0, top: tc } = s;
  const y = y0 + H;
  const up: V3 = [0, coverLift(s), 0];
  const on = (shapes: BoxShape[]): Placed => ({ shapes, explode: up });
  return {
    "top plate": () => on([block([-50, y, -50], [L + 100, tc, W + 100])]),
    "stiffeners": () => on([0.33, 0.66].map((f) => block([f * L - 4, y + tc, 0], [8, 50, W]))),
    "lifting lug": () => on([0.25, 0.75].map((f) => block([f * L - 50, y + tc, 0.5 * W - 5], [100, 100, 10]))),
    "lifting lug internal / core lifting": () => on([0.3, 0.7].map((f) => block([f * L - 40, y - 100, 0.5 * W - 5], [80, 100, 10]))),
    "marking / caution supports": () => on([block([0.45 * L, y + tc, W + 10], [92, 20, 2]), block([0.6 * L, y + tc, W + 10], [92, 20, 2])]),
    "upper supporting plate / angle": () => on([0.15, 0.85].map((f) => block([f * L - 30, y - 65, 0.15 * W], [60, 65, 40]))),
    "non-magnetic plate": () => on([block([0.62 * L, y + tc, 0.3 * W], [200, 4, 0.4 * W])]),
    "pipes & monoblock frame": () => on([block([0.1 * L, y + tc, 0.78 * W], [0.8 * L, 30, 12]), cyl([0.12 * L, y + tc, 0.85 * W], 20, 140, "y")]),
    "tapchanger supports": () => on([block([0.12 * L, y + tc, 0.4 * W], [120, 30, 120]), cyl([0.12 * L + 60, y + tc + 30, 0.4 * W + 60], 30, 90, "y")]),
    "turret plate": () => on([block([0.72 * L, y + tc, 0.25 * W], [Math.min(285, 0.2 * L), 10, 0.5 * W])]),
    "inspection cover / window": () => on([block([0.42 * L, y + tc, 0.35 * W], [0.16 * L, 5, 0.3 * W])]),
    "bushing plate": () => on([block([0.82 * L, y + tc, 0.2 * W], [0.12 * L, 8, 0.6 * W])]),
  };
}

/** The core frame inside the tank, lifted out when it opens. */
function coreRules(s: TrSize): Record<string, Rule> {
  const { L, W, base: y0 } = s;
  const { l, beam: bh, h } = s.core;
  const x0 = (L - l) / 2, yb = y0 + 60, yt = yb + h;
  const zs = [0.5 * W - 0.32 * W, 0.5 * W + 0.32 * W - 10];
  const out: V3 = [0, coreLift(s), 0];
  const at = (shapes: BoxShape[]): Placed => ({ shapes, explode: out });
  return {
    "pressing beam upper (hv / lv)": () => at(zs.map((z) => block([x0, yt - bh, z], [l, bh, 10]))),
    "pressing beam lower (hv / lv)": () => at(zs.map((z) => block([x0, yb, z], [l, bh, 10]))),
    // on the beams their cut part names (an "upper" stiffener on the two upper beams, a "lower" one on the lower), the
    // rest on all four; each beam's stiffeners spread evenly along it, in the order of the line's cut parts
    "pressing beam stiffeners": (_, line) => {
      const beams = zs.flatMap((z) => [yt - bh, yb].map((y) => ({ y, z: z < W / 2 ? z - 40 : z + 10, upper: y > yb })));
      const cuts = line.cut.flatMap((c) => Array.from({ length: Math.max(1, Math.round(c.qty)) }, () => c));
      const n = Math.max(1, Math.round(line.perUnit));
      const on = beams.map(() => [] as number[]);
      for (let i = 0; i < n; i++) {
        const name = cuts[i]?.name ?? "";
        const fit = beams.map((b, k) => k).filter((k) => (/upper/i.test(name) ? beams[k].upper : /lower/i.test(name) ? !beams[k].upper : true));
        on[fit.reduce((a, k) => (on[k].length < on[a].length ? k : a), fit[0])].push(i);
      }
      const shapes: BoxShape[] = Array.from({ length: n });
      on.forEach((idx, k) => idx.forEach((i, j) => { shapes[i] = block([x0 + ((j + 1) / (idx.length + 1)) * l, beams[k].y, beams[k].z], [5, bh, 40]); }));
      return at(shapes);
    },
    "core clamp bridge": () => at([0.08, 0.92].map((f) => block([x0 + f * l - 40, yt, zs[0]], [80, 12, zs[1] - zs[0] + 10]))),
    "base foot": () => at([0.06, 0.94].map((f) => block([x0 + f * l - 50, y0, zs[0] - 30], [100, 60, zs[1] - zs[0] + 70]))),
    "supporting rod angles": () => at(zs.flatMap((z) => [x0 + 10, x0 + l - 60].map((x) => block([x, yb + bh, z < W / 2 ? z - 50 : z + 10], [50, h - 2 * bh, 50])))),
    "supporting rod angle ribs": () => at(zs.flatMap((z) => [x0 + 10, x0 + l - 60].flatMap((x) => [0.35, 0.65].map((f) => block([x, yb + f * h, z < W / 2 ? z - 50 : z + 10], [50, 5, 50]))))),
    "tapchanger / lead support": () => at([block([x0 + 0.1 * l, yt, zs[1] + 10], [40, 120, 5]), block([x0 + 0.2 * l, yt, zs[1] + 10], [40, 120, 5])]),
    "connection bridge support": () => at([block([x0 + 0.45 * l, yt, zs[0]], [0.1 * l, 8, zs[1] - zs[0] + 10])]),
    "busbar clamping piece": () => at([block([x0 + 0.7 * l, yt - 40, zs[1] + 10], [80, 40, 30])]),
  };
}

/** The cable box on the HV short side (x = L), opened outwards. */
function cbRules(s: TrSize, hasRoof: boolean): Record<string, Rule> {
  const { L, W, H, base: y0 } = s;
  const cb = s.cb!;
  const x = L + 60, yTop = y0 + H - 60, yBot = Math.max(yTop - cb.h, y0 + 40), z0 = (W - cb.w) / 2;
  const out: V3 = [Math.max(500, 1.5 * cb.d), 0, 0];
  const at = (shapes: BoxShape[], extra: V3 = [0, 0, 0]): Placed => ({ shapes, explode: [out[0] + extra[0], extra[1], extra[2]] });
  return {
    // the body's two sides and, unless the roof is a line of its own, its roof
    "main body / main sheet": () => at([block([x, yBot, z0], [cb.d, yTop - yBot, 3]), block([x, yBot, z0 + cb.w - 3], [cb.d, yTop - yBot, 3]), ...(hasRoof ? [] : [block([x, yTop - 3, z0], [cb.d, 3, cb.w])])]),
    "side plates / walls": () => at([block([x, yBot, z0], [cb.d, yTop - yBot, 3]), block([x, yBot, z0 + cb.w - 3], [cb.d, yTop - yBot, 3])]),
    "front cover": () => at([block([x + cb.d, yBot, z0], [3, yTop - yBot, cb.w])], [220, 0, 0]),
    "back cover / back plate": () => at([block([x, yBot, z0 + 3], [3, 0.35 * (yTop - yBot), cb.w - 6])], [-80, 0, 0]),
    "bottom back / bottom plate": () => at([block([x, yBot, z0 + 3], [0.3 * cb.d, 3, cb.w - 6])], [0, -120, 0]),
    "top plate / top cover": () => at([block([x - 10, yTop, z0 - 10], [cb.d + 20, 3, cb.w + 20])], [0, 140, 0]),
    "gland plates": () => at([block([x + 0.3 * cb.d, yBot, z0 + 3], [0.7 * cb.d, 3, cb.w - 6])], [0, -200, 0]),
    "gland plate support": () => at([block([x + 0.3 * cb.d, yBot - 47, z0 + 3], [0.7 * cb.d, 47, 3]), block([x + 0.3 * cb.d, yBot - 47, z0 + cb.w - 6], [0.7 * cb.d, 47, 3])], [0, -260, 0]),
    "lifting hook / lug": () => at([block([x + 0.5 * cb.d - 25, yTop + 3, 0.5 * W - 3], [50, 40, 5])], [0, 180, 0]),
    "welding part (bracket)": () => at([yBot + 40, yTop - 90].flatMap((y) => [z0 + 20, z0 + cb.w - 70].map((z) => block([L, y, z], [60, 50, 50]))), [-200, 0, 0]),
    "wooden support / iron sheet": () => at([block([x + 0.2 * cb.d, yBot + 0.35 * (yTop - yBot), z0 + 3], [0.6 * cb.d, 50, cb.w - 6])]),
  };
}

/** The LV mono box on the front long side (z = W), opened forwards. */
function mbRules(s: TrSize): Record<string, Rule> {
  const { L, W, H, base: y0 } = s;
  const mb = s.mb!;
  const x0 = (L - mb.w) / 2, yTop = y0 + H - 60, yBot = yTop - mb.h, z = W;
  const at = (shapes: BoxShape[], extra = 0): Placed => ({ shapes, explode: [0, 0, Math.max(450, 1.6 * mb.d) + extra] });
  return {
    "cover plate / top & front": () => at([block([x0, yBot, z + mb.d], [mb.w, mb.h, 3]), block([x0, yTop - 3, z], [mb.w, 3, mb.d])], 200),
    "side plates / walls": () => at([block([x0, yBot, z], [3, mb.h, mb.d]), block([x0 + mb.w - 3, yBot, z], [3, mb.h, mb.d])]),
    "bottom plate / support": () => at([block([x0, yBot, z], [mb.w, 3, mb.d])], -40),
    "gland plate / insp. cover": () => at([block([x0 + 0.3 * mb.w, yBot - 3, z + 0.2 * mb.d], [0.4 * mb.w, 3, 0.6 * mb.d])], -60),
    "inner angle support": () => at([block([x0 + 3, yTop - 30, z], [mb.w - 6, 26, 26])], -120),
    "cover fixing support": () => at([block([x0 + 0.1 * mb.w, yTop - 60, z + mb.d - 8], [0.35 * mb.w, 55, 5]), block([x0 + 0.55 * mb.w, yTop - 60, z + mb.d - 8], [0.35 * mb.w, 55, 5])], 100),
    "caution plate support": () => at([block([x0 + 0.42 * mb.w, yBot + 0.35 * mb.h, z + mb.d + 3], [102, 50, 2])], 240),
  };
}

/** The arrester bracket on the cover's HV edge. */
function arresterRules(s: TrSize): Record<string, Rule> {
  const { L, W, H, base: y0 } = s;
  const y = y0 + H + s.top;
  const out: V3 = [0, coverLift(s), 0];
  return {
    "bracket angle": () => ({ shapes: [block([L + 20, y + 120, 0.1 * W], [60, 6, 0.8 * W]), block([L + 20, y + 60, 0.1 * W], [6, 66, 0.8 * W])], explode: out, per: 2 }),
    "bracket-2": () => ({ shapes: [0.15, 0.85].map((f) => block([L - 40, y, f * W - 3], [120, 126, 6])), explode: out }),
    "stiffener": () => ({ shapes: [0.5].map((f) => block([L - 20, y, f * W - 3], [80, 100, 6])), explode: out }),
  };
}

/** Lines drawn as the tank's, the cable box's and the mono box's shell, sized by `trSizeOf`: they are the outline the
 *  rest sits on (four walls stay four walls when the map counts one bent sheet), so neither their count nor their cut
 *  part's size changes them. */
const SHELL = new Set(["tank walls (hv / lv / front / back)", "short side walls (fin pocket)", "tank base / base plate", "top plate", "main body / main sheet", "side plates / walls", "front cover", "cover plate / top & front"]);
/** Lines whose cut part sizes the core frame already (`trSizeOf`): counted, not resized. */
const FRAME = new Set(["pressing beam upper (hv / lv)", "pressing beam lower (hv / lv)"]);
/** A cut part whose size text is not its flat plate (bent, developed, a profile): its piece keeps the template's size. */
const NOT_FLAT = /bent|developed|angle|section|xL=|^\s*L\s*\d/i;

type Piece = BoxShape[];
const shifted = (p: Piece, axis: number, by: number): Piece => p.map((sh) => ({ ...sh, at: sh.at.map((v, a) => (a === axis ? v + by : v)) as unknown as V3 }));

/** A template's pieces in rows: pieces of one size on one line along an axis (the stiffeners of one beam, the lugs of
 *  one wall), the axis the fewest rows take, x first. */
function rowsOf(pieces: readonly Piece[]): { axis: number; rows: number[][]; box: ReturnType<typeof bounds>[] } {
  const box = pieces.map((p) => bounds([{ shapes: p }]));
  let best: { axis: number; rows: number[][] } | null = null;
  for (const axis of [0, 2, 1]) {
    const keyOf = (i: number) => [0, 1, 2].map((a) => (a === axis ? "" : Math.round(box[i].min[a]))).concat([0, 1, 2].map((a) => Math.round(box[i].max[a] - box[i].min[a]))).join(",");
    const groups = new Map<string, number[]>();
    pieces.forEach((_, i) => groups.set(keyOf(i), [...(groups.get(keyOf(i)) ?? []), i]));
    const rows = [...groups.values()].map((g) => g.sort((a, b) => box[a].min[axis] - box[b].min[axis]));
    if (!best || rows.length < best.rows.length) best = { axis, rows };
  }
  return { ...best!, box };
}

/** n pieces shared over rows as their sizes are (largest remainder); fewer pieces than rows go to rows spread evenly. */
function shareOf(n: number, sizes: readonly number[]): number[] {
  const R = sizes.length;
  if (n < R) { const out = sizes.map(() => 0); for (let i = 0; i < n; i++) out[Math.floor(((i + 0.5) * R) / n)] = 1; return out; }
  const all = sizes.reduce((a, b) => a + b, 0);
  const raw = sizes.map((k) => (n * k) / all), out = raw.map(Math.floor);
  const order = raw.map((v, i) => [v - Math.floor(v), i] as const).sort((a, b) => b[0] - a[0]);
  for (let left = n - out.reduce((a, b) => a + b, 0), j = 0; left > 0; left--, j++) out[order[j % R][1]]++;
  return out;
}

/** A template brought to n pieces: each row's share spread evenly from its first piece to its last; a row of one piece
 *  takes its others beside it along the row's axis. */
export function fitCount(pieces: readonly Piece[], n: number): Piece[] {
  if (!pieces.length || n === pieces.length) return [...pieces];
  const { axis, rows, box } = rowsOf(pieces);
  const share = shareOf(n, rows.map((r) => r.length));
  return rows.flatMap((row, ri) => {
    const m = share[ri], first = row[0], from = box[first].min[axis], to = box[row[row.length - 1]].min[axis];
    const step = row.length > 1 ? (m > 1 ? (to - from) / (m - 1) : 0) : box[first].max[axis] - from + 40;
    const start = row.length > 1 ? (m > 1 ? from : (from + to) / 2) : from - ((m - 1) * step) / 2;
    return Array.from({ length: m }, (_, j) => shifted(pieces[first], axis, start + j * step - from));
  });
}

/** A one-block piece at its cut part's flat size and thickness, on the template's own axes (largest to largest), kept on
 *  the template's centre; any other piece, or a cut part with no flat size, as the template draws it. */
export function sizedTo(piece: Piece, cut: TrCut | undefined, most: number): Piece {
  const sh = piece[0];
  if (!cut || piece.length !== 1 || sh.kind !== "block" || !cut.thk || NOT_FLAT.test(cut.size)) return piece;
  const d = cutDims(cut);
  if (!d) return piece;
  const want = [d[0], d[1], cut.thk].map((v) => Math.min(v, most));
  const size = [...sh.size] as [number, number, number];
  [0, 1, 2].sort((a, b) => sh.size[b] - sh.size[a]).forEach((a, i) => { size[a] = want[i]; });
  return [block(sh.at.map((v, a) => v + (sh.size[a] - size[a]) / 2) as unknown as V3, size)];
}

/** A line's shapes as the map counts it (Beda 14-12: "the counts all the same", #756): the template's pieces brought to
 *  the line's pieces a unit, each at the size of the library cut part it is (its cut parts by their quantities, in
 *  turn); the shell as `trSizeOf` draws it. */
function drawnOf(s: TrSize, line: TrLine, placed: Placed, key: string, sizeIt: boolean): BoxShape[] {
  if (SHELL.has(key)) return placed.shapes;
  const per = Math.max(1, placed.per ?? 1);
  const template: Piece[] = [];
  for (let i = 0; i < placed.shapes.length; i += per) template.push(placed.shapes.slice(i, i + per));
  const pieces = fitCount(template, Math.max(1, Math.round(line.perUnit)));
  if (!sizeIt || FRAME.has(key)) return pieces.flat();
  const cuts = line.cut.flatMap((c) => Array.from({ length: Math.max(1, Math.round(c.qty)) }, () => c));
  const most = 1.2 * Math.max(s.L, s.W, s.H);
  return pieces.flatMap((p, j) => sizedTo(p, cuts[j % Math.max(1, cuts.length)], most));
}

/** Where a drawing's frame sits in the tank and how it moves when the transformer opens (#758): the core frame's beams
 *  over the tank's middle, its feet on the tank's floor, lifted out with the core; the tank's drawing in place, the top
 *  cover's lifted with the cover (#763). */
function frameOf(s: TrSize, f: ShapeFrame): { at: V3; explode: V3 } {
  switch (f) {
    case "core": return { at: [s.L / 2, s.base, s.W / 2], explode: [0, coreLift(s), 0] };
    case "tank": return { at: s.at, explode: [0, 0, 0] };
    case "top": return { at: s.at, explode: [0, coverLift(s), 0] };
  }
}

/** Plates where their drawings put them, moving with the first one's frame. */
function placedPlates(s: TrSize, plates: readonly DrawnPlate[]): Placed {
  return { shapes: plates.map((p) => plateAt(p, frameOf(s, p.frame).at)), explode: frameOf(s, plates[0].frame).explode };
}

/** A line whose cut parts have drawn pieces: those plates where the drawing puts them, and its other cut parts as the
 *  placement table draws them (their own quantities); null when none of its cut parts is drawn. */
function drawnPlatesOf(s: TrSize, line: TrLine, key: string, rule: Rule | undefined): Placed | null {
  const plates = line.cut.flatMap((c) => c.drawn ?? []);
  if (!plates.length) return null;
  const placed = placedPlates(s, plates);
  const rest = line.cut.filter((c) => !c.drawn?.length);
  if (rest.length && rule) {
    const left: TrLine = { ...line, perUnit: rest.reduce((t, c) => t + c.qty, 0), cut: rest };
    placed.shapes.push(...drawnOf(s, left, rule(s, left), key, true));
  }
  return placed;
}
/** The reference BoM a line's or part's plates were taken from (#763), if not its own. */
const fromOf = (cut: readonly TrCut[]) => cut.flatMap((c) => c.drawn ?? []).find((p) => p.from)?.from ?? null;

/** A component counted whole (no Parts #): the fins, the mono frame, the drain valve. */
function wholeOf(s: TrSize, comp: string): Placed | null {
  const { L, W, H, base: y0, fin } = s;
  const k = compKey(comp);
  if (k === "fins") {
    const pitch = 40, fh = H - 140, fy = y0 + 70, shapes: BoxShape[] = [];
    for (let x = 30; x < L - 20; x += pitch) shapes.push(block([x, fy, -fin], [2, fh, fin]));
    for (let z = 30; z < W - 20; z += pitch) shapes.push(block([-fin, fy, z], [fin, fh, 2]));
    if (!s.cb) for (let z = 30; z < W - 20; z += pitch) shapes.push(block([L, fy, z], [fin, fh, 2]));
    if (!s.mb && !s.drawnWalls) for (let x = 30; x < L - 20; x += pitch) shapes.push(block([x, fy, W], [2, fh, fin]));
    return { shapes, explode: [0, 0, 0] };
  }
  if (k === "monoframe") {
    const mw = s.mb?.w ?? 0.7 * L, x0 = (L - mw) / 2 + 20, yTop = y0 + H - 80, h = (s.mb?.h ?? 0.3 * H) - 40;
    return { shapes: [block([x0, yTop - h, W], [mw - 40, 30, 8]), block([x0, yTop - 30, W], [mw - 40, 30, 8]), block([x0, yTop - h, W], [30, h, 8]), block([x0 + mw - 70, yTop - h, W], [30, h, 8])], explode: [0, 0, 260] };
  }
  if (k === "drainvalve") return { shapes: [cyl([0.85 * L, y0 + 90, W], 28, 110, "z"), cyl([0.85 * L, y0 + 90, W + 110], 45, 30, "z")], explode: [0, 0, 300] };
  return null;
}

/** A spot on a component for a line the table does not know (index i): small, side by side, on its face. */
function approxOf(s: TrSize, group: string, i: number): Placed {
  const { L, W, H, base: y0 } = s;
  const dx = 140 * (i % 6), dy = 90 * Math.floor(i / 6);
  switch (group) {
    case "top": return { shapes: [block([0.1 * L + dx, y0 + H + s.top, 0.1 * W + dy], [100, 30, 60])], explode: [0, coverLift(s), 0] };
    case "core": return { shapes: [block([0.25 * L + dx, y0 + 0.5 * H - dy, 0.5 * W - 30], [100, 60, 60])], explode: [0, coreLift(s), 0] };
    case "cb": return { shapes: [block([L + 60 + (s.cb?.d ?? 300) + 3, y0 + 0.5 * H - dy, 0.1 * W + dx * 0.5], [10, 60, 60])], explode: [Math.max(500, 1.5 * (s.cb?.d ?? 300)) + 220, 0, 0] };
    case "mb": return { shapes: [block([0.2 * L + dx, y0 + H - 160 - dy, W + (s.mb?.d ?? 260) + 3], [100, 60, 10])], explode: [0, 0, Math.max(450, 1.6 * (s.mb?.d ?? 260)) + 220] };
    default: return { shapes: [block([0.1 * L + dx, y0 + 0.55 * H - dy, W], [100, 60, 10])], explode: [0, 0, 160] };
  }
}

/** The bounding box of every shape: the model is moved to start at 0 and its size read off it. */
function bounds(parts: readonly { shapes: readonly BoxShape[] }[]): { min: [number, number, number]; max: [number, number, number] } {
  const min: [number, number, number] = [Infinity, Infinity, Infinity], max: [number, number, number] = [-Infinity, -Infinity, -Infinity];
  for (const p of parts) for (const sh of p.shapes) {
    const { lo, hi } = shapeBounds(sh);
    for (let i = 0; i < 3; i++) { min[i] = Math.min(min[i], lo[i]); max[i] = Math.max(max[i], hi[i]); }
  }
  return { min, max };
}
const moved = (sh: BoxShape, d: V3): BoxShape => ({ ...sh, at: [sh.at[0] - d[0], sh.at[1] - d[1], sh.at[2] - d[2]] });

/** The transformer of a BoM, drawn from its map's components and lines (none when it has no component to draw). */
export function trModelOf(bom: string, comps: readonly TrComponent[], offMap: readonly TrOffMap[] = []): BoxModel | null {
  if (!comps.length) return null;
  const s = trSizeOf(comps);
  const hasShortLine = !!lineIn(comps, "Tank", "short side walls (fin pocket)");
  const hasRoofLine = !!lineIn(comps, "Cable Box", "top plate / top cover");
  const tables: Record<string, Record<string, Rule>> = {
    tank: tankRules(s, hasShortLine), top: topRules(s), core: coreRules(s),
    cb: s.cb ? cbRules(s, hasRoofLine) : {}, mb: s.mb ? mbRules(s) : {}, arrester: arresterRules(s),
  };
  const parts: BoxPart[] = [];
  const approxN = new Map<string, number>();
  let drawnLines = 0;
  const refs = new Set<string>();
  const nextApprox = (group: string) => { const i = approxN.get(group) ?? 0; approxN.set(group, i + 1); return approxOf(s, group, i); };
  const off = offMap.filter((o) => o.cut.drawn?.length);
  const taken = new Set<TrOffMap>();
  for (const c of comps) {
    const group = GROUP_OF[compKey(c.component)] ?? "other";
    if (!c.lines.length) {
      // a component counted whole takes the drawn parts its name is in ("Fins": the cooling fins A and B)
      const words = c.component.toLowerCase().split(/[^a-z]+/).filter(Boolean);
      const mine = off.filter((o) => !taken.has(o) && words.length > 0 && words.every((w) => o.cut.name.toLowerCase().includes(w)));
      mine.forEach((o) => taken.add(o));
      const from = fromOf(mine.map((o) => o.cut));
      if (from) refs.add(from);
      if (mine.length) drawnLines++;
      const w = mine.length ? placedPlates(s, mine.flatMap((o) => o.cut.drawn ?? [])) : wholeOf(s, c.component);
      const placed = w ?? nextApprox(group);
      parts.push({ code: "Whole component", name: c.component, perBox: 1, group: compKey(c.component) === "fins" ? "fins" : group, made: true, component: c.component, whole: true, of: c.component, shapes: placed.shapes, explode: placed.explode, approx: !w || !!from, mapId: `component|${c.component}` });
      continue;
    }
    for (const line of c.lines) {
      const key = trLineKey(line.name), rule = tables[group]?.[key];
      const real = drawnPlatesOf(s, line, key, rule);
      const from = real && fromOf(line.cut);
      if (real) drawnLines++;
      if (from) refs.add(from);
      const placed = real ?? (rule ? rule(s, line) : nextApprox(group));
      const shapes = real ? real.shapes : drawnOf(s, line, placed, key, !!rule);
      parts.push({
        code: line.no !== null ? `Parts #${line.no}` : "No Parts #", name: line.name.replace(/\s*\(temporary\)/i, ""), perBox: line.perUnit, group, made: true,
        component: c.component, of: c.component, shapes, explode: placed.explode, mapId: line.id, approx: (!real && !rule) || !!from,
      });
    }
  }
  // the drawn parts no line of the map takes: drawn where they sit, "Not on the map" (the join finds no line)
  for (const o of off) {
    if (taken.has(o)) continue;
    const from = fromOf([o.cut]);
    if (from) refs.add(from);
    const placed = placedPlates(s, o.cut.drawn!);
    parts.push({
      code: o.cut.id ?? "Library part", name: o.cut.name, perBox: o.cut.qty, group: GROUP_OF[compKey(o.component)] ?? "other", made: true,
      component: o.component, of: o.component, shapes: placed.shapes, explode: placed.explode, mapId: `library|${o.cut.id ?? o.cut.name}`, approx: !!from,
    });
  }
  // the active part (core limbs, yokes and coils) the frame clamps: made in the winding shop, on no paper of these lines
  const { L, W, base: y0 } = s;
  const { l, beam: bh, h } = s.core;
  const x0 = (L - l) / 2, yb = y0 + 60, r = clamp(Math.min(l / 7, 0.24 * W), 80, 360);
  parts.push({
    code: "Active part", name: "Core & coils (the frame clamps them)", perBox: 1, group: "context", made: false, component: null, of: "Core",
    shapes: [1, 3, 5].map((k) => cyl([x0 + (k * l) / 6, yb + bh, W / 2], r, h - 2 * bh, "y")), explode: [0, coreLift(s), 0],
  });

  const { min, max } = bounds(parts);
  const shifted = parts.map((p) => ({ ...p, shapes: p.shapes.map((sh) => moved(sh, min)) }));
  const groups = GROUPS.filter((g) => shifted.some((p) => p.group === g.key));
  return {
    kind: "TR", code: bom, title: "Transformer", size: [max[0] - min[0], max[1] - min[1], max[2] - min[2]], parts: shifted, groups,
    unit: "unit", boughtWord: "Not on the papers",
    note: `${drawnLines ? `${drawnLines} line${drawnLines === 1 ? "" : "s"} drawn from the design drawings (Planning library › 3D shapes${refs.size ? `; ≈ the reference ${[...refs].join(", ")} of its group, stretched` : ""}), the rest d` : "D"}rawn from the library's cut part sizes (tank ${Math.round(s.L)} × ${Math.round(s.W)} × ${Math.round(s.H)} mm${s.guessed ? ", sizes guessed: no tank base or top plate in the library" : ""}); shapes simplified, a part marked ≈ sits roughly where it is.`,
  };
}
