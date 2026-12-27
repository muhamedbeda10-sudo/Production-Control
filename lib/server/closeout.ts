import "server-only";
import { prisma } from "@/lib/db";
import { factoryDayISO, factoryDayStart, factoryToday, parseISODate, toISODate, serialOf } from "@/lib/domain/dates";
import { UserError } from "@/lib/server/errors";
import { addDaysISO } from "@/lib/domain/dateSlicer";
import { buildClosedDashboard, closedDayOf, previousPeriod, type ClosedBasis, type ClosedDashboardData, type ClosedPeriod } from "@/lib/domain/closeoutStats";
import { STATUS_TONE_WORDS, blockedItem, bomOfFgCode, isCancelledStatus, isDoneStatus, closeoutRowBom, closeoutRowBomLabel, statusTone, waitsOnSomeone, type CloseoutEntryView, type CloseoutNoteView, type CloseoutRowBom, type CloseoutScope } from "@/lib/domain/closeout";
import { isItem } from "@/lib/domain/constants";
import { MIRROR_STATUS, mirrorFgCode, sameProduct } from "@/lib/domain/closeoutMirror";
import { engineOrders, engineTracker, engineTrackerRecordedBefore } from "@/lib/server/tracking";
import { CLOSING_FROM, closingKey, closingWaits, finishedOf, loggedByKey, type ClosingWait, type CutoverFigure, type Finished, type LoggedClosing } from "@/lib/tracking/closingFeed";
import { normMo } from "@/lib/domain/mo";

/** Every row not closed on the ERP yet — the Done words in any case (statusTone). */
/** The Closing log's rows not ticked Done. */
export const NOT_DONE = { NOT: { OR: STATUS_TONE_WORDS.ok.map((w) => ({ status: { equals: w, mode: "insensitive" as const } })) } };

export interface CloseoutPageData {
  entries: CloseoutEntryView[];
  /** Every day that has at least one row — the day picker's quick jumps. */
  days: string[];
  /** Typing aid from the Plan Tracker's orders: the SOIs it knows. */
  knownSois: string[];
  /** The Plan Tracker's BOM(s) per SOI — the transformer a row's SOI is for. */
  soiBoms: Record<string, string[]>;
  /** The WHOLE page, not just the day on screen: how many rows are not closed
   *  yet (the Done ones are on the Closed dashboard) and how many of them still wait on someone. The tab opens on one day, so without this a
   *  row logged last week reads as lost — it says what is off-screen. */
  totalRows: number;
  openRows: number;
}

/** The rows not closed on the ERP yet — of one day, a from..to range (both days included), or every day. */
export async function getCloseoutData(scope: CloseoutScope): Promise<CloseoutPageData> {
  const DAY_MS = 24 * 60 * 60 * 1000;
  const from = scope.kind === "day" ? parseISODate(scope.iso) : scope.kind === "range" ? parseISODate(scope.from) : null;
  const to = scope.kind === "day" ? parseISODate(scope.iso) : scope.kind === "range" ? parseISODate(scope.to) : null;
  // the page lists what still waits on the ERP: a row ticked Done has left it for
  // the Closed dashboard (getClosedDashboard)
  const where = { ...NOT_DONE, ...(from && to ? { date: { gte: from, lt: new Date(to.getTime() + DAY_MS) } } : {}) };

  // both product lines together — each row carries its own
  const [rows, dayRows, orders, totalRows, byStatus] = await Promise.all([
    prisma.closeoutEntry.findMany({
      where,
      orderBy: [{ date: "desc" }, { id: "asc" }],
      include: { notes: { orderBy: { id: "desc" } } },
    }),
    // grouped in SQL: `distinct` would read every row and dedupe in memory
    prisma.closeoutEntry.groupBy({ by: ["date"], where: NOT_DONE, orderBy: { date: "desc" } }),
    engineOrders(),
    prisma.closeoutEntry.count({ where: NOT_DONE }),
    // grouped and judged in JS, so "off-screen, still open" counts a status
    // exactly the way the rows on screen are coloured
    prisma.closeoutEntry.groupBy({ by: ["status"], where: NOT_DONE, _count: { _all: true } }),
  ]).then(([all, ...rest]) => [all.filter((r) => !isDoneStatus(r.status)), ...rest] as const);

  const soiBoms = soiIndex(orders);

  const entries: CloseoutEntryView[] = rows.map((r) => ({
    // the order kept on the row
    mo: normMo(r.orderMo) || null,
    line: r.line,
    splitFromId: r.splitFromId,
    id: r.id,
    dateISO: toISODate(r.date),
    soi: r.soi,
    fgCode: r.fgCode,
    product: r.product,
    closeoutMo: r.closeoutMo,
    qty: r.qty,
    status: r.status,
    tone: statusTone(r.status),
    done: isDoneStatus(r.status),
    doneAtISO: r.doneAt ? r.doneAt.toISOString() : null,
    version: r.updatedAt.toISOString(),
    recordedBy: r.recordedBy,
    by: rowBy(r),
    source: r.source,
    fgGuessed: r.fgGuessed,
    bom: closeoutRowBom(r.fgCode, soiBoms[(r.soi ?? "").trim().toUpperCase()] ?? []),
    notes: r.notes.map(noteView),
  }));

  const uniq = (xs: (string | null)[]) => [...new Set(xs.map((x) => (x ?? "").trim()).filter(Boolean))].sort();
  return {
    entries,
    days: [...new Set(dayRows.map((d) => toISODate(d.date)))],
    knownSois: uniq(orders.map((o) => o.soi)),
    soiBoms,
    totalRows,
    openRows: byStatus.reduce((n, g) => n + (waitsOnSomeone(g.status) ? g._count._all : 0), 0),
  };
}

/** The Plan Tracker's BOM(s) per SOI. */
function soiIndex(orders: readonly { soi: string | null; bom: string }[]): Record<string, string[]> {
  const soiBoms: Record<string, string[]> = {};
  for (const o of orders) {
    const soi = (o.soi ?? "").trim().toUpperCase();
    const bom = o.bom.trim().toUpperCase();
    if (soi && bom) { const list = (soiBoms[soi] ??= []); if (!list.includes(bom)) list.push(bom); }
  }
  return soiBoms;
}

/** Who recorded a row: recordedBy is overwritten by every later change (the MO typed, the row closed), so it only
 *  speaks for a typed, imported or added row, whose recorder is its first writer. */
function rowBy(r: { source: string; recordedBy: string | null }): string | null {
  return r.source === "manual" || r.source === "import" || r.source === PLAN_SOURCE ? r.recordedBy?.trim() || null : null;
}

/** What these rows' BOMs are read from: the Plan Tracker's orders of their SOIs. */
async function rowContext(rows: readonly { soi: string | null }[]) {
  const sois = new Set(rows.map((r) => (r.soi ?? "").trim().toUpperCase()).filter(Boolean));
  const orders = sois.size ? (await engineOrders()).filter((o) => sois.has((o.soi ?? "").trim().toUpperCase())) : [];
  return { soiBoms: soiIndex(orders) };
}

/** A note as the log draws it. */
const noteView = (n: { id: number; text: string; at: Date; recordedBy: string | null; auto: boolean }): CloseoutNoteView =>
  ({ id: n.id, text: n.text, atISO: n.at.toISOString(), by: n.recordedBy, blockedItem: blockedItem(n.text), auto: n.auto });

const rowBomOf = (r: { fgCode: string; soi: string | null }, ctx: Awaited<ReturnType<typeof rowContext>>) =>
  closeoutRowBom(r.fgCode, ctx.soiBoms[(r.soi ?? "").trim().toUpperCase()] ?? []);

/** Each row's BOM, the way the log reads it: the SOI's order on the Plan
 *  Tracker, else the FG code's suffix (a top cover's suffix is its drawing
 *  code). */
export async function resolveRowBoms(rows: readonly { fgCode: string; soi: string | null }[]): Promise<CloseoutRowBom[]> {
  const ctx = await rowContext(rows);
  return rows.map((r) => rowBomOf(r, ctx));
}

// ---- the rows still waiting: an MO to type, or an MO to close ----

/** A row still waiting on the office, as the assistant and the data guard read it. */
export interface CloseoutOpenRow {
  id: number;
  line: string;
  dateISO: string;
  soi: string | null;
  /** The row's BOM ("A / B" when the SOI has several), "" when none is known. */
  bom: string;
  product: string;
  closeoutMo: string;
  qty: number;
  status: string;
  source: string;
}

/** Read at most this many rows per list — the closed rows, the bulk of the log, stay in the database. */
const OPEN_READ = 400;

/** The rows, both lines, oldest first, that still wait: `needsMo` — no ERP MO
 *  typed yet; `toClose` — the MO is typed and the row is not Done, Blocked or
 *  Cancelled. The status is the plant's own wording, so the rule is read here
 *  (waitsOnSomeone), not in SQL. */
export async function getOpenCloseoutRows(kind: "needsMo" | "toClose"): Promise<CloseoutOpenRow[]> {
  const rows = await prisma.closeoutEntry.findMany({
    // only the rows still waiting on someone are read: closed history never fills the window
    where: {
      ...(kind === "needsMo" ? { closeoutMo: "" } : { NOT: { closeoutMo: "" } }),
      AND: [...STATUS_TONE_WORDS.ok, ...STATUS_TONE_WORDS.bad].map((w) => ({ NOT: { status: { equals: w, mode: "insensitive" as const } } })),
    },
    select: { id: true, line: true, date: true, soi: true, fgCode: true, product: true, closeoutMo: true, qty: true, status: true, source: true },
    orderBy: [{ date: "asc" }, { id: "asc" }],
    take: OPEN_READ,
  });
  const open = rows.filter((r) => waitsOnSomeone(r.status) && (kind === "needsMo" || r.closeoutMo.trim() !== ""));
  const boms = await resolveRowBoms(open);
  return open.map((r, n) => ({
    id: r.id, line: r.line, dateISO: toISODate(r.date), soi: r.soi, bom: closeoutRowBomLabel(boms[n]), product: r.product,
    closeoutMo: r.closeoutMo, qty: r.qty, status: r.status, source: r.source,
  }));
}

// ---- what waits to be closed: the Plan Tracker's finished since the cutover (lib/tracking/closingFeed.ts) ----

/** The rows added here from the Plan Tracker. */
export const PLAN_SOURCE = "plan";

/** The moment the app became the system: the factory's day CLOSING_FROM starts (factory clock), not UTC's. */
const CUTOVER_AT = factoryDayStart(CLOSING_FROM)!;

/** What the Plan Tracker showed finished when the app became the system, frozen (#275): the stored cutover, or —
 *  the first time it is asked — the last recorded day before CLOSING_FROM from the rows recorded before it
 *  (engineTrackerRecordedBefore), stored once under a lock, so a paper or an MTR line dated before the cutover and
 *  recorded after it counts as finished since. None while there are no inputs (nothing stored, asked again); an empty
 *  cutover, stored, when no day before it is recorded. */
async function finishedAtCutover(): Promise<CutoverFigure[]> {
  const stored = async (db: Pick<typeof prisma, "closingCutover" | "closingCutoverRun"> = prisma) => {
    const [run, rows] = await Promise.all([
      db.closingCutoverRun.findUnique({ where: { id: 1 }, select: { id: true } }),
      db.closingCutover.findMany({ select: { mo: true, item: true, month: true, qty: true } }),
    ]);
    return run ? rows : null;
  };
  const got = await stored();
  if (got) return got;
  const t = await engineTrackerRecordedBefore(serialOf(CLOSING_FROM) ?? 0, CUTOVER_AT);
  if (!t) return []; // no inputs yet: nothing stored, asked again
  // one figure per order's component and month: the table's key (two plan rows of one MO and month add up)
  const sum = new Map<string, CutoverFigure>();
  for (const f of finishedOf(t.tr, t.lv)) {
    const k = closingKey(f.mo, f.item, f.month), had = sum.get(k);
    sum.set(k, { mo: f.mo, item: f.item, month: f.month, qty: (had?.qty ?? 0) + f.qty });
  }
  const rows = [...sum.values()];
  return prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('closing:cutover'))`;
    const again = await stored(tx); // taken meanwhile: the one stored wins
    if (again) return again;
    await tx.closingCutover.createMany({ data: rows });
    await tx.closingCutoverRun.create({ data: { id: 1 } });
    return rows;
  });
}

/** How many rows of these orders are on the closing log and how many are done; a cancelled row is none. */
export async function closedRowsOf(mos: readonly string[]): Promise<{ rows: number; done: number }> {
  const rows = (await prisma.closeoutEntry.findMany({ where: { orderMo: { in: [...new Set(mos.flatMap((m) => [m, normMo(m)]))] } }, select: { status: true } }))
    .filter((r) => !isCancelledStatus(r.status));
  return { rows: rows.length, done: rows.filter((r) => isDoneStatus(r.status)).length };
}

/** Every order the closing log names (upper case) with its rows and how many are done; a cancelled row is none. */
export async function closedRowsByMo(): Promise<Map<string, { rows: number; done: number }>> {
  const out = new Map<string, { rows: number; done: number }>();
  for (const r of await prisma.closeoutEntry.findMany({ where: { orderMo: { not: null } }, select: { orderMo: true, status: true } })) {
    const mo = normMo(r.orderMo).toUpperCase();
    if (!mo || isCancelledStatus(r.status)) continue;
    const x = out.get(mo) ?? { rows: 0, done: 0 };
    out.set(mo, { rows: x.rows + 1, done: x.done + Number(isDoneStatus(r.status)) });
  }
  return out;
}

/** The rows the Closing log holds since the cutover that name their order (an added one, a row typed with its order),
 *  not cancelled, with whether they are ticked Done. `db`: a transaction to read them under its lock (Add to Closing). */
async function loggedSinceCutover(db: Pick<typeof prisma, "closeoutEntry"> = prisma): Promise<LoggedClosing[]> {
  const rows = await db.closeoutEntry.findMany({
    where: { createdAt: { gte: CUTOVER_AT }, orderMo: { not: null }, orderItem: { not: null } },
    select: { orderMo: true, orderItem: true, orderMonth: true, qty: true, status: true },
  });
  return rows.filter((r) => !isCancelledStatus(r.status))
    .map((r) => ({ mo: r.orderMo!, item: r.orderItem!, month: r.orderMonth, qty: r.qty, done: isDoneStatus(r.status) }));
}

/** The orders' components the Plan Tracker shows finished since the app became the system, both lines, with what the
 *  Closing log holds for each; the ones with something not on the log first. Empty when there are no inputs. */
export async function getClosingWaits(): Promise<ClosingWait[]> {
  return (await closingNow()).waits;
}

/** The waits, and what the Plan Tracker shows finished now (the log's rows are keyed on its months: loggedByKey). */
async function closingNow(): Promise<{ now: Finished[]; waits: ClosingWait[] }> {
  const [t, before, logged] = await Promise.all([engineTracker(), finishedAtCutover(), loggedSinceCutover()]);
  if (!t) return { now: [], waits: [] };
  const now = finishedOf(t.tr, t.lv);
  return { now, waits: closingWaits(now, before, loggedByKey(logged, now)) };
}

/** Put on the Closing log what the Plan Tracker shows finished since the cutover and the log does not hold yet: one
 *  row per order's component (closingKey in `keys`), for its waiting pieces, its ERP MO to type. A transformer row's
 *  FG-CODE is the last row's of the same SOI and product (else composed from the part and the BOM, marked a guess), an
 *  LV row's the plan's. Adds run one at a time and read the log again, so a double click adds nothing twice. Gives the
 *  rows added. */
export async function addClosingRows(keys: readonly string[], lines: readonly string[], by: string | null): Promise<number[]> {
  // keys are MO|item|month since #275: a page opened before it posts MO|item, which matches nothing
  if (keys.length && keys.every((k) => k.split("|").length < 3)) throw new UserError("This page is from before an update: reload it and add the rows again.");
  const want = new Set(keys);
  const { now, waits: all } = await closingNow();
  const waits = all.filter((w) => want.has(closingKey(w.mo, w.item, w.month)) && lines.includes(w.line) && w.waiting > 0);
  if (!waits.length) return [];
  const today = factoryToday();
  return prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('closing:add-from-plan'))`;
    // the log read again under the lock, counted as the waits were (an MO in another case is the same order)
    const logged = loggedByKey(await loggedSinceCutover(tx), now);
    // the transformer rows of the waits' SOIs, newest first, read once: a new row's FG-CODE is the last one's
    const sois = [...new Set(waits.flatMap((w) => (w.line === "TR" && isItem(w.item) && w.soi?.trim() ? [w.soi.trim().toUpperCase()] : [])))];
    const priorOf = new Map<string, { fgCode: string; product: string; fgGuessed: boolean }[]>();
    if (sois.length) {
      const prior = await tx.closeoutEntry.findMany({ where: { soi: { in: sois }, line: "TR", fgCode: { not: "" } }, orderBy: [{ date: "desc" }, { id: "desc" }], select: { soi: true, fgCode: true, product: true, fgGuessed: true } });
      for (const r of prior) {
        const list = priorOf.get(r.soi!) ?? [];
        if (list.length < 50) list.push(r);
        priorOf.set(r.soi!, list);
      }
    }
    const added: number[] = [];
    for (const w of waits) {
      const qty = Math.max(0, w.since - (logged.get(closingKey(w.mo, w.item, w.month))?.onLog ?? 0));
      if (!(qty > 0)) continue;
      const soi = (w.soi ?? "").trim().toUpperCase() || null;
      let fg = { fgCode: w.fgCode, guessed: !w.fgCode };
      if (w.line === "TR" && isItem(w.item)) {
        const same = (soi ? priorOf.get(soi) ?? [] : []).filter((r) => sameProduct(r.product, w.product));
        const ofBom = (r: { fgCode: string }) => bomOfFgCode(r.fgCode) === w.bom.trim().toUpperCase();
        fg = mirrorFgCode(same.find((r) => !r.fgGuessed && ofBom(r))?.fgCode ?? same.find(ofBom)?.fgCode ?? same.find((r) => !r.fgGuessed)?.fgCode ?? null, w.item, w.bom);
      }
      const row = await tx.closeoutEntry.create({
        select: { id: true },
        data: {
          line: w.line, date: today, soi, fgCode: fg.fgCode, product: w.product, closeoutMo: "", qty, status: MIRROR_STATUS, doneAt: null,
          recordedBy: by, source: PLAN_SOURCE, fgGuessed: fg.guessed, orderMo: w.mo, orderItem: w.item, orderMonth: w.month,
        },
      });
      added.push(row.id);
    }
    return added;
  });
}

/** Takes back rows just put on the log (#1270): only those nobody has worked on since (no ERP number, no note, not moved).
 *  Answers how many went; they are waiting to be logged again. */
export async function undoClosingRows(ids: readonly number[]): Promise<number> {
  const { count } = await prisma.closeoutEntry.deleteMany({ where: { id: { in: [...ids] }, source: PLAN_SOURCE, closeoutMo: "", status: MIRROR_STATUS, doneAt: null, notes: { none: {} } } });
  return count;
}

// ---- the Closed dashboard ----

/** What was closed (marked Done) in the period and in the days just before
 *  it, both lines — each row on the factory day it was marked Done (or, an
 *  old row with no moment kept, the day it was logged), or with
 *  `basis: "logged"` on the day it was logged. Only the Done rows of the two
 *  periods are read, and only the fields the charts use. */
export async function getClosedDashboard(period: ClosedPeriod, basis: ClosedBasis = "closed"): Promise<ClosedDashboardData> {
  return (await getClosed(period, basis)).data;
}

/** A closed row by itself, to be read or opened again. */
export interface ClosedRowView { id: number; line: string; mo: string | null; /** Its BoM, off the row's SOI or its FG code; "" when neither says. */ bom: string; soi: string | null; product: string; closeoutMo: string; qty: number; dayISO: string; loggedISO: string }

/** The Closed dashboard with the period's own rows, the newest first. */
export async function getClosed(period: ClosedPeriod, basis: ClosedBasis = "closed"): Promise<{ data: ClosedDashboardData; rows: ClosedRowView[] }> {
  const prev = previousPeriod(period);
  const fromISO = prev?.fromISO ?? period.fromISO;
  // a day's bounds in UTC, a day wider each side: the factory's day
  // is judged per row below
  const lo = fromISO ? parseISODate(addDaysISO(fromISO, -1)) : null;
  const hi = parseISODate(addDaysISO(period.toISO, 2))!;
  const span = { ...(lo ? { gte: lo } : {}), lt: hi };
  const rows = await prisma.closeoutEntry.findMany({
    where: {
      OR: STATUS_TONE_WORDS.ok.map((w) => ({ status: { equals: w, mode: "insensitive" as const } })),
      AND: [basis === "logged" ? { date: span } : { OR: [{ doneAt: span }, { doneAt: null, date: span }] }],
    },
    select: { id: true, line: true, product: true, qty: true, status: true, date: true, doneAt: true, orderMo: true, soi: true, fgCode: true, closeoutMo: true },
  });
  const done = rows.filter((r) => isDoneStatus(r.status)), boms = await resolveRowBoms(done);
  const closed = done.map((r, n): ClosedRowView => ({
    id: r.id, line: r.line, product: r.product, qty: r.qty, mo: normMo(r.orderMo) || null, bom: closeoutRowBomLabel(boms[n]), soi: r.soi, closeoutMo: r.closeoutMo, loggedISO: toISODate(r.date),
    dayISO: closedDayOf(r.doneAt ? factoryDayISO(r.doneAt) : null, toISODate(r.date), basis),
  }));
  return {
    data: buildClosedDashboard(closed, period, basis),
    rows: closed.filter((r) => r.dayISO <= period.toISO && (!period.fromISO || r.dayISO >= period.fromISO)).sort((a, b) => b.dayISO.localeCompare(a.dayISO) || b.id - a.id),
  };
}
