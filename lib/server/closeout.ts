import "server-only";
import { withRootLedgers } from "@/lib/server/closeoutClosings";
import { prisma } from "@/lib/db";
import { factoryDayISO, parseISODate, toISODate } from "@/lib/domain/dates";
import { STATUS_TONE_WORDS, blockedItem, isDoneStatus, closeoutRowBom, closeoutRowBomLabel, statusTone, waitsOnSomeone, type CloseoutEntryView, type CloseoutNoteView, type CloseoutRowBom, type CloseoutScope } from "@/lib/domain/closeout";
import { buildCloseoutDashboard, comparePeriod, type CloseoutBasis, type CloseoutCompare, type CloseoutDashboardData, type CloseoutPeriod, type CloseoutSeries } from "@/lib/domain/closeoutStats";
import { pairMaterialStates } from "@/lib/server/moMaterial";
import { hasMaterialPart } from "@/lib/domain/moMaterial";
import { buildCloseoutInsights, type CloseoutInsightRow, type CloseoutInsights } from "@/lib/domain/closeoutInsights";

export interface CloseoutPageData {
  entries: CloseoutEntryView[];
  /** Every day that has at least one row — the day picker's quick jumps. */
  days: string[];
  /** Typing aid from the orders registry: the SOIs it already knows. */
  knownSois: string[];
  /** The registry's BOM(s) per SOI — the transformer a row's SOI is for. */
  soiBoms: Record<string, string[]>;
  /** The WHOLE log, not just the day on screen: how many rows it holds and how
   *  many are still not closed. The tab opens on one day, so without this a
   *  row logged last week reads as lost — it says what is off-screen. */
  totalRows: number;
  openRows: number;
}

/** The tab for one day, a from..to range (both days included), or every day. */
export async function getCloseoutData(scope: CloseoutScope, opts: { material?: boolean } = {}): Promise<CloseoutPageData> {
  const DAY_MS = 24 * 60 * 60 * 1000;
  const from = scope.kind === "day" ? parseISODate(scope.iso) : scope.kind === "range" ? parseISODate(scope.from) : null;
  const to = scope.kind === "day" ? parseISODate(scope.iso) : scope.kind === "range" ? parseISODate(scope.to) : null;
  const where = from && to ? { date: { gte: from, lt: new Date(to.getTime() + DAY_MS) } } : undefined;

  // both product lines together — each row carries its own
  const [rows, dayRows, orders, totalRows, byStatus] = await Promise.all([
    // a row split off another reads the closing of the row it came from
    prisma.closeoutEntry.findMany({
      where,
      orderBy: [{ date: "desc" }, { id: "asc" }],
      include: { notes: { orderBy: { id: "desc" } } },
    }).then(withRootLedgers),
    // grouped in SQL: `distinct` would read every row and dedupe in memory
    prisma.closeoutEntry.groupBy({ by: ["date"], orderBy: { date: "desc" } }),
    prisma.masterOrder.findMany({ select: { soi: true, bom: true } }),
    prisma.closeoutEntry.count(),
    // grouped and judged in JS, so "off-screen, still open" counts a status
    // exactly the way the rows on screen are coloured
    prisma.closeoutEntry.groupBy({ by: ["status"], _count: { _all: true } }),
  ]);

  const soiBoms = soiIndex(orders);

  // the closing a row was born from names the planner's MO — the key a
  // row's material may sit under
  const ledgerIds = rows.map((r) => r.ledgerId).filter((id): id is number => id !== null);
  const ledgers = ledgerIds.length
    ? await prisma.handoverEntry.findMany({ where: { id: { in: ledgerIds } }, select: { id: true, mo: true, bom: true, item: true, createdBy: true } })
    : [];
  const { moOfLedger, bomOfLedger } = ledgerMaps(ledgers);
  const byOfLedger = new Map(ledgers.map((l) => [l.id, l.createdBy]));
  const itemOfLedger = new Map(ledgers.map((l) => [l.id, l.item]));
  // the order and component a row's 🧱 sits under: its closing's — or, on a
  // Done row whose closing was deleted, the order and item kept on the row
  const materialKey = (r: (typeof rows)[number]): { mo: string; item: string } | null => {
    const mo = (r.ledgerId !== null ? moOfLedger.get(r.ledgerId) : null) ?? (r.orderMo ?? "").trim().toUpperCase();
    const item = ((r.ledgerId !== null ? itemOfLedger.get(r.ledgerId) : null) ?? r.orderItem ?? "").trim().toUpperCase();
    return mo && hasMaterialPart(item) ? { mo, item } : null;
  };
  const keys = new Map(rows.map((r) => [r.id, materialKey(r)]));
  const marks = opts.material
    ? await pairMaterialStates([...keys.values()].filter((k): k is { mo: string; item: string } => k !== null)).catch(() => null)
    : null;

  const entries: CloseoutEntryView[] = rows.map((r) => ({
    mo: r.ledgerId !== null ? (moOfLedger.get(r.ledgerId) ?? null) : null,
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
    by: rowBy(r, r.ledgerId !== null ? byOfLedger.get(r.ledgerId) : null),
    source: r.source,
    fgGuessed: r.fgGuessed,
    bom: closeoutRowBom(r.fgCode, r.ledgerId !== null ? bomOfLedger.get(r.ledgerId) : null, soiBoms[(r.soi ?? "").trim().toUpperCase()] ?? []),
    item: keys.get(r.id)?.item ?? null,
    material: (() => { const k = keys.get(r.id); return k && marks ? (marks.get(`${k.mo}|${k.item}`) ?? null) : null; })(),
    notes: r.notes.map(noteView),
  }));

  const uniq = (xs: (string | null)[]) => [...new Set(xs.map((x) => (x ?? "").trim()).filter(Boolean))].sort();
  return {
    entries,
    days: [...new Set(dayRows.map((d) => toISODate(d.date)))],
    knownSois: uniq(orders.map((o) => o.soi)),
    soiBoms,
    totalRows,
    openRows: byStatus.reduce((n, g) => n + (isDoneStatus(g.status) ? 0 : g._count._all), 0),
  };
}

/** The registry's BOM(s) per SOI. */
function soiIndex(orders: readonly { soi: string | null; bom: string }[]): Record<string, string[]> {
  const soiBoms: Record<string, string[]> = {};
  for (const o of orders) {
    const soi = (o.soi ?? "").trim().toUpperCase();
    const bom = o.bom.trim().toUpperCase();
    if (soi && bom) { const list = (soiBoms[soi] ??= []); if (!list.includes(bom)) list.push(bom); }
  }
  return soiBoms;
}

/** Who recorded a row: the name on its closing — recordedBy is overwritten by
 *  every later change (the MO typed, the row closed), so it only speaks
 *  for an old typed or imported row, which has no closing. */
function rowBy(r: { source: string; recordedBy: string | null }, closingBy: string | null | undefined): string | null {
  return closingBy?.trim() || (r.source === "manual" || r.source === "import" ? r.recordedBy?.trim() || null : null);
}

/** The planner's MO and the BOM of each closing, by the closing's id. */
function ledgerMaps(ledgers: readonly { id: number; mo: string | null; bom: string }[]) {
  return {
    moOfLedger: new Map(ledgers.map((l) => [l.id, (l.mo ?? "").trim().toUpperCase() || null])),
    bomOfLedger: new Map(ledgers.map((l) => [l.id, l.bom])),
  };
}

/** What these rows' BOMs and material are read from: the registry's orders of
 *  their SOIs and the closings they were born from — one round trip each. */
async function rowContext(rows: readonly { soi: string | null; ledgerId: number | null }[]) {
  const sois = [...new Set(rows.map((r) => (r.soi ?? "").trim()).filter(Boolean))];
  const ledgerIds = rows.map((r) => r.ledgerId).filter((id): id is number => id !== null);
  const [orders, ledgers] = await Promise.all([
    sois.length ? prisma.masterOrder.findMany({ where: { soi: { in: sois, mode: "insensitive" } }, select: { soi: true, bom: true } }) : Promise.resolve([]),
    ledgerIds.length ? prisma.handoverEntry.findMany({ where: { id: { in: ledgerIds } }, select: { id: true, bom: true, mo: true } }) : Promise.resolve([]),
  ]);
  return { soiBoms: soiIndex(orders), ...ledgerMaps(ledgers) };
}

/** A note as the log draws it. */
const noteView = (n: { id: number; text: string; at: Date; recordedBy: string | null; auto: boolean }): CloseoutNoteView =>
  ({ id: n.id, text: n.text, atISO: n.at.toISOString(), by: n.recordedBy, blockedItem: blockedItem(n.text), auto: n.auto });

const rowBomOf = (r: { fgCode: string; soi: string | null; ledgerId: number | null }, ctx: Awaited<ReturnType<typeof rowContext>>) =>
  closeoutRowBom(r.fgCode, r.ledgerId !== null ? ctx.bomOfLedger.get(r.ledgerId) : null, ctx.soiBoms[(r.soi ?? "").trim().toUpperCase()] ?? []);

/** Each row's BOM, the way the log reads it: the closing's, else the SOI's
 *  order, else the FG code's suffix (a top cover's suffix is its drawing
 *  code). One round trip for the orders and one for the closings. */
export async function resolveRowBoms(rows: readonly { fgCode: string; soi: string | null; ledgerId: number | null }[]): Promise<CloseoutRowBom[]> {
  const ctx = await rowContext(rows);
  return rows.map((r) => rowBomOf(r, ctx));
}

// ---- dashboard: what was logged, by day and product ----

/** Rows logged in the window OR closed in it — a row logged before the period
 *  and closed inside it counts among the period's closings. The doneAt window
 *  is a day wider each side; the aggregation filters by the factory's day. */
async function statRows(fromISO: string | null, toISO: string): Promise<CloseoutInsightRow[]> {
  const DAY = 24 * 60 * 60 * 1000;
  const from = fromISO ? parseISODate(fromISO) : null;
  const to = parseISODate(toISO)!;
  const rows = await prisma.closeoutEntry.findMany({
    where: {
      // both product lines together, like the log
      OR: [
        { date: { ...(from ? { gte: from } : {}), lt: new Date(to.getTime() + DAY) } },
        { doneAt: { ...(from ? { gte: new Date(from.getTime() - DAY) } : {}), lt: new Date(to.getTime() + 2 * DAY) } },
      ],
    },
    select: { date: true, product: true, qty: true, status: true, doneAt: true, fgCode: true, closeoutMo: true, soi: true, ledgerId: true },
  });
  const boms = await resolveRowBoms(rows);
  return rows.map((r, i) => ({
    dateISO: toISODate(r.date), product: r.product, qty: r.qty, status: r.status,
    doneISO: r.doneAt ? factoryDayISO(r.doneAt) : null,
    bom: closeoutRowBomLabel(boms[i]),
    hasMo: r.closeoutMo.trim() !== "",
  }));
}

/** The dashboard as drawn: the per-product numbers and the close-out insights. */
export type CloseoutDashboardView = CloseoutDashboardData & { insights: CloseoutInsights };

export async function getCloseoutDashboard(period: CloseoutPeriod, basis: CloseoutBasis = "closed", bom: string | null = null, compare: CloseoutCompare = "prev", product: CloseoutSeries | null = null): Promise<CloseoutDashboardView> {
  const prev = comparePeriod(period, compare);
  const [rows, prevRows] = await Promise.all([
    statRows(period.fromISO, period.toISO),
    prev ? statRows(prev.fromISO, prev.toISO) : Promise.resolve(null),
  ]);
  return { ...buildCloseoutDashboard(rows, period, prevRows, basis, bom, compare, product), insights: buildCloseoutInsights(rows, period, bom, product) };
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
    select: { id: true, line: true, date: true, soi: true, fgCode: true, product: true, closeoutMo: true, qty: true, status: true, source: true, ledgerId: true },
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
