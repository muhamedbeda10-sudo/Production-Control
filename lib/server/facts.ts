import "server-only";
import { logError } from "@/lib/server/errorLog";
import { prisma } from "@/lib/db";
import { isoOf, serialOf } from "@/lib/domain/dates";
import { ENG, type DeptPiece, type NoOrderUnits } from "@/lib/tracking/engine";
import type { Prisma } from "@prisma/client";
import { type DayFacts, type FactShiftWord, type ShiftFacts } from "@/lib/tracking/facts";
import type { FactHashes } from "@/lib/tracking/engineJobs";
import type { EngineTurn } from "@/lib/server/enginePool";
import { FACTS_EAGER_DAYS, factsSource, inputsStamp, warmAfterWrites } from "@/lib/server/tracking";

// The facts (#974, ADR 0119): each recorded day's engine run (whole day) flattened (lib/tracking/facts.ts) and stored, so
// a report over a period, a drill and a SQL query read the app's own numbers. A day is current when its FactDay `ver` is
// the inputs' stamp (TrackMeta.importedAt) and its engine is this one. After every write the days are built again in the
// background (newest first, one at a time, a pause between them: a run holds the server for about half a second; the
// same run fills the Dashboard's day figures, #976); a
// reader asking for a stale day builds it first, so a report never reads an old figure.

// The pass keeps the newest FACTS_EAGER_DAYS current (an older day is built when a reader asks for it) and fills the
// Dashboard's day figures from the same runs (#976): it starts soon after a write, so those are ready when it opens. The
// newest SHIFT_EAGER_DAYS also get their Day and Night facts anew each time (#1104: a run of each shift).
const QUIET_MS = 30_000, GAP_MS = 250, SHIFT_EAGER_DAYS = 7;

type FactsState = { timer: ReturnType<typeof setTimeout> | null; pass: Promise<void> | null; again: boolean; building: Map<string, Promise<boolean>>; /** The days (`shifts`: their Day and Night facts) read as they stood before the pass came to them, and how many of those it then changed. */ lent: Set<number>; lentShifts: Set<number>; epoch: number };
const G = globalThis as { __facts?: FactsState };
const F = (G.__facts ??= { timer: null, pass: null, again: false, building: new Map(), lent: new Set(), lentShifts: new Set(), epoch: 0 });

const dayDate = (rd: number) => new Date(`${isoOf(rd)}T00:00:00Z`);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** The inputs moved (or the server started): the facts are built again once the writes have been quiet for QUIET_MS. */
export function factsChanged(): void {
  if (F.timer) clearTimeout(F.timer);
  F.timer = setTimeout(() => { F.timer = null; void runPass(); }, QUIET_MS);
}

function runPass(): Promise<void> {
  if (F.pass) { F.again = true; return F.pass; }
  F.pass = pass().catch((e) => logError("facts: the pass stopped", e)).finally(() => {
    F.pass = null;
    if (F.again) { F.again = false; void runPass(); }
    else void warmAfterWrites(); // the rest of the background runs, once the facts are done
  });
  return F.pass;
}

type Source = NonNullable<Awaited<ReturnType<typeof factsSource>>>;

/** The days whose facts are current (ver = the stamp, this engine), and of those the days whose Day / Night facts are.
 *  `stand`: the days that are not, but that no change of the inputs since they were built can have reached (new papers
 *  move their own day on): read as they stand, never waited for (#1423). The one thing newer papers do move on an older
 *  day is where a piece that waits for its unit, or a paper that names only a BoM two orders share, is shown; the pass puts
 *  that right within the minute, and an Excel file waits for it (`factDaysExact`). Only a day the pass comes to stands. */
async function currentDays(src: Source): Promise<{ /** Which rows stand for a day: it moves when they are written again. */ rev: Map<number, string>; whole: Set<number>; shifts: Set<number>; stand: { whole: Set<number>; shifts: Set<number> } }> {
  const held = await prisma.factDay.findMany({ select: { day: true, ver: true, engineVer: true, shiftVer: true, createdAt: true } });
  const got = { rev: new Map<number, string>(), whole: new Set<number>(), shifts: new Set<number>(), stand: { whole: new Set<number>(), shifts: new Set<number>() } };
  const passed = new Set(src.days.slice(0, FACTS_EAGER_DAYS));
  for (const d of held) {
    if (d.engineVer !== ENG.VER) continue;
    const rd = serialOf(d.day.toISOString().slice(0, 10))!, ver = d.ver.getTime(), shiftVer = d.shiftVer?.getTime();
    const whole = ver === src.at, stands = (v: number) => passed.has(rd) && rd < src.movedSince(v);
    got.rev.set(rd, `${d.createdAt.getTime()}|${shiftVer ?? ""}`);
    if (whole) got.whole.add(rd); else if (stands(ver)) got.stand.whole.add(rd);
    if (shiftVer === undefined) continue;
    if (whole && shiftVer === src.at) got.shifts.add(rd); else if (stands(shiftVer) && stands(ver)) got.stand.shifts.add(rd);
  }
  return got;
}

/** How often the pass changed a day that was read before it came to it: what was worked out from such a day is worked
 *  out again (lib/server/perInputs.ts). */
export const factsEpoch = (): number => F.epoch;

/** Those of the days (ISO) whose facts of the shift ('' = Day + Night) are current: what may be drawn beside a page
 *  without a run of the engine for it. */
export async function daysAtHand(days: readonly string[], shift: FactShiftWord): Promise<string[]> {
  const src = await factsSource();
  if (!src) return [];
  const { whole, shifts } = await currentDays(src);
  return days.filter((d) => { const rd = serialOf(d); return rd !== null && (shift ? shifts : whole).has(rd); });
}

async function pass(): Promise<void> {
  const src = await factsSource();
  if (!src) return;
  const done = await currentDays(src);
  const older: number[] = [];
  for (const [i, rd] of src.days.slice(0, FACTS_EAGER_DAYS).entries()) {
    const whole = !done.whole.has(rd);
    let shifts = !done.shifts.has(rd) && i < SHIFT_EAGER_DAYS;
    if (!whole && done.shifts.has(rd)) continue;
    if ((await inputsStamp()) !== src.at) return; // a newer write: its own pass starts over once the writes settle
    // a day whose shift figures moved has its Day and Night facts anew with it
    if (whole) { shifts = (await buildDay(src, rd, "background")) || shifts; await sleep(GAP_MS); }
    if (shifts) { await buildShifts(src, rd, "background"); await sleep(GAP_MS); }
    else if (!done.stand.shifts.has(rd)) older.push(rd);
  }
  // an older day's Day and Night facts are kept too, after every day's own, and only once a change may have reached them:
  // a report over the month reads them all (#1423)
  for (const rd of older) {
    if ((await inputsStamp()) !== src.at) return;
    await buildShifts(src, rd, "background");
    await sleep(GAP_MS);
  }
  // a day no longer recorded (all its papers voided) keeps no facts
  const recorded = new Set(src.days.map((d) => isoOf(d)));
  const gone = (await prisma.factDay.findMany({ select: { day: true } })).map((d) => d.day).filter((d) => !recorded.has(d.toISOString().slice(0, 10)));
  if (gone.length) await prisma.$transaction([
    prisma.factStage.deleteMany({ where: { day: { in: gone } } }), prisma.factPart.deleteMany({ where: { day: { in: gone } } }),
    prisma.factPaper.deleteMany({ where: { day: { in: gone } } }),
    prisma.factShift.deleteMany({ where: { day: { in: gone } } }), prisma.factShiftStage.deleteMany({ where: { day: { in: gone } } }),
    prisma.factDept.deleteMany({ where: { day: { in: gone } } }), prisma.factMachine.deleteMany({ where: { day: { in: gone } } }),
    prisma.factRecord.deleteMany({ where: { day: { in: gone } } }), prisma.factAttendance.deleteMany({ where: { day: { in: gone } } }),
    prisma.factDay.deleteMany({ where: { day: { in: gone } } }),
  ]);
}

/** Builds one day's facts and replaces its rows (one at a time per day and stamp): whether its shift figures moved, so
 *  that its Day and Night facts wait for a build of their own. */
function buildDay(src: Source, rd: number, turn: EngineTurn = "page"): Promise<boolean> {
  const k = `${src.at}|${rd}`;
  let got = F.building.get(k);
  if (!got) {
    got = (async () => {
      const t0 = Date.now();
      const { facts, hashes } = await src.facts(rd, turn);
      return save(rd, facts, hashes, src.at, Date.now() - t0);
    })().finally(() => F.building.delete(k));
    F.building.set(k, got);
  }
  return got;
}

const hashesKept = (kept: string | null | undefined): FactHashes => { try { return JSON.parse(kept ?? "{}") as FactHashes; } catch { return {}; } }; // one fingerprint of the whole day, from before #1423
const OF_SHIFT = (table: string) => table.startsWith("day.");
const WAIT = { timeout: 60_000, maxWait: 30_000 };

async function save(rd: number, f: DayFacts, hashes: FactHashes, at: number, ms: number): Promise<boolean> {
  const day = dayDate(rd), ver = new Date(at);
  const moved = await prisma.$transaction(async (tx) => {
    // the day's row is locked: two builds of one day never interleave, and an older stamp never replaces a newer one
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(974, ${rd}::int)`;
    const had = await tx.factDay.findUnique({ where: { day }, select: { ver: true, engineVer: true, hash: true, shiftVer: true, shiftHash: true } });
    if (had && had.ver.getTime() > at) return null;
    const same = had?.engineVer === ENG.VER, was = same ? hashesKept(had.hash) : {}, moved = Object.keys(hashes).filter((k) => was[k] !== hashes[k]);
    // only the tables that moved are written: a write leaves most of an older day as it was
    if (moved.includes("stages")) { await tx.factStage.deleteMany({ where: { day } }); await tx.factStage.createMany({ data: f.stages.map((s) => ({ day, ...s })) }); }
    if (moved.includes("parts")) { await tx.factPart.deleteMany({ where: { day } }); await tx.factPart.createMany({ data: f.parts.map((p) => ({ day, ...p })) }); }
    if (moved.includes("papers")) { await tx.factPaper.deleteMany({ where: { day } }); await tx.factPaper.createMany({ data: f.papers.map((p) => ({ day, ...p })) }); }
    await saveShift(tx, day, f.whole, (table) => moved.includes(`day.${table}`));
    // the Day / Night facts stand till their own build: not those of another engine, nor beside a whole day that moved
    const shiftVer = same && !moved.some(OF_SHIFT) ? had.shiftVer : null;
    const built = { ver, engineVer: ENG.VER, hash: JSON.stringify(hashes), shiftVer, shiftHash: same ? had.shiftHash : null, ms, rows: f.stages.length + f.parts.length + f.papers.length + rowsOf(f.whole) };
    await tx.factDay.upsert({ where: { day }, create: { day, ...built }, update: { ...built, ...(moved.length ? { createdAt: new Date() } : {}) } });
    return moved;
  }, WAIT);
  // after the rows stand: a page that read the day before them asks again
  if (!moved) return false; // a newer build stands
  if (F.lent.delete(rd) && moved.length) F.epoch++;
  return moved.some(OF_SHIFT);
}

type Tx = Parameters<Parameters<typeof prisma.$transaction>[0]>[0];
type ShiftTable = Exclude<keyof ShiftFacts, "shift">;

const rowsOf = (f: ShiftFacts) => 1 + f.stages.length + f.depts.length + f.machines.length + f.records.length + f.attendance.length;

/** Replaces the tables asked of a day's shift (in the caller's transaction). */
async function saveShift(tx: Tx, day: Date, f: ShiftFacts, moved: (table: ShiftTable) => boolean): Promise<void> {
  const at = { day, shift: f.shift }, all = { where: at };
  if (moved("summary")) { await tx.factShift.deleteMany(all); await tx.factShift.create({ data: { ...at, ...f.summary } }); }
  if (moved("stages")) { await tx.factShiftStage.deleteMany(all); await tx.factShiftStage.createMany({ data: f.stages.map((x) => ({ ...at, ...x })) }); }
  if (moved("depts")) { await tx.factDept.deleteMany(all); await tx.factDept.createMany({ data: f.depts.map((x) => ({ ...at, ...x, loose: x.loose as unknown as Prisma.InputJsonValue, noOrder: x.noOrder as unknown as Prisma.InputJsonValue })) }); }
  if (moved("machines")) { await tx.factMachine.deleteMany(all); await tx.factMachine.createMany({ data: f.machines.map((x) => ({ ...at, ...x })) }); }
  if (moved("records")) { await tx.factRecord.deleteMany(all); await tx.factRecord.createMany({ data: f.records.map((x) => ({ ...at, ...x })) }); }
  if (moved("attendance")) { await tx.factAttendance.deleteMany(all); await tx.factAttendance.createMany({ data: f.attendance.map((x) => ({ ...at, ...x })) }); }
}

/** Builds one day's Day and Night facts (a run of each shift), once its whole-day facts are of the same stamp. */
function buildShifts(src: Source, rd: number, turn: EngineTurn = "page"): Promise<boolean> {
  const k = `${src.at}|${rd}|shifts`;
  let got = F.building.get(k);
  if (!got) {
    got = (async () => {
      const { shifts: all, hashes } = await src.shifts(rd, turn), day = dayDate(rd);
      const moved = await prisma.$transaction(async (tx) => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(974, ${rd}::int)`;
        const had = await tx.factDay.findUnique({ where: { day }, select: { ver: true, shiftHash: true } });
        if (!had || had.ver.getTime() !== src.at) return false; // the day's facts moved on (or are not built): its next build makes them
        const was = hashesKept(had.shiftHash) as Record<string, string | FactHashes>;
        let any = false;
        for (const [i, f] of all.entries()) {
          const kept = was[f.shift], now = hashes[i];
          await saveShift(tx, day, f, (table) => { const moved = typeof kept !== "object" || kept[table] !== now[table]; any ||= moved; return moved; });
        }
        await tx.factDay.update({ where: { day }, data: { shiftVer: new Date(src.at), shiftHash: JSON.stringify(Object.fromEntries(all.map((f, i) => [f.shift, hashes[i]]))) } });
        return any;
      }, WAIT);
      if (F.lentShifts.delete(rd) && moved) F.epoch++;
      return moved;
    })().finally(() => F.building.delete(k));
    F.building.set(k, got);
  }
  return got;
}

/** Two days at a time: as many as the engine's threads take side by side on the server. */
async function eachOf(days: number[], build: (rd: number) => Promise<unknown>): Promise<void> {
  const rest = [...days], one = async () => { for (let rd = rest.shift(); rd !== undefined; rd = rest.shift()) await build(rd); };
  await Promise.all([one(), one()]);
}

const within = (src: Source, from: string, to: string) => src.days.filter((d) => { const iso = isoOf(d); return iso >= from && iso <= to; });
const missing = (days: number[], ...ready: Set<number>[]) => days.filter((rd) => !ready.some((r) => r.has(rd)));

/** The recorded days of a period (ISO days), each readable: a day a change may have reached is built first, one it
 *  cannot have reached is lent as it stands till the pass comes to it. */
async function freshDays(from: string, to: string, turn: EngineTurn = "page"): Promise<Date[]> {
  const src = await factsSource();
  if (!src) return [];
  const want = within(src, from, to), { whole, stand } = await currentDays(src), wait = missing(want, whole, stand.whole);
  for (const rd of want) if (stand.whole.has(rd)) F.lent.add(rd); // before the rows are read
  await eachOf(wait, (rd) => buildDay(src, rd, turn));
  return want.map(dayDate);
}

/** The stored days of a period can be read as they stand once this ended. */
export async function factDaysBuilt(from: string, to: string, turn?: EngineTurn): Promise<void> { await freshDays(from, to, turn); }

/** Those of the days that are recorded are of the inputs in force, to the last paper's place, with their Day and Night
 *  facts when asked: what an Excel file is written from. */
export async function factDaysExact(days: ReadonlySet<string>, shifts: boolean): Promise<void> {
  const src = await factsSource();
  if (!src) return;
  const want = src.days.filter((rd) => days.has(isoOf(rd))), done = await currentDays(src);
  await eachOf(missing(want, shifts ? done.shifts : done.whole), async (rd) => {
    if (!done.whole.has(rd)) await buildDay(src, rd);
    if (shifts) await buildShifts(src, rd);
  });
}

/** The same with the Day and Night facts of each day, that an older day has only once somebody asked for them. */
export async function factShiftsBuilt(from: string, to: string): Promise<void> {
  const days = await freshDays(from, to), src = await factsSource();
  if (!days.length || !src) return;
  const { whole, shifts, stand } = await currentDays(src);
  const want = within(src, from, to);
  for (const rd of want) if (!shifts.has(rd) && stand.shifts.has(rd)) F.lentShifts.add(rd);
  await eachOf(missing(want, shifts, stand.shifts), async (rd) => { if (!whole.has(rd)) await buildDay(src, rd); await buildShifts(src, rd); });
}

const PERIOD = (days: Date[]) => ({ where: { day: { in: days } }, orderBy: [{ day: "asc" as const }, { id: "asc" as const }] });

/** A period's facts, oldest day first (the report sources factStages / factParts / factPapers). */
export async function factStageRows(from: string, to: string) {
  const days = await freshDays(from, to);
  return days.length ? prisma.factStage.findMany({ ...PERIOD(days), omit: { id: true, orderKey: true, createdAt: true } }) : [];
}
export async function factPartRows(from: string, to: string) {
  const days = await freshDays(from, to);
  return days.length ? prisma.factPart.findMany({ ...PERIOD(days), omit: { id: true, orderKey: true, createdAt: true } }) : [];
}
export async function factPaperRows(from: string, to: string) {
  const days = await freshDays(from, to);
  return days.length ? prisma.factPaper.findMany({ ...PERIOD(days), omit: { id: true, logRow: true, createdAt: true } }) : [];
}

/** The stage facts of a period as the component flow reads them (#1109): one row per MO x component x stage a day,
 *  with the order's key and what the day made. A page shows them once they are ready: their runs give way to a page's. */
export async function factStageFlow(from: string, to: string) {
  const days = await freshDays(from, to, "later");
  return days.length ? prisma.factStage.findMany({
    where: { day: { in: days } }, orderBy: [{ day: "asc" }, { id: "asc" }],
    select: { day: true, line: true, orderKey: true, mo: true, status: true, planned: true, component: true, stage: true, plan: true, done: true, madeDay: true, madeNight: true },
  }) : [];
}

/** The units one recorded day took through each stage, by order, component and BoM (the day's production as a tree, #1398). */
export async function factMadeOn(day: string) {
  const [d] = await freshDays(day, day);
  return d ? prisma.factStage.findMany({ where: { day: d, OR: [{ madeDay: { gt: 0 } }, { madeNight: { gt: 0 } }] }, orderBy: { id: "asc" }, select: { line: true, mo: true, fg: true, bom: true, component: true, stage: true, madeDay: true, madeNight: true } }) : [];
}

/** The stored rows (rowNo) behind a figure's records, which name them by their row of the sheet-shaped Log, two past
 *  their place in the run a paper keeps (ADR 0145). */
export async function factRowNos(day: string, sheetRows: readonly number[]): Promise<number[]> {
  const rows = sheetRows.length ? await prisma.factPaper.findMany({ where: { day: new Date(`${day}T00:00:00Z`), logRow: { in: [...new Set(sheetRows)].map((r) => r - 2) }, rowNo: { not: null } }, select: { rowNo: true } }) : [];
  return [...new Set(rows.map((r) => r.rowNo!))];
}

/** One order's stages as each recorded day of a period left them (the side panel's days, ADR 0145). */
export async function factStagesOf(mo: string, from: string, to: string) {
  const days = await freshDays(from, to, "later");
  return days.length ? prisma.factStage.findMany({ where: { mo: { equals: mo, mode: "insensitive" }, day: { in: days } }, orderBy: [{ day: "asc" }, { id: "asc" }], select: { day: true, component: true, stage: true, plan: true, done: true } }) : [];
}

/** Every order's stages as the newest recorded day leaves them (what moved since a person's last look, ADR 0145). */
export async function factStagesNow(lines: readonly string[]) {
  const src = await factsSource(), newest = src?.days[0]; // newest first
  if (newest === undefined || !lines.length) return [];
  const days = await freshDays(isoOf(newest), isoOf(newest), "later");
  return prisma.factStage.findMany({ where: { day: { in: days }, line: { in: [...lines] } }, orderBy: { id: "asc" }, select: { mo: true, component: true, stage: true, done: true } });
}

/** Each order as every recorded day of a period left it, once a day: its status (the Plans page's late orders by day,
 *  #1325). The page shows them once they are ready: their runs give way to a page's. */
export async function factOrderDays(from: string, to: string) {
  const days = await freshDays(from, to, "later");
  return days.length ? prisma.factStage.groupBy({ by: ["day", "line", "mo", "status"], where: { day: { in: days } } }) : [];
}

/** The units done to date of each order as every recorded day of a period left it, once a day (the days of a type, #1355). */
export async function factOrderDone(from: string, to: string) {
  const days = await freshDays(from, to, "later");
  return days.length ? prisma.factStage.groupBy({ by: ["day", "line", "orderKey", "mo", "orderDone"], where: { day: { in: days } } }) : [];
}

/** The Daily Report's cells of every recorded day of a period, both shifts: what the card of a department draws (#1355). */
export async function factDeptDays(from: string, to: string) {
  const days = await freshDays(from, to, "later");
  return days.length ? prisma.factDept.findMany({ where: { day: { in: days }, shift: "" }, orderBy: [{ day: "asc" }, { id: "asc" }], select: { day: true, group: true, dept: true, stage: true, component: true, label: true, units: true, pieces: true, target: true, achieved: true } }) : [];
}

/** What a day's rows were read as, kept a minute and shared by who asks meanwhile: the sources of one report, and an Excel
 *  file's shifts, read the same day again and again (#1423). Nobody changes what it gives. */
const KEEP_MS = 60_000, KEEP_READS = 40;
const reads = new Map<string, Promise<unknown>>();
function readOnce<T>(key: string, make: () => Promise<T>): Promise<T> {
  const had = reads.get(key) as Promise<T> | undefined;
  if (had) return had;
  const got = make(), drop = () => { if (reads.get(key) === got) reads.delete(key); };
  reads.set(key, got);
  got.then(() => setTimeout(drop, KEEP_MS).unref(), drop);
  if (reads.size > KEEP_READS) reads.delete(reads.keys().next().value as string);
  return got;
}

/** A recorded day's MO facts (stages and parts, with their order key) in the run's order, current; null when the day is
 *  not recorded. What the Plan Tracker's sources of one day read (#1104). */
export async function dayFacts(day: string) {
  const [d] = await freshDays(day, day), src = await factsSource(), rd = serialOf(day);
  if (!d || !src || rd === null) return null;
  return readOnce(`${day}|orders|${(await currentDays(src)).rev.get(rd)}`, async () => {
    const one = { where: { day: d }, orderBy: { id: "asc" as const }, omit: { id: true, day: true, createdAt: true } };
    const [stages, parts] = await Promise.all([prisma.factStage.findMany(one), prisma.factPart.findMany(one)]);
    return { stages, parts };
  });
}

/** A recorded day's facts of a shift (#1104: '' = Day + Night), current (built first when stale); null when the day is
 *  not recorded. What the Daily Report, Machine Logs, their records, the attendance and the day block read. */
export async function shiftFacts(day: string, shift: FactShiftWord) {
  const rd = serialOf(day);
  if (rd === null) return null;
  // a write landing meanwhile moves the stamp: the day is made current again with the newer inputs (twice at most)
  for (let tries = 0; tries < 3; tries++) {
    const src = await factsSource();
    if (!src || !src.days.includes(rd)) return null;
    const ready = (d: Awaited<ReturnType<typeof currentDays>>) => (shift ? d.shifts.has(rd) || d.stand.shifts.has(rd) : d.whole.has(rd) || d.stand.whole.has(rd));
    let now = await currentDays(src);
    if (!ready(now)) {
      if (!now.whole.has(rd)) await buildDay(src, rd);
      if (shift) await buildShifts(src, rd);
      now = await currentDays(src);
      if (!ready(now)) continue;
    } else if (shift) { if (!now.shifts.has(rd)) F.lentShifts.add(rd); } else if (!now.whole.has(rd)) F.lent.add(rd);
    return readOnce(`${day}|${shift}|${now.rev.get(rd)}`, () => shiftRows(rd, shift));
  }
  return null;
}

async function shiftRows(rd: number, shift: FactShiftWord) {
  const one = { where: { day: dayDate(rd), shift }, orderBy: { id: "asc" as const }, omit: { id: true, day: true, shift: true, createdAt: true } };
  // one read of the six (a rebuild of the day replaces them in one transaction)
  const [summary, stages, depts, machines, records, attendance] = await prisma.$transaction([
    prisma.factShift.findFirst(one), prisma.factShiftStage.findMany(one), prisma.factDept.findMany(one),
    prisma.factMachine.findMany(one), prisma.factRecord.findMany(one), prisma.factAttendance.findMany(one),
  ], { isolationLevel: "RepeatableRead" });
  return summary ? { summary, stages, depts: depts.map((d) => ({ ...d, loose: (Array.isArray(d.loose) ? d.loose : []) as unknown as DeptPiece[], noOrder: (Array.isArray(d.noOrder) ? d.noOrder : []) as unknown as NoOrderUnits[] })), machines, records, attendance } : null;
}
