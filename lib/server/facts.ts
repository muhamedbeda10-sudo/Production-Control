import "server-only";
import type { LogCheck } from "@/lib/tracking/engine/result";
import { logError } from "@/lib/server/errorLog";
import { prisma } from "@/lib/db";
import { isoOf, serialOf } from "@/lib/domain/dates";
import { ENG, type DeptPiece, type NoOrderUnits } from "@/lib/tracking/engine";
import type { Prisma } from "@prisma/client";
import { type DayFacts, type FactShiftWord, type ShiftFacts } from "@/lib/tracking/facts";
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
// newest SHIFT_EAGER_DAYS also get their Day and Night facts (#1104: a run of each shift); an older day's when asked.
const QUIET_MS = 30_000, GAP_MS = 250, SHIFT_EAGER_DAYS = 7;

type FactsState = { timer: ReturnType<typeof setTimeout> | null; pass: Promise<void> | null; again: boolean; building: Map<string, Promise<void>> };
const G = globalThis as { __facts?: FactsState };
const F = (G.__facts ??= { timer: null, pass: null, again: false, building: new Map() });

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

/** The days whose facts are current (ver = the stamp, this engine), and of those the days whose Day / Night facts are. */
async function currentDays(at: number): Promise<{ whole: Set<number>; shifts: Set<number> }> {
  const held = await prisma.factDay.findMany({ select: { day: true, ver: true, engineVer: true, shiftVer: true } });
  const cur = held.filter((d) => d.ver.getTime() === at && d.engineVer === ENG.VER);
  const serial = (d: { day: Date }) => serialOf(d.day.toISOString().slice(0, 10))!;
  return { whole: new Set(cur.map(serial)), shifts: new Set(cur.filter((d) => d.shiftVer?.getTime() === at).map(serial)) };
}

/** Those of the days (ISO) whose facts of the shift ('' = Day + Night) are current: what may be drawn beside a page
 *  without a run of the engine for it. */
export async function daysAtHand(days: readonly string[], shift: FactShiftWord): Promise<string[]> {
  const src = await factsSource();
  if (!src) return [];
  const { whole, shifts } = await currentDays(src.at);
  return days.filter((d) => { const rd = serialOf(d); return rd !== null && (shift ? shifts : whole).has(rd); });
}

async function pass(): Promise<void> {
  const src = await factsSource();
  if (!src) return;
  const done = await currentDays(src.at);
  for (const [i, rd] of src.days.slice(0, FACTS_EAGER_DAYS).entries()) {
    const whole = !done.whole.has(rd), shifts = i < SHIFT_EAGER_DAYS && !done.shifts.has(rd);
    if (!whole && !shifts) continue;
    if ((await inputsStamp()) !== src.at) return; // a newer write: its own pass starts over once the writes settle
    if (whole) { await buildDay(src, rd, "background"); await sleep(GAP_MS); }
    if (shifts) { await buildShifts(src, rd, "background"); await sleep(GAP_MS); }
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

type Source = NonNullable<Awaited<ReturnType<typeof factsSource>>>;

/** Builds one day's facts and replaces its rows (one at a time per day and stamp). */
function buildDay(src: Source, rd: number, turn: EngineTurn = "page"): Promise<void> {
  const k = `${src.at}|${rd}`;
  let got = F.building.get(k);
  if (!got) {
    got = (async () => {
      const t0 = Date.now();
      const { facts, hash } = await src.facts(rd, turn);
      await save(rd, facts, hash, src.at, Date.now() - t0);
    })().finally(() => F.building.delete(k));
    F.building.set(k, got);
  }
  return got;
}

async function save(rd: number, f: DayFacts, hash: string, at: number, ms: number): Promise<void> {
  const day = dayDate(rd), ver = new Date(at);
  await prisma.$transaction(async (tx) => {
    // the day's row is locked: two builds of one day never interleave, and an older stamp never replaces a newer one
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(974, ${rd}::int)`;
    const had = await tx.factDay.findUnique({ where: { day }, select: { ver: true, engineVer: true, hash: true } });
    if (had && had.ver.getTime() > at) return;
    // the Day / Night facts are built again either way (their own hash keeps their rows when they did not move)
    if (had?.hash === hash && had.engineVer === ENG.VER) { await tx.factDay.update({ where: { day }, data: { ver, shiftVer: null, ms } }); return; }
    await tx.factStage.deleteMany({ where: { day } });
    await tx.factPart.deleteMany({ where: { day } });
    await tx.factPaper.deleteMany({ where: { day } });
    await tx.factStage.createMany({ data: f.stages.map((s) => ({ day, ...s })) });
    await tx.factPart.createMany({ data: f.parts.map((p) => ({ day, ...p })) });
    await tx.factPaper.createMany({ data: f.papers.map((p) => ({ day, ...p })) });
    const rows = f.stages.length + f.parts.length + f.papers.length + await saveShifts(tx, day, [f.whole]);
    const built = { ver, engineVer: ENG.VER, hash, shiftHash: null, ms, rows };
    await tx.factDay.upsert({ where: { day }, create: { day, ...built }, update: { ...built, shiftVer: null, createdAt: new Date() } });
  }, { timeout: 60_000, maxWait: 30_000 });
}

type Tx = Parameters<Parameters<typeof prisma.$transaction>[0]>[0];

/** Replaces the shifts' facts of a day (in the caller's transaction); gives the rows written. */
async function saveShifts(tx: Tx, day: Date, all: ShiftFacts[]): Promise<number> {
  const where = { day, shift: { in: all.map((f) => f.shift) } };
  await tx.factShift.deleteMany({ where }); await tx.factShiftStage.deleteMany({ where }); await tx.factDept.deleteMany({ where });
  await tx.factMachine.deleteMany({ where }); await tx.factRecord.deleteMany({ where }); await tx.factAttendance.deleteMany({ where });
  let rows = 0;
  for (const f of all) {
    const at = { day, shift: f.shift };
    await tx.factShift.create({ data: { ...at, ...f.summary } });
    await tx.factShiftStage.createMany({ data: f.stages.map((x) => ({ ...at, ...x })) });
    await tx.factDept.createMany({ data: f.depts.map((x) => ({ ...at, ...x, loose: x.loose as unknown as Prisma.InputJsonValue, noOrder: x.noOrder as unknown as Prisma.InputJsonValue })) });
    await tx.factMachine.createMany({ data: f.machines.map((x) => ({ ...at, ...x })) });
    await tx.factRecord.createMany({ data: f.records.map((x) => ({ ...at, ...x })) });
    await tx.factAttendance.createMany({ data: f.attendance.map((x) => ({ ...at, ...x })) });
    rows += 1 + f.stages.length + f.depts.length + f.machines.length + f.records.length + f.attendance.length;
  }
  return rows;
}

/** Builds one day's Day and Night facts (a run of each shift), once its whole-day facts are of the same stamp. */
function buildShifts(src: Source, rd: number, turn: EngineTurn = "page"): Promise<void> {
  const k = `${src.at}|${rd}|shifts`;
  let got = F.building.get(k);
  if (!got) {
    got = (async () => {
      const { shifts: all, hash: shiftHash } = await src.shifts(rd, turn), day = dayDate(rd);
      await prisma.$transaction(async (tx) => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(974, ${rd}::int)`;
        const had = await tx.factDay.findUnique({ where: { day }, select: { ver: true, shiftHash: true } });
        if (!had || had.ver.getTime() !== src.at) return; // the day's facts moved on (or are not built): its next build makes them
        if (had.shiftHash === shiftHash) { await tx.factDay.update({ where: { day }, data: { shiftVer: new Date(src.at) } }); return; }
        const rows = await saveShifts(tx, day, all);
        await tx.factDay.update({ where: { day }, data: { shiftVer: new Date(src.at), shiftHash, rows: { increment: rows } } });
      }, { timeout: 60_000, maxWait: 30_000 });
    })().finally(() => F.building.delete(k));
    F.building.set(k, got);
  }
  return got;
}

/** Two days at a time: as many as the engine's threads take side by side on the server. */
async function eachOf(days: number[], build: (rd: number) => Promise<void>): Promise<void> {
  const rest = [...days], one = async () => { for (let rd = rest.shift(); rd !== undefined; rd = rest.shift()) await build(rd); };
  await Promise.all([one(), one()]);
}

/** Makes the recorded days of a period current (building the stale ones), and gives them (ISO days). */
async function freshDays(from: string, to: string, turn: EngineTurn = "page"): Promise<Date[]> {
  const src = await factsSource();
  if (!src) return [];
  const want = src.days.filter((d) => { const iso = isoOf(d); return iso >= from && iso <= to; });
  const done = await currentDays(src.at);
  await eachOf(want.filter((rd) => !done.whole.has(rd)), (rd) => buildDay(src, rd, turn));
  return want.map(dayDate);
}

/** The stored days of a period are of the inputs in force once this ended. */
export async function factDaysBuilt(from: string, to: string): Promise<void> { await freshDays(from, to); }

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

type Verdict = Pick<LogCheck, "check" | "placed" | "placements">;
/** Where the engine put each row recorded on a day, as that day's own run had it, by the row's id; units several rows made together count too. */
export async function factVerdictsOn(day: string): Promise<Map<number, Verdict>> {
  const [d] = await freshDays(day, day), out = new Map<number, Verdict>();
  const rows = d ? await prisma.factPaper.findMany({ where: { day: d, rowNo: { not: null } }, orderBy: { id: "asc" }, select: { rowNo: true, check: true, placed: true, mo: true, units: true, unitsWith: true } }) : [];
  // every origin: only which row of the Log a verdict is of; the verdicts are the engine's, over what it counts
  const ids = new Map((rows.length ? await prisma.trackRow.findMany({ where: { tab: "log", rowNo: { in: rows.map((r) => r.rowNo!) } }, select: { id: true, rowNo: true } }) : []).map((r) => [r.rowNo, r.id]));
  for (const r of rows) {
    const id = ids.get(r.rowNo!);
    if (id === undefined) continue;
    const v = out.get(id) ?? { check: r.check, placed: r.placed, placements: [] };
    out.set(id, r.mo ? { ...v, placements: [...v.placements, { mo: r.mo, mos: r.mo.split(/\s*\+\s*/), units: r.units ?? r.unitsWith }] } : v);
  }
  return out;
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
  const src = await factsSource(), newest = src?.days.at(-1);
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

/** A recorded day's MO facts (stages and parts, with their order key) in the run's order, current; null when the day is
 *  not recorded. What the Plan Tracker's sources of one day read (#1104). */
export async function dayFacts(day: string) {
  const [d] = await freshDays(day, day);
  if (!d) return null;
  const one = { where: { day: d }, orderBy: { id: "asc" as const }, omit: { id: true, day: true, createdAt: true } };
  const [stages, parts] = await Promise.all([prisma.factStage.findMany(one), prisma.factPart.findMany(one)]);
  return { stages, parts };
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
    let done = await currentDays(src.at);
    if (!done.whole.has(rd)) await buildDay(src, rd);
    if (shift && !done.shifts.has(rd)) await buildShifts(src, rd);
    done = await currentDays(src.at);
    if (!done.whole.has(rd) || (shift && !done.shifts.has(rd))) continue;
    const one = { where: { day: dayDate(rd), shift }, orderBy: { id: "asc" as const }, omit: { id: true, day: true, shift: true, createdAt: true } };
    // one read of the six (a rebuild of the day replaces them in one transaction)
    const [summary, stages, depts, machines, records, attendance] = await prisma.$transaction([
      prisma.factShift.findFirst(one), prisma.factShiftStage.findMany(one), prisma.factDept.findMany(one),
      prisma.factMachine.findMany(one), prisma.factRecord.findMany(one), prisma.factAttendance.findMany(one),
    ], { isolationLevel: "RepeatableRead" });
    return summary ? { summary, stages, depts: depts.map((d) => ({ ...d, loose: (Array.isArray(d.loose) ? d.loose : []) as unknown as DeptPiece[], noOrder: (Array.isArray(d.noOrder) ? d.noOrder : []) as unknown as NoOrderUnits[] })), machines, records, attendance } : null;
  }
  return null;
}
