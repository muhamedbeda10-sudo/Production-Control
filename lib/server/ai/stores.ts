import "server-only";
import type { AiStore, AiStoreRow, Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import {
  AI_STORE_LIMITS, storeColumnsOf, storeRowDataOf, storesText,
  type StoreColumn, type StoreRowData,
} from "@/lib/domain/aiStores";

// The assistant's own tables (lib/domain/aiStores.ts): their reads, and the
// writes its tools make (lib/server/ai/tools/stores.ts) — every one checked by
// the tool's area key first (AI — its own tables), each leaving a revision.

export interface StoreDef {
  id: number;
  name: string;
  about: string;
  rules: string;
  columns: StoreColumn[];
  active: boolean;
  updatedBy: string;
  updatedAt: string;
}

export interface StoreRow {
  id: number;
  data: StoreRowData;
  updatedBy: string;
  updatedAt: string;
}

export const defOf = (s: AiStore): StoreDef => ({
  id: s.id, name: s.name, about: s.about, rules: s.rules, columns: storeColumnsOf(s.columns), active: s.active,
  updatedBy: s.updatedBy, updatedAt: s.updatedAt.toISOString(),
});

export type StoreListItem = StoreDef & { rowCount: number };

/** Every store, the ones in use first, with how many rows each holds. */
export async function listStores(o: { archived?: boolean } = {}): Promise<StoreListItem[]> {
  const rows = await prisma.aiStore.findMany({
    where: o.archived ? {} : { active: true },
    orderBy: [{ active: "desc" }, { name: "asc" }],
    include: { _count: { select: { rows: true } } },
  });
  return rows.map((s) => ({ ...defOf(s), rowCount: s._count.rows }));
}

/** A store by its #id or its name (any case) — active or retired. */
export async function findStore(ref: number | string): Promise<StoreDef | null> {
  if (typeof ref === "number") {
    const s = await prisma.aiStore.findUnique({ where: { id: ref } });
    return s ? defOf(s) : null;
  }
  const raw = ref.trim().replace(/^#/, "");
  if (/^\d+$/.test(raw)) return findStore(Number(raw));
  const s = await prisma.aiStore.findFirst({ where: { name: { equals: raw, mode: "insensitive" } } });
  return s ? defOf(s) : null;
}

const rowOf = (r: AiStoreRow): StoreRow => ({ id: r.id, data: storeRowDataOf(r.data), updatedBy: r.updatedBy, updatedAt: r.updatedAt.toISOString() });

export async function storeRows(storeId: number): Promise<StoreRow[]> {
  return (await prisma.aiStoreRow.findMany({ where: { storeId }, orderBy: { id: "asc" }, take: AI_STORE_LIMITS.rowsPerStore })).map(rowOf);
}

export async function rowsById(storeId: number, ids: readonly number[]): Promise<StoreRow[]> {
  return (await prisma.aiStoreRow.findMany({ where: { storeId, id: { in: [...ids] } }, orderBy: { id: "asc" } })).map(rowOf);
}

/** Every key a row of the store holds a value under — a taken-off column's
 *  too, so a new column never takes its key. */
export async function usedKeys(storeId: number): Promise<string[]> {
  const rows = await prisma.$queryRaw<{ k: string }[]>`SELECT DISTINCT jsonb_object_keys("data") AS k FROM "AiStoreRow" WHERE "storeId" = ${storeId}`;
  return rows.map((r) => r.k);
}

/** Another store already called so (any case, retired ones too), or null. */
export async function nameClash(name: string, exceptId?: number): Promise<StoreDef | null> {
  // by name alone: a store called "2026" is not store #2026
  const s = await prisma.aiStore.findFirst({ where: { name: { equals: name.trim(), mode: "insensitive" }, ...(exceptId ? { id: { not: exceptId } } : {}) } });
  return s ? defOf(s) : null;
}

export const clashError = (s: StoreDef) => `There is a store "${s.name}" already (#${s.id}${s.active ? "" : ", retired — bring it back with set_ai_store_active"}).`;

/** The stores in use, as the assistant is told them ("" when there is none). */
export async function getStoresText(): Promise<string> {
  try {
    const rows = await prisma.aiStore.findMany({ where: { active: true }, orderBy: { id: "asc" } });
    return storesText(rows.map(defOf));
  } catch (e) {
    // a question still gets answered without the stores
    console.error("AI: could not read the stores", e);
    return "";
  }
}

const json = (v: unknown) => v as Prisma.InputJsonValue;
const defSnap = (s: { name: string; about: string; rules: string; columns: unknown; active: boolean }) => json({ name: s.name, about: s.about, rules: s.rules, columns: s.columns, active: s.active });

type Result<T = object> = ({ ok: true } & T) | { ok: false; error: string };

export async function createStore(i: { name: string; about: string; rules: string; columns: StoreColumn[] }, by: string): Promise<Result<{ id: number }>> {
  const [count, clash] = await Promise.all([prisma.aiStore.count(), nameClash(i.name)]);
  if (count >= AI_STORE_LIMITS.stores) return { ok: false, error: `There are ${AI_STORE_LIMITS.stores} stores already, the retired ones counted — delete one the plant no longer needs (delete_ai_store), or bring a retired one back and reuse it.` };
  if (clash) return { ok: false, error: clashError(clash) };
  const s = await prisma.$transaction(async (tx) => {
    const s = await tx.aiStore.create({ data: { name: i.name, about: i.about, rules: i.rules, columns: json(i.columns), createdBy: by, updatedBy: by } });
    await tx.aiStoreRevision.create({ data: { storeId: s.id, action: "create", after: defSnap(s), by } });
    return s;
  });
  return { ok: true, id: s.id };
}

/** A deleted store as it was — what its undo puts back. */
export interface DeletedStore {
  def: StoreDef;
  rows: { id: number; data: StoreRowData }[];
}

/** Delete a store and every row of it; its history stays (AiStoreRevision),
 *  with the store as it was. */
export async function deleteStore(id: number, by: string): Promise<Result<DeletedStore>> {
  return prisma.$transaction(async (tx) => {
    const s = await tx.aiStore.findUnique({ where: { id }, include: { rows: { orderBy: { id: "asc" } } } });
    if (!s) return { ok: false as const, error: `There is no store #${id}.` };
    await tx.aiStore.delete({ where: { id } }); // its rows go with it (cascade)
    await tx.aiStoreRevision.create({ data: { storeId: id, action: "delete-store", before: json({ ...(defSnap(s) as object), rows: s.rows.length }), by } });
    return { ok: true as const, def: defOf(s), rows: s.rows.map((r) => ({ id: r.id, data: storeRowDataOf(r.data) })) };
  }, BULK);
}

/** Put a deleted store back under its own #id, with its rows under theirs. */
export async function restoreDeletedStore(d: DeletedStore, by: string): Promise<Result> {
  if (await prisma.aiStore.findUnique({ where: { id: d.def.id }, select: { id: true } })) return { ok: false, error: `Store #${d.def.id} is there already.` };
  const clash = await nameClash(d.def.name);
  if (clash) return { ok: false, error: clashError(clash) };
  await prisma.$transaction(async (tx) => {
    await tx.aiStore.create({ data: { id: d.def.id, name: d.def.name, about: d.def.about, rules: d.def.rules, columns: json(d.def.columns), active: d.def.active, createdBy: by, updatedBy: by } });
    if (d.rows.length) await tx.aiStoreRow.createMany({ data: d.rows.map((r) => ({ id: r.id, storeId: d.def.id, data: json(r.data), createdBy: by, updatedBy: by })) });
    await tx.aiStoreRevision.create({ data: { storeId: d.def.id, action: "undelete-store", after: json({ ...(defSnap(d.def) as object), rows: d.rows.length }), by } });
  }, BULK);
  return { ok: true };
}

/** Rewrite a store's definition — name, about, rules, columns, in use or retired. */
export async function updateStore(id: number, next: { name: string; about: string; rules: string; columns: StoreColumn[]; active: boolean }, by: string): Promise<Result> {
  const before = await prisma.aiStore.findUnique({ where: { id } });
  if (!before) return { ok: false, error: `There is no store #${id}.` };
  const clash = next.name.toLowerCase() !== before.name.toLowerCase() ? await nameClash(next.name, id) : null;
  if (clash) return { ok: false, error: clashError(clash) };
  await prisma.$transaction(async (tx) => {
    const s = await tx.aiStore.update({ where: { id }, data: { name: next.name, about: next.about, rules: next.rules, columns: json(next.columns), active: next.active, updatedBy: by } });
    const action = before.active === next.active ? "update" : next.active ? "restore" : "retire";
    await tx.aiStoreRevision.create({ data: { storeId: id, action, before: defSnap(before), after: defSnap(s), by } });
  });
  return { ok: true };
}

/** Many rows in one go — kept to a few statements, with room for a slow link. */
const BULK = { timeout: 30_000, maxWait: 10_000 } as const;

/** Add rows (or put removed ones back under their own ids). */
export async function addRows(storeId: number, rows: readonly { id?: number; data: StoreRowData }[], by: string): Promise<Result<{ ids: number[] }>> {
  return prisma.$transaction(async (tx) => {
    const have = await tx.aiStoreRow.count({ where: { storeId } });
    if (have + rows.length > AI_STORE_LIMITS.rowsPerStore) return { ok: false as const, error: `A store holds at most ${AI_STORE_LIMITS.rowsPerStore} rows — it has ${have}.` };
    const back = rows.flatMap((r) => (r.id !== undefined ? [r.id] : []));
    if (back.length) {
      const there = await tx.aiStoreRow.findFirst({ where: { id: { in: back } }, select: { id: true } });
      if (there) return { ok: false as const, error: `Row #${there.id} is there already.` };
    }
    const made = await tx.aiStoreRow.createManyAndReturn({
      data: rows.map((r) => ({ ...(r.id !== undefined ? { id: r.id } : {}), storeId, data: json(r.data), createdBy: by, updatedBy: by })),
      select: { id: true, data: true },
    });
    made.sort((a, b) => a.id - b.id);
    const restored = new Set(back);
    await tx.aiStoreRevision.createMany({ data: made.map((r) => ({ storeId, rowId: r.id, action: restored.has(r.id) ? "restore-row" : "add-row", after: json(r.data), by })) });
    await tx.aiStore.update({ where: { id: storeId }, data: { updatedBy: by } });
    return { ok: true as const, ids: made.map((r) => r.id) };
  }, BULK);
}

/** Set rows' values — each the whole data it ends with. */
export async function setRows(storeId: number, rows: readonly { id: number; data: StoreRowData }[], by: string): Promise<Result> {
  return prisma.$transaction(async (tx) => {
    const before = new Map((await tx.aiStoreRow.findMany({ where: { storeId, id: { in: rows.map((r) => r.id) } } })).map((r) => [r.id, r]));
    const missing = rows.find((r) => !before.has(r.id));
    if (missing) return { ok: false as const, error: `Row #${missing.id} is not in this store.` };
    for (const r of rows) await tx.aiStoreRow.update({ where: { id: r.id }, data: { data: json(r.data), updatedBy: by } });
    await tx.aiStoreRevision.createMany({ data: rows.map((r) => ({ storeId, rowId: r.id, action: "update-row", before: json(before.get(r.id)!.data), after: json(r.data), by })) });
    await tx.aiStore.update({ where: { id: storeId }, data: { updatedBy: by } });
    return { ok: true as const };
  }, BULK);
}

export async function deleteRows(storeId: number, ids: readonly number[], by: string): Promise<Result<{ removed: { id: number; data: StoreRowData }[] }>> {
  return prisma.$transaction(async (tx) => {
    const rows = await tx.aiStoreRow.findMany({ where: { storeId, id: { in: [...ids] } }, orderBy: { id: "asc" } });
    if (rows.length !== new Set(ids).size) return { ok: false as const, error: "Some of those rows are not in this store any more." };
    await tx.aiStoreRow.deleteMany({ where: { storeId, id: { in: rows.map((r) => r.id) } } });
    await tx.aiStoreRevision.createMany({ data: rows.map((r) => ({ storeId, rowId: r.id, action: "delete-row", before: json(r.data), by })) });
    await tx.aiStore.update({ where: { id: storeId }, data: { updatedBy: by } });
    return { ok: true as const, removed: rows.map((r) => ({ id: r.id, data: storeRowDataOf(r.data) })) };
  }, BULK);
}
