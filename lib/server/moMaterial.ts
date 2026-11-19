import "server-only";
import type { Prisma, User } from "@prisma/client";
import { prisma } from "@/lib/db";
import { ITEM_PART } from "@/lib/domain/constants";
import { SHEET_ORDER_SELECT, firstDueByMo, inFillOrder } from "@/lib/domain/sheetOrder";
import {
  round4, specError,
  MO_MATERIAL_ITEMS, combineMaterialStates, entryMaterialState, extraCodeError, hasMaterialPart, normCode, plannedUnits,
  type ActualMode, type BomLine, type EntryMaterialState, type EntryLineIn,
} from "@/lib/domain/moMaterial";
import type { Item } from "@/lib/domain/constants";
import { round3 } from "@/lib/domain/material";
import { UserError } from "@/lib/server/errors";

// MATERIAL per order (lib/domain/moMaterial.ts has the rules): an order's
// BOM for a component as it was entered, the figures per unit
// typed for it, and the entries of what was made and what it took — read and
// written here for the monthly Plan Tracker's 🧱, the Material tab and the
// assistant.

const ORDER_SELECT = { ...SHEET_ORDER_SELECT, bom: true, soi: true, line: true, planQty: true, kva: true, rating: true, includedItems: true, excludedItems: true, ospCF: true, ospTC: true, ospTN: true, ospCB: true } as const;
type OrderRow = Prisma.MasterOrderGetPayload<{ select: typeof ORDER_SELECT }>;

export interface MoMaterialBomView {
  /** The order whose BOM this is — the order itself, or a sibling of the same BOM. */
  fromMo: string;
  setAtISO: string;
  setBy: string;
  lines: BomLine[];
}

export interface MoMaterialEntryView {
  id: number;
  mo: string;
  units: number;
  mode: ActualMode;
  batch: boolean;
  atISO: string;
  by: string;
  note: string | null;
  voided: boolean;
  voidedBy: string | null;
  /** "closed": a quantity closed on an MO, kept with what it took; "typed": entered by hand before the figures per order. */
  source: "typed" | "closed";
  /** The MO a closed quantity was closed on. */
  closedMo: string | null;
  lines: { code: string; name: string; actual: number; bomPerUnit: number }[];
}

/** One material an order's part takes now, per unit (MoMaterialSpec). */
export interface MoMaterialSpecView {
  code: string;
  name: string;
  perUnit: number;
  bomPerUnit: number;
  atISO: string;
  by: string;
}

export interface MoMaterialOrderView {
  mo: string;
  /** What the monthly plan asks the order to make of the component. */
  planned: number;
  /** The order's own BOM, when it has one (a sibling's otherwise stands in). */
  ownBom: boolean;
  /** The figures it takes now, per unit. */
  spec: MoMaterialSpecView[];
  /** The units closed: the units of its closings kept below. */
  closedQty: number;
  /** Those closings, each kept with the material it was closed with, newest first. */
  closings: MoMaterialEntryView[];
}

export interface MoMaterialItemView {
  item: Item;
  product: string;
  bom: MoMaterialBomView | null;
  /** The orders in the plan's fill order — one for an MO's popup, all of them for a BOM's. */
  orders: MoMaterialOrderView[];
}

export interface MoMaterialView {
  bom: string;
  soi: string | null;
  /** MOs asked for that are not transformer orders in the registry. */
  unknown: string[];
  items: MoMaterialItemView[];
}

const key = (mo: string) => normCode(mo);

async function ordersOf(mos: readonly string[]): Promise<OrderRow[]> {
  const keys = [...new Set(mos.map(key).filter(Boolean))];
  if (keys.length === 0) return [];
  return prisma.masterOrder.findMany({ where: { mo: { in: keys, mode: "insensitive" }, line: "TR" }, select: ORDER_SELECT });
}

/** The orders in the order a quantity typed on their BOM fills them. */
async function fillOrder(orders: readonly OrderRow[]): Promise<OrderRow[]> {
  const schedules = await prisma.planSchedule.findMany({ where: { mo: { in: orders.map((o) => o.mo) } }, select: { mo: true, ovenDate: true } });
  const byMo = new Map(orders.map((o) => [o.mo, o]));
  return inFillOrder(orders.map((o) => o.mo), orders, firstDueByMo(schedules)).map((mo) => byMo.get(mo)!);
}

type BomRow = Prisma.MoMaterialBomGetPayload<{ include: { lines: true } }>;

const bomView = (b: BomRow): MoMaterialBomView => ({
  fromMo: b.mo,
  setAtISO: b.setAt.toISOString(),
  setBy: b.setBy,
  lines: [...b.lines].sort((a, c) => a.sortOrder - c.sortOrder || a.code.localeCompare(c.code)).map((l) => ({ code: l.code, name: l.name, uom: l.uom, perUnit: l.perUnit })),
});

/** The BOM the orders are entered against: the first of them (fill order)
 *  with a BOM of its own that has lines, else a BOM of another order of
 *  the same BOM code, else the first BOM at all. */
async function referenceBom(orders: readonly OrderRow[], item: Item, bomCode: string): Promise<{ ref: BomRow | null; own: Set<string> }> {
  const reads = await prisma.moMaterialBom.findMany({ where: { item, mo: { in: orders.map((o) => key(o.mo)) } }, include: { lines: true } });
  const byMo = new Map(reads.map((r) => [r.mo, r]));
  const own = new Set(reads.filter((r) => r.lines.length > 0).map((r) => r.mo));
  for (const o of orders) {
    const r = byMo.get(key(o.mo));
    if (r && r.lines.length > 0) return { ref: r, own };
  }
  if (bomCode) {
    // a BOM with lines stands in
    const sibling = await prisma.moMaterialBom.findFirst({ where: { item, bom: bomCode, lines: { some: {} } }, include: { lines: true }, orderBy: { setAt: "desc" } });
    if (sibling && sibling.lines.length > 0) return { ref: sibling, own };
  }
  return { ref: orders.map((o) => byMo.get(key(o.mo))).find(Boolean) ?? null, own };
}

type EntryRow = Prisma.MoMaterialEntryGetPayload<{ include: { lines: true } }>;

const entryView = (e: EntryRow): MoMaterialEntryView => ({
  id: e.id,
  mo: e.mo,
  units: e.units,
  mode: e.mode === "total" ? "total" : "unit",
  batch: !!e.batchId,
  atISO: e.at.toISOString(),
  by: e.by,
  note: e.note,
  voided: !!e.voidedAt,
  voidedBy: e.voidedBy,
  source: e.source === "closed" ? "closed" : "typed",
  closedMo: e.closedMo,
  lines: e.lines.map((l) => ({ code: l.code, name: l.name, actual: l.actual, bomPerUnit: l.bomPerUnit })),
});

/** An order × component's closings, and the units they closed between them. */
const closingsOf = (rows: readonly EntryRow[]) => ({ closedQty: round3(rows.reduce((n, e) => n + e.units, 0)), closings: rows.map(entryView) });

const specView = (l: { code: string; name: string; perUnit: number; bomPerUnit: number; at: Date; by: string }): MoMaterialSpecView => ({ code: l.code, name: l.name, perUnit: l.perUnit, bomPerUnit: l.bomPerUnit, atISO: l.at.toISOString(), by: l.by });

/** The popup's data: for each component asked, the BOM the orders are
 *  entered against and each order's plan, figures per unit and closings. */
export async function getMoMaterial(mos: readonly string[], items: readonly string[]): Promise<MoMaterialView> {
  const wanted = [...new Set(items)].filter(hasMaterialPart);
  const found = await ordersOf(mos);
  const orders = await fillOrder(found);
  const known = new Set(found.map((o) => key(o.mo)));
  const unknown = [...new Set(mos.map(key))].filter((m) => m && !known.has(m));
  const bomCode = orders[0]?.bom ?? "";
  const keys = orders.map((o) => key(o.mo));
  const [specs, closings] = orders.length && wanted.length
    ? await Promise.all([
        prisma.moMaterialSpec.findMany({ where: { mo: { in: keys }, item: { in: wanted } }, orderBy: { code: "asc" } }),
        prisma.moMaterialEntry.findMany({ where: { mo: { in: keys }, item: { in: wanted }, source: "closed", voidedAt: null }, include: { lines: true }, orderBy: [{ at: "desc" }, { id: "desc" }] }),
      ])
    : [[], []];
  const view = await Promise.all(wanted.map(async (item): Promise<MoMaterialItemView> => {
    const { ref, own } = await referenceBom(orders, item, bomCode);
    return {
      item,
      product: ITEM_PART[item].product,
      bom: ref ? bomView(ref) : null,
      orders: orders.map((o) => ({
        mo: o.mo,
        planned: plannedUnits(o, item),
        ownBom: own.has(key(o.mo)),
        spec: specs.filter((x) => x.mo === key(o.mo) && x.item === item).map(specView),
        ...closingsOf(closings.filter((e) => e.mo === key(o.mo) && e.item === item)),
      })),
    };
  }));
  return { bom: bomCode, soi: orders[0]?.soi ?? null, unknown, items: view };
}

// ---- the figures each order takes now ----

export interface MoMaterialSetInput {
  /** One order, or every order of a BOM — each takes the same figures. */
  mos: string[];
  item: string;
  /** The codes to set (per unit) or to clear (null) — the others stay as they are. */
  lines: EntryLineIn[];
  /** The names of materials typed in that are not on the BOM, by code. */
  names?: Record<string, string>;
}

/** A figure as it was before a save — what an undo puts back. */
export interface MoMaterialFigureBefore { mo: string; code: string; perUnit: number | null; name: string; bomPerUnit: number }

/** What a save changed on each order. */
export interface MoMaterialSetResult {
  mos: string[];
  before: MoMaterialFigureBefore[];
}

const LOCK = 1297042465; // "MoMa" — one order's figures at a time

/**
 * Set the material per unit of a component on one order or on every order
 * of a BOM: each code given takes the figure (null clears it); the codes not
 * given stay as they are. In one transaction, each order × component locked.
 */
export async function setMoMaterial(input: MoMaterialSetInput, user: Pick<User, "id" | "name">): Promise<MoMaterialSetResult> {
  if (!hasMaterialPart(input.item)) throw new UserError("Pick a component with a material part.");
  const item: Item = input.item;
  const asked = [...new Set(input.mos.map(key).filter(Boolean))];
  if (asked.length === 0) throw new UserError("Pick the MO the material is for.");
  if (asked.length > 200) throw new UserError("Too many MOs at once.");
  const err = specError(input.lines);
  if (err) throw new UserError(err);
  const found = await ordersOf(asked);
  if (found.length !== asked.length) throw new UserError(`Not a transformer order in the registry: ${asked.filter((m) => !found.some((o) => key(o.mo) === m)).join(", ")}.`);
  if (new Set(found.map((o) => o.bom)).size > 1) throw new UserError("The MOs are of different BOMs — set each BOM on its own.");
  const { ref } = await referenceBom(found, item, found[0].bom);
  // the BOM's codes carry their rate; a material not on it (a substitute, a
  // part with no BOM yet) is set with its own code and no rate
  const perUnitOf = new Map((ref?.lines ?? []).map((l) => [normCode(l.code), l]));
  for (const l of input.lines) {
    if (l.value === null || perUnitOf.has(normCode(l.code))) continue;
    const bad = extraCodeError(l.code);
    if (bad) throw new UserError(bad);
  }
  const nameOf = (code: string) => perUnitOf.get(code)?.name ?? (input.names?.[code] ?? input.names?.[normCode(code)] ?? "").trim().slice(0, 120);
  const lines = input.lines.map((l) => ({ code: normCode(l.code), value: l.value === null ? null : round4(l.value) }));
  const at = new Date();

  return prisma.$transaction(async (tx) => {
    const sorted = [...found].sort((a, b) => key(a.mo).localeCompare(key(b.mo)));
    for (const o of sorted) {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(${LOCK}::int, hashtext(${key(o.mo) + "|" + item})::int)`;
    }
    const was = await tx.moMaterialSpec.findMany({ where: { mo: { in: sorted.map((o) => key(o.mo)) }, item, code: { in: lines.map((l) => l.code) } }, select: { mo: true, code: true, perUnit: true, name: true, bomPerUnit: true } });
    const before: MoMaterialSetResult["before"] = [];
    for (const o of sorted) {
      const mo = key(o.mo);
      for (const l of lines) {
        const prev = was.find((w) => w.mo === mo && w.code === l.code);
        if ((prev?.perUnit ?? null) === l.value) continue;
        before.push({ mo, code: l.code, perUnit: prev?.perUnit ?? null, name: prev?.name ?? "", bomPerUnit: prev?.bomPerUnit ?? 0 });
        if (l.value === null) {
          await tx.moMaterialSpec.deleteMany({ where: { mo, item, code: l.code } });
        } else {
          const data = { name: nameOf(l.code), bomPerUnit: perUnitOf.get(l.code)?.perUnit ?? 0, perUnit: l.value, byId: user.id, by: user.name, at };
          await tx.moMaterialSpec.upsert({ where: { mo_item_code: { mo, item, code: l.code } }, create: { mo, item, code: l.code, ...data }, update: data });
        }
      }
    }
    return { mos: sorted.map((o) => key(o.mo)), before };
  });
}

/** Put back what a save changed (setMoMaterial's `before`) — the assistant's undo. */
export async function restoreMoMaterial(item: string, before: readonly MoMaterialFigureBefore[], user: Pick<User, "id" | "name">): Promise<void> {
  if (!hasMaterialPart(item)) throw new UserError("Pick a component with a material part.");
  await prisma.$transaction(async (tx) => {
    for (const b of before) {
      const mo = key(b.mo), code = normCode(b.code);
      if (b.perUnit === null) { await tx.moMaterialSpec.deleteMany({ where: { mo, item, code } }); continue; }
      const data = { perUnit: b.perUnit, name: b.name.slice(0, 120), bomPerUnit: b.bomPerUnit, by: user.name, byId: user.id, at: new Date() };
      await tx.moMaterialSpec.upsert({ where: { mo_item_code: { mo, item, code } }, create: { mo, item, code, ...data }, update: data });
    }
  });
}

/** Take a mistaken entry typed by hand back — kept, marked removed with who
 *  removed it. A closed quantity stays as it was closed. */
export async function voidMoMaterialEntry(id: number, user: Pick<User, "name">): Promise<{ mo: string; item: string; units: number }> {
  const e = await prisma.moMaterialEntry.findUnique({ where: { id }, select: { id: true, mo: true, item: true, units: true, voidedAt: true, source: true } });
  if (!e) throw new UserError("This entry is no longer there — reopen the popup.");
  if (e.source === "closed") throw new UserError("This is a closed quantity — it stays as it was closed.");
  if (e.voidedAt) throw new UserError("This entry is already removed.");
  const r = await prisma.moMaterialEntry.updateMany({ where: { id, voidedAt: null }, data: { voidedAt: new Date(), voidedBy: user.name } });
  if (r.count === 0) throw new UserError("This entry is already removed.");
  return { mo: e.mo, item: e.item, units: e.units };
}

// ---- the Material tab: every entry ----

/** An entry as the Material tab lists it: the order's project, the part and
 *  how many orders a BOM-wide entry was spread over. */
export interface MaterialLogEntry extends MoMaterialEntryView {
  item: string;
  product: string;
  bom: string;
  soi: string | null;
  customer: string | null;
  /** Entries typed once for a whole BOM: how many orders it was spread over (1 when not). */
  batchSize: number;
  voidedAtISO: string | null;
}

/** The newest entries this many at most — the tab's filters work on them in the browser. */
export const MATERIAL_LOG_TAKE = 5000;

export async function getMaterialLog(): Promise<{ entries: MaterialLogEntry[]; truncated: boolean }> {
  const rows = await prisma.moMaterialEntry.findMany({ include: { lines: { orderBy: { code: "asc" } } }, orderBy: [{ at: "desc" }, { id: "desc" }], take: MATERIAL_LOG_TAKE + 1 });
  const truncated = rows.length > MATERIAL_LOG_TAKE;
  const kept = truncated ? rows.slice(0, MATERIAL_LOG_TAKE) : rows;
  const mos = [...new Set(kept.map((e) => e.mo))];
  const batches = [...new Set(kept.map((e) => e.batchId).filter(Boolean))];
  const [orders, sizes] = await Promise.all([
    mos.length ? prisma.masterOrder.findMany({ where: { mo: { in: mos, mode: "insensitive" } }, select: { mo: true, soi: true, customer: true, bom: true } }) : [],
    batches.length ? prisma.moMaterialEntry.groupBy({ by: ["batchId"], where: { batchId: { in: batches } }, _count: { _all: true } }) : [],
  ]);
  const order = new Map(orders.map((o) => [key(o.mo), o]));
  const size = new Map(sizes.map((g) => [g.batchId, g._count._all]));
  return {
    truncated,
    entries: kept.map((e) => {
      const o = order.get(key(e.mo));
      return {
        ...entryView(e),
        item: e.item,
        product: hasMaterialPart(e.item) ? ITEM_PART[e.item].product : e.item,
        bom: e.bom || o?.bom || "",
        soi: o?.soi ?? null,
        customer: o?.customer ?? null,
        batchSize: e.batchId ? (size.get(e.batchId) ?? 1) : 1,
        voidedAtISO: e.voidedAt?.toISOString() ?? null,
      };
    }),
  };
}

/** Every material code a BOM or an entry carried, with its name — what
 *  the popup suggests for a material not on the BOM. */
export async function knownMaterialList(): Promise<{ code: string; name: string }[]> {
  const [bom, entry] = await Promise.all([
    prisma.moMaterialBomLine.findMany({ select: { code: true, name: true }, distinct: ["code"] }),
    prisma.moMaterialEntryLine.findMany({ select: { code: true, name: true }, distinct: ["code"] }),
  ]);
  const by = new Map<string, string>();
  for (const l of [...bom, ...entry]) if (!by.get(l.code)) by.set(l.code, l.name);
  return [...by.entries()].map(([code, name]) => ({ code, name })).sort((a, b) => a.code.localeCompare(b.code));
}

/** pairMaterialStates' key: "MO|item". */
const pairKey = (mo: string, item: string) => `${key(mo)}|${item}`;

/**
 * The material set for each order × component (entryMaterialState),
 * keyed "MO|item" — every code its figures per unit carry (MoMaterialSpec),
 * against the order's BOM (its own, else a sibling's of the
 * same BOM code). The Plan Tracker's 🧱 reads it.
 */
export async function pairMaterialStates(pairsIn: readonly { mo: string; item: string }[]): Promise<Map<string, EntryMaterialState>> {
  const pairs = pairsIn.map((p) => ({ mo: key(p.mo), item: p.item })).filter((p) => p.mo);
  const mos = [...new Set(pairs.map((p) => p.mo))];
  const [entries, ownBoms, orders] = mos.length
    ? await Promise.all([
        prisma.moMaterialSpec.findMany({ where: { mo: { in: mos } }, select: { mo: true, item: true, code: true } }),
        prisma.moMaterialBom.findMany({ where: { mo: { in: mos } }, select: { mo: true, item: true, bom: true, lines: { select: { code: true } } } }),
        prisma.masterOrder.findMany({ where: { mo: { in: mos, mode: "insensitive" } }, select: { mo: true, bom: true } }),
      ])
    : [[], [], []];
  const pk = (mo: string, item: string) => `${mo}|${item}`;
  const entered = new Map<string, Set<string>>();
  for (const e of entries) {
    const set = entered.get(pk(e.mo, e.item)) ?? new Set<string>();
    set.add(normCode(e.code));
    entered.set(pk(e.mo, e.item), set);
  }
  type Read = { lines: { code: string }[] };
  const bomOf = new Map<string, Read>(ownBoms.filter((b) => b.lines.length).map((b) => [pk(b.mo, b.item), b]));
  // a sibling's BOM stands in for an order with none of its own, as on the popup
  const codeOf = new Map(orders.map((o) => [key(o.mo), o.bom]));
  const wantSibling = [...new Set(pairs.filter((p) => !bomOf.has(pk(p.mo, p.item)) && codeOf.get(p.mo)).map((p) => `${codeOf.get(p.mo)}|${p.item}`))];
  const siblings = new Map<string, Read>();
  if (wantSibling.length) {
    const reads = await prisma.moMaterialBom.findMany({
      where: { OR: wantSibling.map((s) => { const [bom, item] = s.split("|"); return { bom, item }; }), lines: { some: {} } },
      select: { bom: true, item: true, setAt: true, lines: { select: { code: true } } },
      orderBy: { setAt: "desc" },
    });
    for (const r of reads) if (!siblings.has(`${r.bom}|${r.item}`)) siblings.set(`${r.bom}|${r.item}`, r);
  }
  const out = new Map<string, EntryMaterialState>();
  for (const p of pairs) {
    const read = bomOf.get(pk(p.mo, p.item)) ?? siblings.get(`${codeOf.get(p.mo) ?? ""}|${p.item}`);
    const bom = read ? read.lines.map((l) => normCode(l.code)) : [];
    out.set(pairKey(p.mo, p.item), entryMaterialState(entered.get(pk(p.mo, p.item)) ?? new Set(), bom));
  }
  return out;
}

/** The Plan Tracker's 🧱 of each order: its components with a material part
 *  that it makes (eligible, not N/A), each read with pairMaterialStates and
 *  folded into one mark (combineMaterialStates), keyed by the order's MO. */
export async function trackerMaterialMarks(
  rows: readonly { mo: string; items: Partial<Record<string, { eligible: boolean; excluded: boolean }>> }[],
): Promise<Record<string, EntryMaterialState>> {
  const itemsOf = (r: (typeof rows)[number]) => MO_MATERIAL_ITEMS.filter((it) => r.items[it]?.eligible && !r.items[it]?.excluded);
  const states = await pairMaterialStates(rows.flatMap((r) => itemsOf(r).map((item) => ({ mo: r.mo, item }))));
  const out: Record<string, EntryMaterialState> = {};
  for (const r of rows) {
    const mark = combineMaterialStates(itemsOf(r).map((it) => states.get(`${key(r.mo)}|${it}`) ?? "missing"));
    if (mark) out[r.mo] = mark;
  }
  return out;
}
