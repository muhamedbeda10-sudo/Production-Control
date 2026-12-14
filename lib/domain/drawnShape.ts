// A cut part drawn as its design drawing shows it (#758, Beda 14-12: "everything in its real shape", drawn from the
// PDF + DXF): the Planning library's 3D shapes table keeps each piece of a cut part as its flat plates (a bent beam =
// its web and flanges, an angle = its two legs), each an outline with its holes in a plane of an assembly's own frame,
// pushed out by its thickness. Read here from the table's text cells; the TR 3D view (`trModel.ts`) places a frame in
// the tank and draws the plates instead of its sized blocks.

/** The assemblies a drawing gives coordinates in. `core`: the core frame as the core coil assembly draws it: x along the
 *  pressing beams from their middle (towards the cable box / HV end), y up from the base feet's underside, z across the
 *  core from its middle (towards the LV front). `tank` (#763): the tank's plan centre at the floor's top face, x towards
 *  the HV / cable box end, y up, z towards the LV front (its fins, channels and lugs too); `top`: the same point, the
 *  parts that lift with the top cover. */
export const SHAPE_FRAMES = ["core", "tank", "top"] as const;
export type ShapeFrame = (typeof SHAPE_FRAMES)[number];

/** The plane an outline is drawn in, by its two axes (outline a, b); the thickness goes along the third, upward:
 *  xy -> +z, xz -> +y, yz -> +x. */
export const SHAPE_PLANES = ["xy", "xz", "yz"] as const;
export type ShapePlane = (typeof SHAPE_PLANES)[number];

const NUM = String.raw`-?\d+(?:\.\d+)?`;
/** "x y z" (mm). */
export const AT_CELL = { re: new RegExp(`^${NUM}(?:\\s+${NUM}){2}$`), says: `three numbers "x y z" (mm)` } as const;
/** "a b; a b; a b; …" (mm), three points or more. */
export const OUTLINE_CELL = { re: new RegExp(`^${NUM}\\s+${NUM}(?:\\s*;\\s*${NUM}\\s+${NUM}){2,}\\s*;?$`), says: `three points or more "a b; a b; a b" (mm)` } as const;
/** "a b d; …" (mm): each hole's centre and diameter. */
export const HOLES_CELL = { re: new RegExp(`^${NUM}\\s+${NUM}\\s+${NUM}(?:\\s*;\\s*${NUM}\\s+${NUM}\\s+${NUM})*\\s*;?$`), says: `holes "a b diameter; …" (mm)` } as const;

type P2 = readonly [number, number];
/** One flat plate of a drawn piece. */
export interface DrawnPlate {
  piece: number; plate: number; frame: ShapeFrame; plane: ShapePlane;
  at: readonly [number, number, number]; outline: readonly P2[]; holes: readonly { at: P2; r: number }[]; thk: number;
  /** The reference BoM whose drawing it was taken from (`lib/domain/shapeReference.ts`), when not the BoM's own. */
  from?: string;
}

const nums = (s: string) => s.trim().split(/\s+/).map(Number);
const points = (s: string) => s.split(";").map((p) => p.trim()).filter(Boolean).map(nums);

/** A row of the table as a plate; null when a cell does not read (the table's own checks refuse such a row). */
export function drawnPlateOf(r: Record<string, unknown>): DrawnPlate | null {
  const at = String(r.at ?? ""), outline = String(r.outline ?? ""), holes = String(r.holes ?? "").trim(), thk = Number(r.thkMm);
  if (!SHAPE_FRAMES.includes(r.frame as ShapeFrame) || !SHAPE_PLANES.includes(r.plane as ShapePlane)) return null;
  if (!AT_CELL.re.test(at.trim()) || !OUTLINE_CELL.re.test(outline.trim()) || (holes && !HOLES_CELL.re.test(holes)) || !(thk > 0)) return null;
  const [x, y, z] = nums(at);
  return {
    piece: Number(r.piece) || 1, plate: Number(r.plate) || 1, frame: r.frame as ShapeFrame, plane: r.plane as ShapePlane,
    at: [x, y, z], outline: points(outline).map(([a, b]) => [a, b] as const),
    holes: points(holes).map(([a, b, d]) => ({ at: [a, b] as const, r: d / 2 })), thk,
  };
}
