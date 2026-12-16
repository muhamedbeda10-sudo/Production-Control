import "server-only";
import { prisma } from "@/lib/db";
import { isoOf, serialOf } from "@/lib/domain/dates";
import { ENG } from "@/lib/tracking/engine";
import { factsOf, type DayFacts } from "@/lib/tracking/facts";
import { FACTS_EAGER_DAYS, factsSource, inputsStamp } from "@/lib/server/tracking";

// The facts (#974, ADR 0119): each recorded day's engine run (whole day) flattened (lib/tracking/facts.ts) and stored, so
// a report over a period, a drill and a SQL query read the app's own numbers. A day is current when its FactDay `ver` is
// the inputs' stamp (TrackMeta.importedAt) and its engine is this one. After every write the days are built again in the
// background (newest first, one at a time, a pause between them: a run holds the server for about half a second; the
// same run fills the Dashboard's day figures, #976); a
// reader asking for a stale day builds it first, so a report never reads an old figure.

// The pass keeps the newest FACTS_EAGER_DAYS current (an older day is built when a reader asks for it) and fills the
// Dashboard's day figures from the same runs (#976): it starts soon after a write, so those are ready when it opens.
const SETTLE_MS = 2_000, GAP_MS = 250;

type FactsState = { timer: ReturnType<typeof setTimeout> | null; pass: Promise<void> | null; again: boolean; building: Map<string, Promise<void>> };
const G = globalThis as { __facts?: FactsState };
const F = (G.__facts ??= { timer: null, pass: null, again: false, building: new Map() });

const dayDate = (rd: number) => new Date(`${isoOf(rd)}T00:00:00Z`);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** The inputs moved (or the server started): the facts are built again once the writes settle. */
export function factsChanged(): void {
  if (F.timer) clearTimeout(F.timer);
  F.timer = setTimeout(() => { F.timer = null; void runPass(); }, SETTLE_MS);
}

function runPass(): Promise<void> {
  if (F.pass) { F.again = true; return F.pass; }
  F.pass = pass().catch((e) => console.error("facts: the pass stopped", e)).finally(() => {
    F.pass = null;
    if (F.again) { F.again = false; void runPass(); }
  });
  return F.pass;
}

/** The days whose facts are current (ver = the stamp, this engine). */
async function currentDays(at: number): Promise<Set<number>> {
  const held = await prisma.factDay.findMany({ select: { day: true, ver: true, engineVer: true } });
  return new Set(held.filter((d) => d.ver.getTime() === at && d.engineVer === ENG.VER).map((d) => serialOf(d.day.toISOString().slice(0, 10))!));
}

async function pass(): Promise<void> {
  const src = await factsSource();
  if (!src) return;
  const done = await currentDays(src.at);
  for (const rd of src.days.slice(0, FACTS_EAGER_DAYS)) {
    if (done.has(rd)) continue;
    if ((await inputsStamp()) !== src.at) return; // a newer write: its own pass starts over once the writes settle
    await buildDay(src, rd);
    await sleep(GAP_MS);
  }
  // a day no longer recorded (all its papers voided) keeps no facts
  const recorded = new Set(src.days.map((d) => isoOf(d)));
  const gone = (await prisma.factDay.findMany({ select: { day: true } })).map((d) => d.day).filter((d) => !recorded.has(d.toISOString().slice(0, 10)));
  if (gone.length) await prisma.$transaction([
    prisma.factStage.deleteMany({ where: { day: { in: gone } } }), prisma.factPart.deleteMany({ where: { day: { in: gone } } }),
    prisma.factPaper.deleteMany({ where: { day: { in: gone } } }), prisma.factDay.deleteMany({ where: { day: { in: gone } } }),
  ]);
}

type Source = NonNullable<Awaited<ReturnType<typeof factsSource>>>;

/** Builds one day's facts and replaces its rows (one at a time per day and stamp). */
function buildDay(src: Source, rd: number): Promise<void> {
  const k = `${src.at}|${rd}`;
  let got = F.building.get(k);
  if (!got) {
    got = (async () => {
      const t0 = Date.now();
      const f = factsOf(await src.run(rd), src.log, rd, src.rowNos);
      await save(rd, f, src.at, Date.now() - t0);
    })().finally(() => F.building.delete(k));
    F.building.set(k, got);
  }
  return got;
}

async function save(rd: number, f: DayFacts, at: number, ms: number): Promise<void> {
  const day = dayDate(rd), ver = new Date(at);
  await prisma.$transaction(async (tx) => {
    // the day's row is locked: two builds of one day never interleave, and an older stamp never replaces a newer one
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(974, ${rd}::int)`;
    const had = await tx.factDay.findUnique({ where: { day }, select: { ver: true } });
    if (had && had.ver.getTime() > at) return;
    await tx.factStage.deleteMany({ where: { day } });
    await tx.factPart.deleteMany({ where: { day } });
    await tx.factPaper.deleteMany({ where: { day } });
    await tx.factStage.createMany({ data: f.stages.map((s) => ({ day, ...s })) });
    await tx.factPart.createMany({ data: f.parts.map((p) => ({ day, ...p })) });
    await tx.factPaper.createMany({ data: f.papers.map((p) => ({ day, ...p })) });
    const rows = f.stages.length + f.parts.length + f.papers.length;
    await tx.factDay.upsert({ where: { day }, create: { day, ver, engineVer: ENG.VER, ms, rows }, update: { ver, engineVer: ENG.VER, ms, rows, createdAt: new Date() } });
  }, { timeout: 60_000, maxWait: 30_000 });
}

/** Makes the recorded days of a period current (building the stale ones), and gives them (ISO days). */
async function freshDays(from: string, to: string): Promise<Date[]> {
  const src = await factsSource();
  if (!src) return [];
  const want = src.days.filter((d) => { const iso = isoOf(d); return iso >= from && iso <= to; });
  const done = await currentDays(src.at);
  for (const rd of want) if (!done.has(rd)) await buildDay(src, rd);
  return want.map(dayDate);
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
 *  with the order's key and what the day made. */
export async function factStageFlow(from: string, to: string) {
  const days = await freshDays(from, to);
  return days.length ? prisma.factStage.findMany({
    where: { day: { in: days } }, orderBy: [{ day: "asc" }, { id: "asc" }],
    select: { day: true, line: true, orderKey: true, mo: true, status: true, planned: true, component: true, stage: true, plan: true, done: true, madeDay: true, madeNight: true },
  }) : [];
}
