import type { MbKind } from "./meterBox";

// The meter boxes drawn in 3D (#734): the Single (SMB, 400-00-MB-00005) and Double (DMB, 400-00-MB-00006) meter box of
// version 2.3, read from the design drawings Beda sent 14-12 (SolidWorks PDFs: the assemblies' BoM tables, each part's
// drawing for its size). Every part of the assemblies and of their sub-assemblies (weld studs and jigs left out) is here
// with its code, pieces per box, the MB parts map component that counts it, and its shapes: plates and blocks at their
// real sizes, the details (bends, holes, louvres) simplified. Data only: the state of a part is the BoM map's
// (lib/tracking/box3d.ts joins them); this file holds no figure.
//
// Axes in mm, looking at the box's front: x left -> right, y floor -> up, z wall -> front (the wall is z = 0).

/** A part's group: what it is and how it moves when the box is exploded. */
export type BoxGroup = "body" | "bottom" | "doors" | "inner" | "hinges" | "mounting" | "insulation" | "fittings" | "bought";
export const BOX_GROUP_LABEL: Record<BoxGroup, string> = {
  body: "Body", bottom: "Bottom cover", doors: "Main door", inner: "Inner doors", hinges: "Hinges",
  mounting: "Mounting", insulation: "Insulation", fittings: "Rails & fittings", bought: "Bought items",
};

/** A shape of a part: a block (min corner `at`, `size`), a cylinder (centre of its base `at`, radius, height, axis) or
 *  a plate as a drawing gives it (#758: an outline with holes in a plane from `at`, pushed out by its thickness along the
 *  plane's third axis; `lib/domain/drawnShape.ts`). */
export type BoxShape =
  | { kind: "block"; at: readonly [number, number, number]; size: readonly [number, number, number] }
  | { kind: "cylinder"; at: readonly [number, number, number]; r: number; h: number; axis: "x" | "y" | "z" }
  | {
    kind: "plate"; at: readonly [number, number, number]; plane: "xy" | "xz" | "yz";
    outline: readonly (readonly [number, number])[]; holes: readonly { at: readonly [number, number]; r: number }[]; thk: number;
  };

/** The world axes of a plate's outline (a, b) and of its thickness, by its plane. */
export const PLATE_AXES: Record<"xy" | "xz" | "yz", readonly [number, number, number]> = { xy: [0, 1, 2], xz: [0, 2, 1], yz: [1, 2, 0] };

/** A shape's corners (min, max) in mm. */
export function shapeBounds(sh: BoxShape): { lo: [number, number, number]; hi: [number, number, number] } {
  const lo: [number, number, number] = [...sh.at], hi: [number, number, number] = [...sh.at];
  if (sh.kind === "block") for (let i = 0; i < 3; i++) hi[i] += sh.size[i];
  else if (sh.kind === "cylinder") {
    const ax = sh.axis === "x" ? 0 : sh.axis === "y" ? 1 : 2;
    for (let i = 0; i < 3; i++) { if (i === ax) hi[i] += sh.h; else { lo[i] -= sh.r; hi[i] += sh.r; } }
  } else {
    const [a, b, t] = PLATE_AXES[sh.plane];
    const as = sh.outline.map((p) => p[0]), bs = sh.outline.map((p) => p[1]);
    lo[a] += Math.min(...as); hi[a] += Math.max(...as); lo[b] += Math.min(...bs); hi[b] += Math.max(...bs); hi[t] += sh.thk;
  }
  return { lo, hi };
}

/** The meter box's groups in the list's order. */
const BOX_GROUPS: readonly ModelGroup[] = (["body", "bottom", "doors", "inner", "hinges", "mounting", "insulation", "fittings", "bought"] as const).map((key) => ({ key, label: BOX_GROUP_LABEL[key] }));

export interface BoxPart {
  /** The drawing's part number (or the bought item's code), unique in the model. */
  code: string;
  name: string;
  /** Pieces one box takes (the assembly's QTY times its sub-assembly's). */
  perBox: number;
  group: string;
  /** Made in the plant (cut / bent / welded / painted); false = bought, never on a paper. */
  made: boolean;
  /** The MB parts map component that counts it (BODY, M. D., IN. D. T, IN. D. B, BOTT, HNG COV, Glass, Aluminum); null
   *  = a made part the map has no component for. */
  component: string | null;
  /** The component is counted whole (no Parts #): the part takes the component's state when no map line names it. */
  whole?: boolean;
  /** The code of the same part on the other box (DMB), whose line the shared MB map counts it on until the box has its
   *  own map (#731). */
  sameAs?: string;
  /** Where it sits in the drawing it comes from (the sub-assembly), for the list. */
  of: string;
  shapes: readonly BoxShape[];
  /** Where it moves to when the box is fully exploded, in mm. */
  explode: readonly [number, number, number];
  /** The BoM map node it is counted on, when the model is built from the map itself (TR, lib/domain/trModel.ts): a
   *  part's id (the join reads it before any code), or `component|<name>` for a component counted whole. */
  mapId?: string;
  /** Where it sits is the drawing's guess (a map line the TR placement table does not know). */
  approx?: boolean;
}

/** A group of a model's parts, in the order the list shows them. */
export interface ModelGroup { key: string; label: string }

export interface BoxModel {
  /** The meter box's kind (S / D), or TR for a transformer drawn from its BoM's cut parts. */
  kind: MbKind | "TR";
  /** The assembly drawing and its title. */
  code: string;
  title: string;
  /** The box's outer size (W, H, D) in mm: every shape lies inside it (or the parts that stand out of it, at most 150 mm). */
  size: readonly [number, number, number];
  parts: readonly BoxPart[];
  /** Its groups in the list's order (`BoxPart.group` is one of their keys). */
  groups: readonly ModelGroup[];
  /** What one of it is called ("box", "unit") and what a part not made here is called ("Bought"). */
  unit: string;
  boughtWord: string;
  /** A line under the view on how it is drawn, when it needs one. */
  note?: string;
}

type V3 = readonly [number, number, number];
const block = (at: V3, size: V3): BoxShape => ({ kind: "block", at, size });
const cyl = (at: V3, r: number, h: number, axis: "x" | "y" | "z"): BoxShape => ({ kind: "cylinder", at, r, h, axis });

/** The size of the 2.3 box both kinds share. */
const H = 1055; // the front shell and the main door (the assemblies' height)
const SHELL_Z = 110; // the rear tub's depth: the front shell starts there
const FRONT_Z = 213; // the front flange
const DOOR_Z = 215; // the main door's back face
const DOOR_T = 20; // the main door's depth with its flange
const D = DOOR_Z + DOOR_T; // the depth to the door's face
const TUB_Y0 = 52, TUB_Y1 = 1002; // the rear tub (950 between the mounting tabs)
const MID_Y = 420; // the middle width member's foot: the bottom and top compartments
const T = 2; // a sheet drawn 2 mm thick, so it reads at any zoom

/** What one kind of box changes against the other: its width, codes and the equipment it carries. */
interface Kind23 {
  kind: MbKind; code: string; title: string; w: number; tub: number;
  codes: {
    box: string; boxAssy: string; top: string; widthTop: string; widthMid: string; clamp: string; bottom: string; bottomAssy: string;
    widthBottom: string; mainDoor: string; mainDoorAssy: string; innerTop: string; innerTopAssy: string; innerBottom: string; innerBottomAssy: string;
    insulationCover: string; thermal: string; insulationPlate: string;
  };
  names: { box: string; top: string; widthTop: string; widthMid: string; clamp: string; bottom: string; widthBottom: string; mainDoor: string; innerTop: string; innerBottom: string; insulationCover: string; thermal: string; insulationPlate: string };
  /** Meters (and their glass windows) and MCCBs side by side: their x centres. */
  meters: number[]; mccbs: number[];
  topMtg: number[]; bottomMtg: number[];
  /** The 5 TB 95 plates (402-07-MB-00069) and the other mounting plate (DMB: 00079 incoming TB 300; SMB: 00078). */
  tbPlates: number[]; plate2: { code: string; name: string };
  tb95: number; tb300: number; grommets: number;
  /** The rails inside (vertical: `v`, horizontal: `h`) and the DIN rails under the MCCBs. */
  rails: { code: string; name: string; qty: number; len: number; dir: "v" | "h" }[];
  dinRails: { code: string; name: string; len: number }[]; clamps: number; insulators: number;
  /** Codes of the same parts on the DMB, for the shared map (SMB only). */
  sameAs: Partial<Record<keyof Kind23["codes"], string>>;
  extra: BoxPart[];
}

/** n split as evenly as it goes over `parts` (the first ones take the remainder). */
const splitOf = (n: number, parts: number) => Array.from({ length: parts }, (_, i) => Math.floor(n / parts) + (i < n % parts ? 1 : 0));
const ALL = (n: number, f: (k: number) => BoxShape[]) => Array.from({ length: n }, (_, k) => f(k)).flat();

/** A 2.3 meter box from its kind's figures. */
function meterBox23(k: Kind23): BoxModel {
  const { w, tub, codes: c, names: n } = k;
  const tx0 = (w - tub) / 2, tx1 = tx0 + tub; // the rear tub's sides
  const same = (key: keyof Kind23["codes"]) => (k.sameAs[key] ? { sameAs: k.sameAs[key] } : {});
  const louvres = (x: number) => [...ALL(15, (i) => [block([x, 560 + i * 30, SHELL_Z + 25], [T + 1, 12, 55])]), ...ALL(8, (i) => [block([x, 120 + i * 30, SHELL_Z + 25], [T + 1, 12, 55])])];
  const parts: BoxPart[] = [
    // the body (BOX assy)
    {
      code: c.box, name: n.box, perBox: 1, group: "body", made: true, component: "BODY", of: c.boxAssy, ...same("box"),
      shapes: [
        block([tx0, TUB_Y0, 0], [tub, 950, T]), // back
        block([tx0, TUB_Y0, 0], [T, 950, SHELL_Z]), block([tx1 - T, TUB_Y0, 0], [T, 950, SHELL_Z]), // tub sides
        block([tx0, TUB_Y1 - T, 0], [tub, T, SHELL_Z]), block([tx0, TUB_Y0, 0], [tub, T, SHELL_Z]), // tub top and bottom
        block([0, 0, SHELL_Z], [w, H, T]), // the shell's back where it steps out of the tub
        block([0, 0, SHELL_Z], [T, H, FRONT_Z - SHELL_Z]), block([w - T, 0, SHELL_Z], [T, H, FRONT_Z - SHELL_Z]), // louvred sides
        block([0, H - T, SHELL_Z], [w, T, FRONT_Z - SHELL_Z]), // top
        block([0, 0, FRONT_Z - T], [w, 25, T]), block([0, H - 25, FRONT_Z - T], [w, 25, T]), // front flange
        block([0, 0, FRONT_Z - T], [22, H, T]), block([w - 22, 0, FRONT_Z - T], [22, H, T]),
        ...louvres(-1), ...louvres(w - T),
      ],
      explode: [0, 0, 0],
    },
    { code: c.top, name: n.top, perBox: 1, group: "body", made: true, component: "BODY", of: c.boxAssy, ...same("top"), shapes: [block([1.5, H, 0], [w - 3, 3, D + 15]), block([1.5, H - 20, D + 12], [w - 3, 20, 3])], explode: [0, 260, 0] },
    { code: "402-07-MB-00002", name: "RHS vertical bracket", perBox: 1, group: "body", made: true, component: "BODY", of: c.boxAssy, shapes: [block([w - 28, TUB_Y0, FRONT_Z - 34], [25, 950, 30])], explode: [140, 0, 60] },
    { code: "402-07-MB-00044", name: "LHS vertical bracket", perBox: 1, group: "body", made: true, component: "BODY", of: c.boxAssy, shapes: [block([3, TUB_Y0, FRONT_Z - 34], [25, 950, 30])], explode: [-140, 0, 60] },
    { code: c.widthTop, name: n.widthTop, perBox: 1, group: "body", made: true, component: "BODY", of: c.boxAssy, ...same("widthTop"), shapes: [block([23.5, H - 60, SHELL_Z + 40], [w - 47, 30, 60])], explode: [0, 150, 120] },
    { code: c.widthMid, name: n.widthMid, perBox: 1, group: "body", made: true, component: "BODY", of: c.boxAssy, ...same("widthMid"), shapes: [block([23.5, MID_Y, SHELL_Z + 40], [w - 47, 30, 60])], explode: [0, 0, 220] },
    { code: c.clamp, name: n.clamp, perBox: 1, group: "body", made: true, component: "BODY", of: c.boxAssy, ...same("clamp"), shapes: [block([40, 62, SHELL_Z + 10], [w - 80, 45, 63])], explode: [0, -60, 200] },
    { code: "402-07-MB-00009", name: "Door stopper bracket -1", perBox: 1, group: "body", made: true, component: "BODY", of: c.boxAssy, shapes: [block([30, H - 95, FRONT_Z - 40], [35, 30, 38])], explode: [-60, 80, 160] },
    { code: "402-07-MB-00014", name: "SM door stopper bracket -3", perBox: 1, group: "body", made: true, component: "BODY", of: k.code, shapes: [block([30, H - 135, FRONT_Z - 40], [30, 30, 38])], explode: [-80, 40, 200] },
    { code: "M-PAC-SS-BN-LIF", name: "Stainless steel blind lift node", perBox: 2, group: "bought", made: false, component: null, of: c.boxAssy, shapes: [cyl([tx0 + 30, TUB_Y1, 55], 12, 30, "y"), cyl([tx1 - 30, TUB_Y1, 55], 12, 30, "y")], explode: [0, 420, -40] },
    { code: "wire mesh", name: "SS304 wire mesh behind the louvres", perBox: 4, group: "bought", made: false, component: null, of: c.boxAssy, shapes: [block([T, 110, SHELL_Z + 20], [1, 820, 65]), block([w - T - 1, 110, SHELL_Z + 20], [1, 820, 65])], explode: [0, 0, 0] },
    { code: "C-CON-PRD-5x30", name: "Plain rod stainless steel 5x30 mm", perBox: 1, group: "bought", made: false, component: null, of: c.boxAssy, shapes: [cyl([40, 30, FRONT_Z - 20], 2.5, 30, "y")], explode: [-60, -60, 160] },

    // the bottom cover (Bottomcover assy)
    { code: c.bottom, name: n.bottom, perBox: 1, group: "bottom", made: true, component: "BOTT", whole: true, of: c.bottomAssy, ...same("bottom"), shapes: [block([T, 0, SHELL_Z + T], [w - 2 * T, T, FRONT_Z - SHELL_Z - 2 * T]), block([T, 0, FRONT_Z - 25], [w - 2 * T, 45, T])], explode: [0, -260, 0] },
    { code: c.widthBottom, name: n.widthBottom, perBox: 1, group: "bottom", made: true, component: "BOTT", whole: true, of: c.bottomAssy, ...same("widthBottom"), shapes: [block([23.5, 25, SHELL_Z + 40], [w - 47, 30, 60])], explode: [0, -200, 120] },
    { code: "wire mesh (bottom)", name: "Wire mesh of the bottom cover", perBox: 1, group: "bought", made: false, component: null, of: c.bottomAssy, shapes: [block([30, 4, FRONT_Z - 60], [w - 60, 1, 30])], explode: [0, -260, 0] },
    { code: "ACC-PAN-GRO-75x15MM", name: "Rubber grommet black 75 x 15 mm", perBox: k.grommets, group: "bought", made: false, component: null, of: k.code, shapes: ALL(k.grommets, (i) => [cyl([(w / k.grommets) * (i + 0.5), -12, SHELL_Z + 55], 42, 15, "y")]), explode: [0, -380, 0] },

    // the main door (Main door assy)
    { code: c.mainDoor, name: n.mainDoor, perBox: 1, group: "doors", made: true, component: "M. D.", of: c.mainDoorAssy, ...same("mainDoor"), shapes: [block([0, 1, DOOR_Z + DOOR_T - T], [w, H - 2, T]), block([0, 1, DOOR_Z], [T + 1, H - 2, DOOR_T]), block([w - T - 1, 1, DOOR_Z], [T + 1, H - 2, DOOR_T]), block([0, 1, DOOR_Z], [w, T + 1, DOOR_T]), block([0, H - T - 2, DOOR_Z], [w, T + 1, DOOR_T])], explode: [0, 0, 560] },
    { code: "402-07-MB-00011", name: "Door stopper bracket -2", perBox: 1, group: "doors", made: true, component: "M. D.", of: c.mainDoorAssy, shapes: [block([40, H - 230, DOOR_Z - 40], [50, 170, 40])], explode: [0, 0, 500] },
    { code: "Door gasket", name: "Main door gasket (machine gasket)", perBox: 1, group: "bought", made: false, component: null, of: c.mainDoorAssy, shapes: [block([12, 12, DOOR_Z - 3], [w - 24, 8, 3]), block([12, H - 20, DOOR_Z - 3], [w - 24, 8, 3]), block([12, 12, DOOR_Z - 3], [8, H - 24, 3]), block([w - 20, 12, DOOR_Z - 3], [8, H - 24, 3])], explode: [0, 0, 520] },
    { code: "M-PAC-SS-DH-54-PO-CG20", name: "Push to close lock with pull-out handle, SS304, IP54", perBox: 1, group: "bought", made: false, component: null, of: k.code, shapes: [block([28, 470, D], [62, 110, 22])], explode: [0, 0, 620] },
    { code: "F-PAC-SS-DSN", name: "Door stopper nipple SS304", perBox: 1, group: "bought", made: false, component: null, of: k.code, shapes: [cyl([65, H - 150, DOOR_Z - 12], 6, 12, "z")], explode: [0, 0, 500] },
    { code: "Labels", name: "Arc-flash & shock hazard warning, Meter box rating plate", perBox: 2, group: "bought", made: false, component: null, of: k.code, shapes: [block([w / 2 - 60, 640, D], [120, 70, 1]), block([w / 2 - 60, 540, D], [120, 70, 1])], explode: [0, 0, 640] },
    { code: "M-CON-TAG-SID", name: "Source ID tag 150 x 70 mm", perBox: 1, group: "bought", made: false, component: null, of: k.code, shapes: [block([w / 2 - 75, 740, D], [150, 70, 3])], explode: [0, 0, 640] },

    // the inner doors
    { code: c.innerTop, name: n.innerTop, perBox: 1, group: "inner", made: true, component: "IN. D. T", of: c.innerTopAssy, ...same("innerTop"), shapes: [block([16, MID_Y + 35, FRONT_Z - 12], [w - 32, H - MID_Y - 60, T]), block([16, MID_Y + 35, FRONT_Z - 30], [T, H - MID_Y - 60, 20]), block([w - 16 - T, MID_Y + 35, FRONT_Z - 30], [T, H - MID_Y - 60, 20])], explode: [0, 60, 360] },
    { code: "402-07-MB-00143", name: "Lock spacer", perBox: 1, group: "inner", made: true, component: "IN. D. T", of: c.innerTopAssy, shapes: [block([22, 700, FRONT_Z - 10], [38, 77, 8])], explode: [0, 60, 400] },
    { code: c.innerBottom, name: n.innerBottom, perBox: 1, group: "inner", made: true, component: "IN. D. B", whole: true, of: c.innerBottomAssy, ...same("innerBottom"), shapes: [block([16, 70, FRONT_Z - 12], [w - 32, MID_Y - 85, T]), block([16, 70, FRONT_Z - 30], [T, MID_Y - 85, 20]), block([w - 16 - T, 70, FRONT_Z - 30], [T, MID_Y - 85, 20])], explode: [0, -60, 360] },
    { code: "M-PAC-SS-CH-SR", name: "Concealed hinge with spring release, SS304", perBox: 2, group: "bought", made: false, component: null, of: `${c.innerTopAssy} / ${c.innerBottomAssy}`, shapes: [block([w - 22, 800, FRONT_Z - 26], [16, 50, 16]), block([w - 22, 300, FRONT_Z - 26], [16, 50, 16])], explode: [30, 0, 360] },
    { code: "M-PAC-SS-HNG-BD-WP-1", name: "Door bottom hinge pin, SS304", perBox: 2, group: "bought", made: false, component: null, of: `${c.innerTopAssy} / ${c.innerBottomAssy}`, shapes: [cyl([w - 14, MID_Y + 40, FRONT_Z - 18], 4, 25, "y"), cyl([w - 14, 75, FRONT_Z - 18], 4, 25, "y")], explode: [30, 0, 360] },
    { code: "M-PAC-SS-QT-DB-CG20", name: "Quarter turn double bit 5 mm lock with pad lock provision", perBox: 1, group: "bought", made: false, component: null, of: k.code, shapes: [cyl([45, 860, FRONT_Z - 10], 14, 22, "z")], explode: [0, 60, 420] },
    { code: "M-PAC-SS-QT-WK-CG20", name: "Quarter turn wing knob lock, IP65, SS304", perBox: 1, group: "bought", made: false, component: null, of: k.code, shapes: [cyl([45, 250, FRONT_Z - 10], 14, 22, "z"), block([37, 236, FRONT_Z + 12], [16, 28, 8])], explode: [0, -60, 420] },
    { code: "M-CON-TAG-MID", name: "Maintenance info ID tag 150 x 100 mm", perBox: 1, group: "bought", made: false, component: null, of: k.code, shapes: [block([w / 2 - 75, 160, FRONT_Z - 10], [150, 100, 3])], explode: [0, -60, 400] },
    { code: "402-07-MB-00013", name: "SM door glass holder", perBox: k.meters.length, group: "inner", made: true, component: "Glass", whole: true, of: k.code, shapes: k.meters.map((x) => block([x - 89, 880, FRONT_Z - 10], [178, 130, 6])), explode: [0, 60, 470] },
    { code: "M-VIGL-175x87x6", name: "Viewing glass 175 x 87 x 6 mm", perBox: k.meters.length, group: "bought", made: false, component: null, of: k.code, shapes: k.meters.map((x) => block([x - 87.5, 901, FRONT_Z - 4], [175, 87, 6])), explode: [0, 60, 520] },

    // the hinges on the right: each cover over a pair of hinges
    { code: "402-07-MB-00020", name: "Hinge cover", perBox: 3, group: "hinges", made: true, component: "HNG COV", whole: true, of: k.code, shapes: [150, 530, 900].map((y) => block([w - 6, y - 74, FRONT_Z - 70], [40, 148, 97])), explode: [190, 0, 120] },
    { code: "M-PAC-SS-HNG-S-WLS -1", name: "Hinge -1", perBox: 3, group: "bought", made: false, component: null, of: k.code, shapes: [150, 530, 900].map((y) => block([w + 4, y + 8, FRONT_Z - 40], [22, 55, 60])), explode: [260, 0, 120] },
    { code: "M-PAC-SS-HNG-S-WLS -2", name: "Hinge -2", perBox: 3, group: "bought", made: false, component: null, of: k.code, shapes: [150, 530, 900].map((y) => block([w + 4, y - 63, FRONT_Z - 40], [22, 55, 60])), explode: [260, 0, 120] },

    // wall mounting
    { code: "402-07-MB-00087", name: "Top mounting bracket ver 2.3", perBox: k.topMtg.length, group: "mounting", made: true, component: "BODY", of: k.code, shapes: k.topMtg.map((x) => block([x - 30, TUB_Y1 - 12, -3], [60, 98, 3])), explode: [0, 200, -60] },
    { code: "402-07-MB-00088", name: "Bottom mounting bracket ver 2.3", perBox: k.bottomMtg.length, group: "mounting", made: true, component: "BODY", of: k.code, shapes: k.bottomMtg.map((x) => block([x - 30, TUB_Y0 - 72, -3], [60, 84, 3])), explode: [0, -200, -60] },
    { code: "402-07-MB-00069", name: "Mounting plate for single & double meter box (5 TB 95)", perBox: k.tbPlates.length, group: "mounting", made: true, component: "BODY", of: k.code, shapes: k.tbPlates.map((x) => block([x - 80, 230, 22], [161, 155, T])), explode: [0, 0, 300] },
    {
      code: k.plate2.code, name: k.plate2.name, perBox: 1, group: "mounting", made: true, component: "BODY", of: k.code,
      shapes: [block([w / 2 - (k.kind === "D" ? 108 : 75), 520, 22], [k.kind === "D" ? 216 : 150, k.kind === "D" ? 190 : 225, T])], explode: [0, 0, 300],
    },

    // insulation
    { code: c.thermal, name: n.thermal, perBox: 1, group: "insulation", made: true, component: null, of: k.code, shapes: [block([tx0 + T, TUB_Y0 + T, T], [tub - 2 * T, 946, 10])], explode: [0, 0, -260] },
    { code: c.insulationPlate, name: n.insulationPlate, perBox: 1, group: "insulation", made: true, component: null, of: k.code, shapes: [block([tx0 + 20, 100, 13], [tub - 40, 830, 3])], explode: [0, 0, -180] },
    { code: "402-07-MB-00071", name: "Side bakelite insulation plate GI rev 2.3", perBox: 2, group: "insulation", made: true, component: null, of: k.code, shapes: [block([tx0 + T, 100, 14], [3, 833, 94]), block([tx1 - T - 3, 100, 14], [3, 833, 94])], explode: [0, 0, -120] },
    { code: c.insulationCover, name: n.insulationCover, perBox: 1, group: "doors", made: true, component: "Aluminum", whole: true, of: k.code, ...same("insulationCover"), shapes: [block([27.5, 30, DOOR_Z + 2], [w - 55, 990, 2])], explode: [0, 0, 470] },

    // rails and fittings inside (made in the plant, on no line of the MB parts map)
    ...k.rails.map((r, j): BoxPart => ({
      code: r.code, name: r.name, perBox: r.qty, group: "fittings", made: true, component: null, of: k.code, explode: [0, 0, 120 + j * 30],
      shapes: ALL(r.qty, (i) => [r.dir === "v"
        ? block([tx0 + 30 + j * 12 + ((tub - 95) / Math.max(r.qty - 1, 1)) * i, 120, 17], [35, r.len, 7.5])
        : block([w / 2 - r.len / 2, 470 + j * 150 + i * 60, 25], [r.len, 35, 7.5])]),
    })),
    ...k.dinRails.map((r, j): BoxPart => ({ code: r.code, name: r.name, perBox: 1, group: "fittings", made: true, component: null, of: k.code, shapes: [block([(k.mccbs[j] ?? k.mccbs[0]) - r.len / 2, 600 + (k.mccbs[j] === undefined ? 130 : 0), 28], [r.len, 35, 7.5])], explode: [0, 0, 200] })),
    { code: "402-07-MB-00024", name: "Cable clamp with rubber sleeve", perBox: k.clamps, group: "fittings", made: true, component: null, of: k.code, shapes: ALL(k.clamps, (i) => [block([(w / k.clamps) * (i + 0.5) - 22, 105, SHELL_Z + 20], [44, 30, 40])]), explode: [0, -80, 260] },

    // the equipment the box carries
    { code: "S34U18", name: "Smart meter", perBox: k.meters.length, group: "bought", made: false, component: null, of: k.code, shapes: k.meters.map((x) => block([x - 65, 780, 30], [130, 215, 80])), explode: [0, 0, 260] },
    { code: "MF1-225H", name: "MCCB", perBox: k.mccbs.length, group: "bought", made: false, component: null, of: k.code, shapes: k.mccbs.map((x) => block([x - 52, 560, 36], [105, 165, 100])), explode: [0, 0, 240] },
    { code: "95 Sqmm TB", name: "Terminal block 95 mm²", perBox: k.tb95, group: "bought", made: false, component: null, of: k.code, shapes: k.tbPlates.flatMap((x, p) => ALL(splitOf(k.tb95, k.tbPlates.length)[p], (i) => [block([x - 70 + i * 27, 270, 25], [24, 70, 50])])), explode: [0, 0, 340] },
    ...(k.tb300 ? [{ code: "300 Sqmm TB with D", name: "Terminal block 300 mm² with D", perBox: k.tb300, group: "bought" as const, made: false, component: null, of: k.code, shapes: ALL(k.tb300, (i) => [block([w / 2 - 98 + i * 50, 545, 25], [45, 130, 70])]), explode: [0, 0, 340] as const }] : []),
    { code: "conical Insulator", name: "Conical insulator M6 x 20", perBox: k.insulators, group: "bought", made: false, component: null, of: k.code, shapes: ALL(k.insulators, (i) => [cyl([tx0 + 40 + ((tub - 80) / Math.max(k.insulators - 1, 1)) * i, i % 2 ? 228 : 518, 16], 7, 6, "z")]), explode: [0, 0, 200] },
    { code: "M-PAC-SR-HC-M5.5", name: "Silicone rubber hole cap 5.5", perBox: 6, group: "bought", made: false, component: null, of: k.code, shapes: ALL(6, (i) => [cyl([tx0 + 20 + ((tub - 40) / 5) * i, TUB_Y0 + 20, -1], 5, 3, "z")]), explode: [0, 0, -120] },
    ...k.extra,
  ];
  return { kind: k.kind, code: k.code, title: k.title, size: [w, H, D], parts, groups: BOX_GROUPS, unit: "box", boughtWord: "Bought" };
}

/** The Double meter box 2.3 (400-00-MB-00006, 67.8 kg): 595 wide, two meters and two MCCBs. */
const DMB_23 = meterBox23({
  kind: "D", code: "400-00-MB-00006", title: "Double meter box assy GI 2.3", w: 595, tub: 530,
  codes: {
    box: "402-07-MB-00072", boxAssy: "401-01-MB-00009", top: "402-07-MB-00028", widthTop: "402-07-MB-00031", widthMid: "402-07-MB-00032", clamp: "402-07-MB-00029",
    bottom: "402-07-MB-00076", bottomAssy: "401-01-MB-00010", widthBottom: "402-07-MB-00060", mainDoor: "402-07-MB-00074", mainDoorAssy: "401-03-MB-00010",
    innerTop: "402-07-MB-00034", innerTopAssy: "401-03-MB-00005", innerBottom: "402-07-MB-00073", innerBottomAssy: "401-03-MB-00009",
    insulationCover: "402-07-MB-00075", thermal: "402-07-MB-00042", insulationPlate: "402-07-MB-00086",
  },
  names: {
    box: "DM box", top: "DM top plate", widthTop: "DM top & bottom width member", widthMid: "SM middle width member", clamp: "DM cable clamp bracket",
    bottom: "DM bottom cover", widthBottom: "DM bottom width member", mainDoor: "DM main door 2.3", innerTop: "DM inner door top", innerBottom: "DM inner bottom door",
    insulationCover: "DM insulation cover 2.3", thermal: "DM thermal insulation board", insulationPlate: "DM insulation plate",
  },
  meters: [158, 437], mccbs: [100, 495], topMtg: [70, 297.5, 525], bottomMtg: [70, 297.5, 525],
  tbPlates: [148, 447], plate2: { code: "402-07-MB-00079", name: "Incoming TB mounting plate for DMB (4 TB 300)" },
  tb95: 10, tb300: 4, grommets: 4,
  rails: [{ code: "402-07-MB-00021", name: "Vertical rail", qty: 4, len: 800, dir: "v" }, { code: "402-07-MB-00038", name: "Horizontal rail L1", qty: 2, len: 460, dir: "h" }, { code: "402-07-MB-00039", name: "Horizontal rail L2", qty: 4, len: 380, dir: "h" }],
  dinRails: [{ code: "402-07-MB-00056", name: "DIN rail 35 x 5 x 123", len: 123 }], clamps: 4, insulators: 22,
  sameAs: {},
  extra: [
    { code: "M6 flange nut", name: "M6 hexagon flange nut serrated DIN 6923, with black plastic cap", perBox: 1, group: "bought", made: false, component: null, of: "400-00-MB-00006", shapes: [cyl([297.5, 1015, 16], 6, 8, "z")], explode: [0, 80, 220] },
  ],
});

/** The Single meter box 2.3 (400-00-MB-00005, 39.6 kg): 300 wide, one meter and one MCCB. */
const SMB_23 = meterBox23({
  kind: "S", code: "400-00-MB-00005", title: "Single meter box assy GI 2.3", w: 300, tub: 235,
  codes: {
    box: "402-07-MB-00083", boxAssy: "401-01-MB-00008", top: "402-07-MB-00003", widthTop: "402-07-MB-00004", widthMid: "402-07-MB-00005", clamp: "402-07-MB-00007",
    bottom: "402-07-MB-00065", bottomAssy: "401-01-MB-00007", widthBottom: "402-07-MB-00059", mainDoor: "402-07-MB-00068", mainDoorAssy: "401-03-MB-00008",
    innerTop: "402-07-MB-00012", innerTopAssy: "401-03-MB-00002", innerBottom: "402-07-MB-00067", innerBottomAssy: "401-03-MB-00007",
    insulationCover: "402-07-MB-00070", thermal: "402-07-MB-00026", insulationPlate: "402-07-MB-00085",
  },
  names: {
    box: "SM box", top: "SM top plate", widthTop: "SM top & bottom width member", widthMid: "SM middle width member", clamp: "SM cable clamp bracket",
    bottom: "SM bottom cover", widthBottom: "SM bottom width member", mainDoor: "SM main door 2.3", innerTop: "SM inner door top", innerBottom: "SM inner bottom door",
    insulationCover: "SM insulation cover 2.3", thermal: "SM thermal insulation board", insulationPlate: "SM insulation plate",
  },
  meters: [150], mccbs: [150], topMtg: [150], bottomMtg: [62, 238],
  tbPlates: [150], plate2: { code: "402-07-MB-00078", name: "Mounting plate for single meter box" },
  tb95: 9, tb300: 0, grommets: 2,
  rails: [{ code: "402-07-MB-00021", name: "Vertical rail", qty: 2, len: 800, dir: "v" }, { code: "402-07-MB-00058", name: "Vertical rail L2", qty: 2, len: 300, dir: "v" }, { code: "402-07-MB-00022", name: "Horizontal rail L210", qty: 3, len: 210, dir: "h" }],
  dinRails: [{ code: "402-07-MB-00056", name: "DIN rail 35 x 5 x 123", len: 123 }, { code: "402-07-MB-00057", name: "DIN rail 35 x 5 x 98", len: 98 }], clamps: 2, insulators: 8,
  // the shared MB map's lines name the DMB's codes: the SMB's same part is counted there (#731 gives the SMB its own)
  sameAs: { box: "402-07-MB-00072", top: "402-07-MB-00028", widthTop: "402-07-MB-00031", widthMid: "402-07-MB-00032", clamp: "402-07-MB-00029", mainDoor: "402-07-MB-00074", innerTop: "402-07-MB-00034" },
  extra: [],
});

/** The box version an order's product names ("DMB GI V2.3" -> "2.3"); null when it names none. */
export function boxVersionOf(product: string | null | undefined): string | null {
  return /\bV?\s?(\d\.\d)\b/i.exec(product ?? "")?.[1] ?? null;
}

/** The 3D model of a box kind and version: the 2.3 drawings, for a product that names 2.3 or no version (the plant's
 *  box now). Another version, a USS panel or a box of no kind has none yet. */
export function boxModelOf(kind: MbKind | null | undefined, version: string | null = null): BoxModel | null {
  if (version !== null && version !== "2.3") return null;
  return kind === "D" ? DMB_23 : kind === "S" ? SMB_23 : null;
}
export const BOX_MODELS: readonly BoxModel[] = [SMB_23, DMB_23];

/** Whether a BoM map draws a transformer in 3D (#742): a TR BoM with a parts map and components (its model is built from
 *  the map by lib/domain/trModel.ts, in the 3D view's own chunk). */
export const drawsTransformer = (m: { line: string; hasMap: boolean; components: readonly unknown[] }) => m.line === "TR" && m.hasMap && m.components.length > 0;
