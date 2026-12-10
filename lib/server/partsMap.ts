import "server-only";
import { prisma } from "@/lib/db";
import { planner } from "@/lib/server/plannerApi";
import { trackingInputs, warmTracking } from "@/lib/server/tracking";
import { ENG, type Cell } from "@/lib/tracking/engine";
import { COUNTED } from "@/lib/tracking/inputs";
import { APP_ROW0 } from "@/lib/tracking/intake";
import { bomsWithoutMap, hasPartsMap, mappedModels, seedPartsMap, seedSignature, type LibraryPart, type SeededLine } from "@/lib/tracking/partsMap";

// The Parts Map's writer (#268): a BoM with no map lines gets them seeded from the planner's cutting library
// (lib/tracking/partsMap.ts), reviewed on Plan orders, then saved as `pmap` rows: app rows after the sheet's (APP_ROW0
// on, so a reload of the sheet's state keeps them), under the tracking inputs' lock, a Change history row per line,
// and the report recomputed (TrackMeta.importedAt). The parts maps are the transformers' (TX): the LV panels' and the
// meter boxes' papers number their parts by the line's form legend, whose generic map lines (USS, MB) are there.

/** The tracking inputs' write lock: the same number as TRACK_LOCK in lib/server/tracking.ts (one writer at a time). */
const TRACK_LOCK = 7381001;
const WRITE_TX = { timeout: 60_000, maxWait: 30_000 };
const LINE = "TX";
/** What the history and the rows say they came from. */
const FROM = "cutting library (Plan orders: Parts maps)";

const LIB_TTL = 5 * 60_000;
let lib: { at: number; got: Promise<LibraryPart[]> } | null = null;
/** The library's cut parts (the planner's table "parts"), asked at most every 5 minutes; a failed ask is not kept. */
function libraryParts(): Promise<LibraryPart[]> {
  if (!lib || Date.now() - lib.at > LIB_TTL) {
    const got = planner<{ rows?: LibraryPart[] }>("/api/table?id=parts", { timeoutMs: 20_000 }).then((t) => t.rows ?? []);
    lib = { at: Date.now(), got };
    got.catch(() => { if (lib?.got === got) lib = null; });
  }
  return lib.got;
}

/** The TX plan's BoMs (and `extra`, the new orders of a file under review) that have no map lines, with their orders
 *  and how many cut parts the library has for each; `library` = null when the planner did not answer. */
export async function partsMapGaps(extra: readonly string[] = []): Promise<{ boms: { bom: string; orders: number; libraryParts: number | null }[]; library: boolean } | null> {
  const inp = await trackingInputs();
  if (!inp) return null;
  const P = ENG.PLAN.TX, rows = inp.plans.TX.slice(3);
  const planBoms = rows.filter((r) => String(r[P.mo] ?? "").trim()).map((r) => r[P.bom]);
  const boms = bomsWithoutMap(inp.pmap, [...planBoms, ...extra]);
  const parts = await libraryParts().catch(() => null);
  const count = (bom: string) => (parts ? parts.filter((p) => String(p.model_id ?? "").trim().toLowerCase() === bom.toLowerCase() && /^yes/i.test(String(p.in_cut_set ?? "").trim())).length : null);
  const orders = (bom: string) => planBoms.filter((b) => String(b ?? "").trim().toLowerCase() === bom.toLowerCase()).length;
  return { boms: boms.map((bom) => ({ bom, orders: orders(bom), libraryParts: count(bom) })), library: !!parts };
}

/** The TX plan's BoMs with no map, lower case (the Plan Tracker's "no parts map" badge). */
export async function bomsWithNoPartsMap(boms: readonly string[]): Promise<string[]> {
  const inp = await trackingInputs();
  return inp ? bomsWithoutMap(inp.pmap, boms).map((b) => b.toLowerCase()) : [];
}

/** Whether a TX BoM has map lines (Trace's badge); null when the inputs are not loaded. */
export async function bomHasPartsMap(bom: string): Promise<boolean | null> {
  const inp = await trackingInputs();
  return inp ? hasPartsMap(mappedModels(inp.pmap), { bom }) : null;
}

export interface PartsMapReview {
  at: number;
  bom: string;
  lines: SeededLine[];
  unplaced: { name: string; assembly: string; qty: number }[];
  libraryParts: number;
  sig: string;
}

async function seedOf(bom: string): Promise<{ at: number; review: PartsMapReview } | { error: string }> {
  const b = bom.trim();
  if (!b) return { error: "Pick a BoM." };
  const meta = await prisma.trackMeta.findUnique({ where: { id: 1 }, select: { importedAt: true } });
  const inp = await trackingInputs();
  if (!meta || !inp) return { error: "The plan list is not loaded yet — try again in a minute." };
  if (mappedModels(inp.pmap).has(b.toLowerCase())) return { error: `${b} has a parts map already.` };
  const seed = seedPartsMap(b, await libraryParts(), inp.pmap, LINE);
  if (!seed.libraryParts) return { error: `The cutting library has no cut parts for ${b}: add the BoM to the library (Planning), then seed its map.` };
  if (!seed.lines.length) return { error: `None of the library's ${seed.libraryParts} cut parts of ${b} is named on another BoM's map: nothing to seed.` };
  const at = meta.importedAt.getTime();
  return { at, review: { at, bom: seed.bom, lines: seed.lines, unplaced: seed.unplaced, libraryParts: seed.libraryParts, sig: seedSignature(seed) } };
}

/** The map seeded for a BoM, to review: nothing is written. */
export async function reviewPartsMap(bom: string): Promise<PartsMapReview | { error: string }> {
  const s = await seedOf(bom);
  return "error" in s ? s : s.review;
}

/** Save: the map seeded again, refused when it differs from the one reviewed (`sig`) or the inputs moved since (`at`),
 *  or the BoM got a map meanwhile; then its lines go in after the Parts Map's last row. */
export async function savePartsMap(bom: string, at: number, sig: string, by: { id: number | null; name: string | null }): Promise<{ lines: number } | { stale: true } | { error: string }> {
  const s = await seedOf(bom);
  if ("error" in s) return s;
  if (s.at !== at || s.review.sig !== sig) return { stale: true };
  const rows = JSON.parse(sig) as Cell[][], key = s.review.bom.toLowerCase();
  const stale = await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(${TRACK_LOCK})`;
    const meta = await tx.trackMeta.findUnique({ where: { id: 1 }, select: { importedAt: true } });
    if (meta?.importedAt.getTime() !== at) return true;
    const have = await tx.trackRow.findMany({ where: { ...COUNTED, tab: "pmap", voidedAt: null }, select: { cells: true } });
    if (have.some((r) => String((r.cells as Cell[])[1] ?? "").trim().toLowerCase() === key)) return true;
    // every origin: a new row's rowNo comes after every stored one
    const last = await tx.trackRow.aggregate({ where: { tab: "pmap" }, _max: { rowNo: true } });
    const from = Math.max(APP_ROW0, (last._max.rowNo ?? 0) + 1), now = new Date(Math.max(Date.now(), at + 1));
    const made = await tx.trackRow.createManyAndReturn({ data: rows.map((cells, i) => ({ tab: "pmap", rowNo: from + i, cells, origin: "app", recordedBy: by.name, recordedAt: now, fromFile: FROM })), select: { id: true, rowNo: true } });
    const idAt = new Map(made.map((m) => [m.rowNo, m.id]));
    await tx.auditLog.createMany({ data: rows.map((cells, i) => ({ table: "TrackRow", rowId: String(idAt.get(from + i)), action: "insert", actorId: by.id, actorName: by.name, subject: `Parts map ${s.review.bom}`, after: { cells, file: FROM } })) });
    await tx.trackMeta.update({ where: { id: 1 }, data: { importedAt: now, rows: { increment: rows.length } } });
    return false;
  }, WRITE_TX);
  if (stale) return { stale: true };
  if (process.env.NEXT_RUNTIME) void warmTracking();
  return { lines: rows.length };
}
