import "server-only";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { UserError, isUniqueViolation } from "@/lib/server/errors";
import { parseISODate, toISODate } from "@/lib/domain/dates";
import { fillOrderedMos, loadFirstDue } from "@/lib/server/groupRecord";
import { lockOrders } from "@/lib/server/outputGuard";
import { planNoFor } from "@/lib/server/cutPlan";
import { mirrorLedgerToCloseoutLog, syncMirroredCloseoutLog } from "@/lib/server/closeoutMirror";
import {
  DESK_STAGES, OPENING_STAGES, deskLedgerRows, deskOrder, itemOfPart, lineOfProduct, productOfOrder, spreadDesk, stageApplies,
  type DeskInput, type DeskMember, type DeskProduct, type DeskStage, type OpeningStage,
} from "@/lib/domain/productionDesk";

// The production desk's reads and writes (lib/domain/productionDesk.ts has
// the rules). Every quantity lands in PartRecord — the one ledger — as
// source "desk" (a desk line's share on an order, or ahead on none) or
// "opening" (where an order stood when recording started). A whole-unit
// record has no part; a part's pieces carry it.

/** The factory day of a checked ISO date (the actions check it first). */
function dayOf(iso: string): Date {
  const d = parseISODate(iso);
  if (!d) throw new UserError("Pick the day.");
  return d;
}
type Tx = Prisma.TransactionClient;

/** The orders a BOM's line may land on: open, not on hold, of that BOM (or FG code). */
const openOrdersWhere = (bom: string): Prisma.MasterOrderWhereInput => ({ status: "open", holdAt: null, ...bomWhere(bom) });
/** An order of a BOM: its BOM or its FG code, whatever the case it was typed in. */
const bomWhere = (bom: string): Prisma.MasterOrderWhereInput => ({
  OR: [{ bom: { equals: bom, mode: "insensitive" } }, { fgCode: { equals: bom, mode: "insensitive" } }],
});

/** Units done per order and stage: the opening balance and the desk's whole-unit records. */
async function unitsDone(db: Tx | typeof prisma, mos: readonly string[]) {
  if (mos.length === 0) return new Map<string, number>();
  const rows = await db.partRecord.groupBy({
    by: ["mo", "stage"],
    where: { mo: { in: [...mos] }, part: null, source: { in: ["desk", "opening"] } },
    _sum: { qty: true },
  });
  return new Map(rows.map((r) => [`${r.mo}|${r.stage}`, r._sum.qty ?? 0]));
}

/** The open orders of a BOM, locked, with their room at a stage and their
 *  place in the desk's order. The orders' own locks: a line typed by the FG
 *  code, a tracker cell or an opening balance on the same orders waits. */
const ORDER_SELECT = {
  mo: true, bom: true, planQty: true, dueDate: true, line: true, product: true, family: true, mbKind: true,
  kva: true, rating: true, includedItems: true, excludedItems: true,
} as const satisfies Prisma.MasterOrderSelect;
type DeskOrder = Prisma.MasterOrderGetPayload<{ select: typeof ORDER_SELECT }>;

/** Write N whole units of an order at a desk stage to the Daily log ledger —
 *  what the Plan Tracker, the worklists and the daily report read — one row
 *  per component (lib/domain/productionDesk.ts deskLedgerRows), each with its
 *  Close-out log row where it is a closing (not an opening balance's: what
 *  was finished before recording started was closed on the ERP then).
 *  No chain check (welded ≤ fabricated …): the desk is the one person's record
 *  of what the floor really made, and an opening balance may be missing a
 *  stage — a refusal would lose the record. The rows are corrected on the
 *  desk only (isDeskRow). */
async function toLedger(tx: Tx, o: DeskOrder, stage: OpeningStage, qty: number, at: {
  date: Date; shift: string | null; planNo: number; machineId: number | null; source: "desk" | "opening"; deskLineId: number | null; by: string | null;
}): Promise<void> {
  if (qty <= 0) return;
  for (const { dept, item } of deskLedgerRows(stage, o)) {
    const row = await tx.handoverEntry.create({
      data: {
        date: at.date, shift: at.shift, dept, bom: o.bom, mo: o.mo, item, qty, planNo: at.planNo, machineId: at.machineId,
        source: at.source, deskLineId: at.deskLineId, createdBy: at.by,
        note: at.source === "opening" ? "Opening balance (Daily log → Opening)" : `Production desk line #${at.deskLineId}`,
      },
    });
    if (at.source === "desk") await mirrorLedgerToCloseoutLog(tx, row, at.by);
  }
}

/** Take ledger rows back, with their Close-out log rows (one marked Done stays). */
async function dropLedger(tx: Tx, where: Prisma.HandoverEntryWhereInput): Promise<void> {
  const rows = await tx.handoverEntry.findMany({ where, select: { id: true } });
  for (const r of rows) await syncMirroredCloseoutLog(tx, r.id, "delete");
  if (rows.length) await tx.handoverEntry.deleteMany({ where: { id: { in: rows.map((r) => r.id) } } });
}

async function membersOf(tx: Tx, bom: string, stage: DeskStage): Promise<{ members: DeskMember[]; orders: DeskOrder[] }> {
  const orders = await tx.masterOrder.findMany({ where: openOrdersWhere(bom), select: ORDER_SELECT });
  const mos = orders.map((o) => o.mo);
  await lockOrders(tx, mos);
  const [done, firstDue, fill] = await Promise.all([unitsDone(tx, mos), loadFirstDue(tx, mos), fillOrderedMos(tx, mos)]);
  const at = new Map(fill.map((mo, i) => [mo, i]));
  const members = orders.map((o): DeskMember => ({
    mo: o.mo,
    room: Math.max(0, o.planQty - (done.get(`${o.mo}|${stage}`) ?? 0)),
    planDue: firstDue.get(o.mo) ?? null,
    due: o.dueDate?.getTime() ?? null,
    fillIdx: at.get(o.mo) ?? Number.MAX_SAFE_INTEGER,
  }));
  return { members, orders };
}

/** The machine a typed name means: its plan code, its asset code ("BOD1",
 *  "BOD1 (Bodor 1)") or its name, as Plant setup has it. Null = not listed. */
async function machineOf(tx: Tx, typed: string): Promise<number | null> {
  const t = typed.trim();
  if (!t) return null;
  const head = t.split(/\s|\(/)[0];
  const hit = await tx.machine.findFirst({
    where: { OR: [
      { planCode: { equals: head, mode: "insensitive" } }, { code: { equals: head, mode: "insensitive" } },
      { code: { equals: t, mode: "insensitive" } }, { name: { equals: t, mode: "insensitive" } },
    ] },
    select: { id: true },
  });
  return hit?.id ?? null;
}

export interface DeskSaved { id: number; alloc: { mo: string; qty: number }[]; ahead: number }

/** Record one desk line and spread it, under the BOM's lock: two lines of one
 *  BOM saved at once queue, so each sees the room the other left. */
export async function recordDeskLine(input: DeskInput, by: string | null): Promise<DeskSaved> {
  // the day's plan number, as the Floor's rows take it (it may add the day's
  // Plan row) — only a line of whole units reaches the ledger that needs it
  const toLedgerToo = input.unit === "unit" && !input.part;
  const planNo = toLedgerToo ? await planNoFor(dayOf(input.dateISO)) : 0;
  return prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(${DESK_LOCK}::int, hashtext(${input.bom})::int)`;
    const [{ members, orders }, machineId] = await Promise.all([membersOf(tx, input.bom, input.stage), machineOf(tx, input.machine)]);
    if (orders.length === 0 && (await tx.masterOrder.count({ where: bomWhere(input.bom) })) === 0) {
      throw new UserError(`No order has the BOM ${input.bom} — check it, or add its order on Daily log → Opening.`);
    }
    if (input.mo && !orders.some((o) => o.mo === input.mo)) {
      throw new UserError(`${input.mo} is not an open order of ${input.bom}. Leave the MO empty and the app puts it on the open orders.`);
    }
    // the product the BOM's orders are; the typed one when it has none open
    const product: DeskProduct = orders[0] ? productOfOrder(orders[0]) : input.product;
    if (!stageApplies(input.stage, product)) throw new UserError(SHOT_BLAST_TX);
    const spread = spreadDesk(members, input.qty, input.unit, input.mo);
    const date = dayOf(input.dateISO);
    const line = await tx.productionLogLine.create({
      data: {
        date, shift: input.shift, stage: input.stage, product, machineId, machineName: machineId ? null : input.machine || null,
        bom: input.bom, part: input.part, qty: input.qty, unit: input.unit, mo: input.mo,
        runH: input.runH, downH: input.downH, downReason: input.downReason, note: input.note, ahead: spread.ahead, createdBy: by,
      },
    });
    const base = {
      date, shift: input.shift, stage: input.stage, line: lineOfProduct(product), machineId, model: input.bom,
      item: itemOfPart(input.part, product), part: input.part, kind: "good", source: "desk", logLineId: line.id, createdBy: by,
      note: input.unit === "sheet" ? "sheets" : null,
    };
    const rows = [...spread.alloc.map((a) => ({ ...base, mo: a.mo, qty: a.qty })), ...(spread.ahead > 0 ? [{ ...base, mo: "", qty: spread.ahead }] : [])];
    if (rows.length) await tx.partRecord.createMany({ data: rows });
    // whole units reach the ledger the tracker reads; a part's pieces wait for
    // the part-level what's-left
    if (toLedgerToo) {
      const byMo = new Map(orders.map((o) => [o.mo, o]));
      for (const a of spread.alloc) {
        const o = byMo.get(a.mo);
        if (o) await toLedger(tx, o, input.stage, a.qty, { date, shift: input.shift, planNo, machineId, source: "desk", deskLineId: line.id, by });
      }
    }
    return { id: line.id, alloc: spread.alloc, ahead: spread.ahead };
  }, { timeout: 30_000 });
}

/** Take a desk line back, with every share it put on the orders. */
export async function deleteDeskLine(id: number): Promise<void> {
  await prisma.$transaction(async (tx) => {
    const mos = await tx.partRecord.findMany({ where: { logLineId: id }, select: { mo: true } });
    await lockOrders(tx, mos.map((m) => m.mo));
    await dropLedger(tx, { deskLineId: id });
    const gone = await tx.productionLogLine.deleteMany({ where: { id } });
    if (gone.count === 0) throw new UserError("That line is no longer here — reload the page.");
  }, { timeout: 30_000 });
}

export interface DeskLineRow {
  id: number;
  shift: string;
  stage: string;
  product: string;
  machine: string;
  bom: string;
  part: string | null;
  qty: number;
  unit: string;
  mo: string | null;
  runH: number | null;
  downH: number | null;
  downReason: string | null;
  note: string | null;
  alloc: { mo: string; qty: number }[];
  ahead: number;
  by: string | null;
}

export interface DeskDay {
  dateISO: string;
  lines: DeskLineRow[];
  machines: { label: string; dept: string; center: string }[];
  boms: { bom: string; product: DeskProduct; mos: string[] }[];
}

/** A day on the desk: its lines (both shifts), and the lists the form offers. */
export async function getDeskDay(dateISO: string): Promise<DeskDay> {
  const [lines, machines, orders] = await Promise.all([
    prisma.productionLogLine.findMany({
      where: { date: dayOf(dateISO) },
      orderBy: [{ id: "asc" }],
      include: { machine: { select: { code: true, name: true, planCode: true } }, records: { select: { mo: true, qty: true }, orderBy: { id: "asc" } } },
    }),
    prisma.machine.findMany({ where: { active: true }, orderBy: [{ dept: "asc" }, { sortOrder: "asc" }, { code: "asc" }], select: { code: true, name: true, planCode: true, dept: true, center: true } }),
    prisma.masterOrder.findMany({ where: { status: "open", holdAt: null }, select: { mo: true, bom: true, fgCode: true, line: true, product: true, family: true, mbKind: true }, orderBy: { mo: "asc" } }),
  ]);
  const boms = new Map<string, { bom: string; product: DeskProduct; mos: string[] }>();
  // listed by BOM and by FG code, upper-cased as the desk sends them
  for (const o of orders) {
    for (const key of new Set([o.bom, o.fgCode].filter((k): k is string => !!k).map((k) => k.trim().toUpperCase()))) {
      const b = boms.get(key) ?? { bom: key, product: productOfOrder(o), mos: [] };
      b.mos.push(o.mo);
      boms.set(key, b);
    }
  }
  return {
    dateISO,
    lines: lines.map((l) => ({
      id: l.id, shift: l.shift, stage: l.stage, product: l.product,
      machine: l.machine ? machineLabel(l.machine) : l.machineName ?? "",
      bom: l.bom, part: l.part, qty: l.qty, unit: l.unit, mo: l.mo, runH: l.runH, downH: l.downH, downReason: l.downReason, note: l.note,
      alloc: l.records.filter((r) => r.mo !== "").map((r) => ({ mo: r.mo, qty: r.qty })), ahead: l.ahead, by: l.createdBy,
    })),
    machines: machines.map((m) => ({ label: machineLabel(m), dept: m.dept, center: m.center })),
    boms: [...boms.values()].sort((a, b) => a.bom.localeCompare(b.bom)),
  };
}

const machineLabel = (m: { code: string; name: string; planCode?: string | null }) => `${m.planCode || m.code} (${m.name})`;

// ---- the opening balance ----

export interface OpeningRow {
  mo: string;
  soi: string | null;
  bom: string;
  product: DeskProduct;
  name: string | null;
  planQty: number;
  dueISO: string | null;
  onHold: boolean;
  /** Units done at each stage as of the opening day. */
  opening: Partial<Record<OpeningStage, number>>;
  /** Units the desk recorded since, at each stage. */
  recorded: Partial<Record<OpeningStage, number>>;
  /** Pieces of parts done as of the opening day (a stage's partial units). */
  parts: { stage: string; part: string; qty: number }[];
}

/** Every open order with where it stood on the opening day and what the desk added since. */
export async function getOpening(): Promise<OpeningRow[]> {
  const orders = await prisma.masterOrder.findMany({
    where: { status: "open" },
    select: { mo: true, soi: true, bom: true, line: true, product: true, family: true, mbKind: true, remarks: true, planQty: true, dueDate: true, holdAt: true, sheetMonth: true, sheetRow: true },
  });
  const mos = orders.map((o) => o.mo);
  const [recs, fill, firstDue] = await Promise.all([
    mos.length ? prisma.partRecord.groupBy({
      by: ["mo", "stage", "source", "part"],
      where: { mo: { in: mos }, source: { in: ["desk", "opening"] } },
      _sum: { qty: true },
    }) : [],
    fillOrderedMos(prisma, mos), loadFirstDue(prisma, mos),
  ]);
  const at = new Map(fill.map((mo, i) => [mo, i]));
  const rows = new Map(orders.map((o): [string, OpeningRow] => [o.mo, {
    mo: o.mo, soi: o.soi, bom: o.bom, product: productOfOrder(o), name: o.remarks, planQty: o.planQty,
    dueISO: o.dueDate ? toISODate(o.dueDate) : null, onHold: !!o.holdAt, opening: {}, recorded: {}, parts: [],
  }]));
  // one pass: whole units by source and stage, an opening's loose parts apart
  for (const r of recs) {
    const row = rows.get(r.mo)!;
    const qty = r._sum.qty ?? 0;
    if (r.part !== null) {
      if (r.source === "opening") row.parts.push({ stage: r.stage, part: r.part, qty });
      continue;
    }
    const into = r.source === "opening" ? row.opening : row.recorded;
    const stage = r.stage as OpeningStage;
    into[stage] = (into[stage] ?? 0) + qty;
  }
  // listed in the order the desk fills them
  const place = new Map(deskOrder(orders.map((o) => ({ mo: o.mo, planDue: firstDue.get(o.mo) ?? null, due: o.dueDate?.getTime() ?? null, fillIdx: at.get(o.mo) ?? Number.MAX_SAFE_INTEGER }))).map((x, i) => [x.mo, i]));
  return [...rows.values()].sort((a, b) => place.get(a.mo)! - place.get(b.mo)!);
}

/** Set an order's due date (null clears it) — the desk fills the oldest due first. */
export async function setOrderDue(mo: string, dueISO: string | null): Promise<void> {
  const r = await prisma.masterOrder.updateMany({ where: { mo }, data: { dueDate: dueISO ? dayOf(dueISO) : null } });
  if (r.count === 0) throw new UserError(`${mo} is not an order.`);
}

/** Close an order that is no longer open on the floor (a clean start keeps
 *  only the real open orders): it leaves the desk's spread and this list. */
export async function closeOrder(mo: string): Promise<void> {
  const r = await prisma.masterOrder.updateMany({ where: { mo, status: "open" }, data: { status: "closed", closedAt: new Date() } });
  if (r.count === 0) throw new UserError(`${mo} is not an open order.`);
}

/** Set an order's opening balance: the units done at each stage as of the
 *  day (a stage left out keeps its figure; 0 clears it). One opening row per
 *  order and stage, replaced when typed again. */
export async function setOpening(mo: string, dateISO: string, units: Partial<Record<OpeningStage, number>>, by: string | null): Promise<void> {
  const date = dayOf(dateISO);
  // filed on plan 0, the setup balances' bucket (scripts/setup-balances.mjs): no weekly plan's output
  await prisma.plan.upsert({ where: { planNo: SETUP_PLAN }, create: { planNo: SETUP_PLAN, startDate: date }, update: {} });
  const planNo = SETUP_PLAN;
  await prisma.$transaction(async (tx) => {
    await lockOrders(tx, [mo]);
    const o = await tx.masterOrder.findUnique({ where: { mo }, select: ORDER_SELECT });
    if (!o) throw new UserError(`${mo} is not an order — add it first.`);
    const product = productOfOrder(o);
    // only the stages whose figure changed are rewritten: an unchanged stage
    // keeps its rows and their Close-out rows
    const stored = new Map((await tx.partRecord.findMany({ where: { mo, part: null, source: "opening" }, select: { stage: true, qty: true } })).map((r) => [r.stage, r.qty]));
    const typed = (Object.entries(units) as [OpeningStage, number][]).filter(([stage, qty]) => OPENING_STAGES.includes(stage) && (stored.get(stage) ?? 0) !== qty);
    for (const [stage, qty] of typed) {
      if (!Number.isInteger(qty) || qty < 0) throw new UserError(`${mo}: units are whole numbers ≥ 0.`);
      if (qty > o.planQty) throw new UserError(`${mo}: ${qty} at ${stage} is more than the order's ${o.planQty}.`);
      if (qty > 0 && !stageApplies(stage, product)) throw new UserError(SHOT_BLAST_TX);
    }
    await tx.partRecord.deleteMany({ where: { mo, stage: { in: typed.map(([s]) => s) }, part: null, source: "opening" } });
    await tx.partRecord.createMany({
      data: typed.filter(([, qty]) => qty > 0).map(([stage, qty]) => ({
        date, stage, line: lineOfProduct(product), model: o.bom, mo, item: "UNIT", part: null, qty, kind: "good", source: "opening", createdBy: by,
      })),
    });
    // the same units on the ledger the tracker reads, replaced the same way
    const depts = typed.flatMap(([s]) => deskLedgerRows(s, o).map((r) => r.dept));
    if (depts.length) await dropLedger(tx, { mo, source: "opening", dept: { in: depts } });
    for (const [stage, qty] of typed) await toLedger(tx, o, stage, qty, { date, shift: null, planNo, machineId: null, source: "opening", deskLineId: null, by });
  }, { timeout: 30_000 });
}

/** Set the pieces of one part done at a stage as of the opening day (0 clears it). */
export async function setOpeningPart(mo: string, dateISO: string, stage: DeskStage, part: string, qty: number, by: string | null): Promise<void> {
  if (!DESK_STAGES.includes(stage)) throw new UserError("Pick the stage.");
  if (!part.trim()) throw new UserError("Type the part.");
  if (!Number.isInteger(qty) || qty < 0) throw new UserError("Pieces are whole numbers ≥ 0.");
  await prisma.$transaction(async (tx) => {
    await lockOrders(tx, [mo]);
    const o = await tx.masterOrder.findUnique({ where: { mo }, select: { bom: true, line: true, product: true, family: true, mbKind: true } });
    if (!o) throw new UserError(`${mo} is not an order — add it first.`);
    const product = productOfOrder(o);
    if (qty > 0 && !stageApplies(stage, product)) throw new UserError(SHOT_BLAST_TX);
    await tx.partRecord.deleteMany({ where: { mo, stage, part: part.trim(), source: "opening" } });
    if (qty > 0) {
      await tx.partRecord.create({
        data: { date: dayOf(dateISO), stage, line: lineOfProduct(product), model: o.bom, mo, item: itemOfPart(part.trim(), product), part: part.trim(), qty, kind: "good", source: "opening", createdBy: by },
      });
    }
  });
}

export interface NewOrder {
  product: DeskProduct;
  soi: string | null;
  mo: string;
  bom: string;
  name: string | null;
  planQty: number;
  dueISO: string | null;
}

/** Add an open order that is not in the app yet (a clean start has none). */
export async function addOrder(n: NewOrder): Promise<void> {
  const exists = await prisma.masterOrder.findUnique({ where: { mo: n.mo }, select: { status: true } });
  if (exists) throw new UserError(`${n.mo} is already an order${exists.status === "closed" ? " (closed)" : ""}.`);
  const line = lineOfProduct(n.product);
  const mb = n.product === "SMB" || n.product === "DMB";
  const kva = line === "TR" ? n.name?.match(/(\d+(?:\.\d+)?)\s*kva/i)?.[1] ?? null : null;
  await prisma.masterOrder.create({
    data: {
      mo: n.mo, bom: n.bom, soi: n.soi, line, planQty: n.planQty, dueDate: n.dueISO ? dayOf(n.dueISO) : null,
      remarks: n.name, kva, source: "opening",
      ...(line === "LV" ? { product: n.product, family: mb ? "MB" : "", mbKind: mb ? n.product[0] : null } : {}),
    },
  }).catch((e: unknown) => {
    // added twice at once: the other one won
    if (isUniqueViolation(e)) throw new UserError(`${n.mo} is already an order.`);
    throw e;
  });
}

/** The synthetic plan the setup balances and the opening balance are filed on. */
const SETUP_PLAN = 0;
const SHOT_BLAST_TX = "Shot blast is for transformers (TX) only.";

/** The advisory-lock namespace of a BOM's desk spread. */
const DESK_LOCK = 52618;
