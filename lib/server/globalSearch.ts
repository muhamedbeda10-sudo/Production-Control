import "server-only";
import { prisma } from "@/lib/db";
import { engineOrders } from "./tracking";
import { SEARCH_MIN, type SearchCode, type SearchMaterial, type SearchOrder } from "@/lib/domain/globalSearch";

// The registry's side of the search that opens from anywhere
// (components/GlobalSearch.tsx, through app/api/search): the orders that hold
// the text in their MO, SOI, BOM — and customer, for whoever may read it —
// and how many orders carry each code that holds it — and the materials that
// hold it in their code or name: the ones the material entries took.
// Read-only, both lines.

/** The longest text the search reads — a code or an MO is far shorter. */
const MAX_TEXT = 60;
/** The orders read that START with the text, and the ones that only hold it. */
const READ_STARTS = 30;
const READ_HOLDS = 40;
/** The code × line × status groups read for the Codes list. */
const READ_CODES = 200;
/** The code × name groups of the material entries read. */
const READ_ENTRY_CODES = 80;

const SELECT = { mo: true, bom: true, soi: true, customer: true, status: true, line: true } as const;
// open orders first ("open" sorts after "closed"), the newest of them first
const ORDER = [{ status: "desc" as const }, { id: "desc" as const }];

/** `customers`: the account may read the customer of an order (it sees the
 *  Plan Tracker or the Orders Registry) — else the text is not matched on it
 *  and it is not sent. `material`: it sees the Material tab's entries — a
 *  material is read only when it does. */
export async function searchRegistry(
  text: string,
  { customers, material = false }: { customers: boolean; material?: boolean },
): Promise<{ orders: SearchOrder[]; codes: SearchCode[]; materials: SearchMaterial[] }> {
  const q = text.trim().slice(0, MAX_TEXT);
  if (q.length < SEARCH_MIN) return { orders: [], codes: [], materials: [] };
  const holds = { contains: q, mode: "insensitive" as const };
  // a name is matched word by word ("sheet 5mm"), a code as typed
  const words = q.split(/\s+/).filter(Boolean);
  const named = { OR: [{ code: holds }, { AND: words.map((w) => ({ name: { contains: w, mode: "insensitive" as const } })) }] };
  const fields = customers ? (["mo", "soi", "bom", "customer"] as const) : (["mo", "soi", "bom"] as const);
  const by = (how: "startsWith" | "contains") => fields.map((f) => ({ [f]: { [how]: q, mode: "insensitive" as const } }));
  // the closest matches are read on their own: a short text that hundreds of
  // orders hold must not push the one order it names off the end of the read
  const [engine, starts, rest, groups, taken] = await Promise.all([
    // the Plan Tracker's own orders (the sheet's plans counted by the engine, 09-12); the old registry is empty since
    engineOrders().catch(() => []),
    prisma.masterOrder.findMany({ where: { OR: by("startsWith") }, select: SELECT, orderBy: ORDER, take: READ_STARTS }),
    prisma.masterOrder.findMany({ where: { OR: by("contains") }, select: SELECT, orderBy: ORDER, take: READ_HOLDS }),
    prisma.masterOrder.groupBy({
      by: ["bom", "line", "status"],
      where: { bom: holds },
      _count: { _all: true },
      orderBy: { bom: "asc" },
      take: READ_CODES,
    }),
    // the entries still standing: a removed one took nothing
    material
      ? prisma.moMaterialEntryLine.groupBy({
          by: ["code", "name"],
          where: { ...named, entry: { voidedAt: null } },
          _count: { _all: true },
          // the most taken first: a broad text keeps the materials that matter
          orderBy: [{ _count: { code: "desc" } }, { code: "asc" }],
          take: READ_ENTRY_CODES,
        })
      : [],
  ]);
  const low = q.toLowerCase(), has = (v: string | null) => !!v && v.toLowerCase().includes(low);
  const sheet = engine.filter((o) => has(o.mo) || has(o.soi) || has(o.bom)).map((o) => ({ ...o, customer: null }));
  const sheetCodes = new Map<string, SearchCode>();
  for (const o of engine) {
    if (!has(o.bom)) continue;
    const k = `${o.bom}|${o.line}|${o.status}`;
    const c = sheetCodes.get(k) ?? sheetCodes.set(k, { bom: o.bom, line: o.line, status: o.status, count: 0 }).get(k)!;
    c.count++;
  }
  const seen = new Set<string>();
  const orders = [...sheet, ...starts, ...rest]
    .filter((o) => !seen.has(o.mo) && !!seen.add(o.mo))
    .map((o) => (customers ? o : { ...o, customer: null }));
  return {
    orders,
    codes: [...sheetCodes.values(), ...groups.map((g) => ({ bom: g.bom, line: g.line, status: g.status, count: g._count._all }))],
    materials: taken.map((g) => ({ code: g.code, name: g.name, entries: g._count._all })),
  };
}
