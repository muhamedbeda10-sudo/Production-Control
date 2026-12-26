// Where the orders on screen stand and what holds them (#1318): their size or product, the station that holds each and
// the component it is held by, as By order lists them. Orders are counted, nothing else. Pure.
import { HELD_LABEL, HELD_ORDER, type HeldAt } from "./orderBoard";
import { rowKeyOf, type OrderRow } from "./orderList";

type Row = Pick<OrderRow, "mo" | "months" | "bom" | "kva" | "held" | "heldPart" | "late" | "waits">;
type Tone = "danger" | "warning" | "success";
export interface OrderFlow {
  /** The finding in words. */ title: string;
  nodes: { id: string; column: 0 | 1 | 2; name: string; under?: string; tone?: Tone }[];
  links: { from: string; to: string; rows: string[]; tone: Tone }[];
}

/** How many sizes and components are named before the rest stand together. */
const NAMED = 7;
/** What an order waits for that no component holds. */
const NO_PART: Partial<Record<HeldAt, string>> = { idle: "Its first cutting", made: "Area 2 to receive it", hold: "Its release" };

function named(keys: readonly string[], rest: string): (key: string) => string {
  const n = new Map<string, number>();
  for (const k of keys) n.set(k, (n.get(k) ?? 0) + 1);
  const top = [...n].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], "en", { numeric: true })).slice(0, n.size > NAMED ? NAMED - 1 : NAMED);
  const kept = new Set(top.map(([k]) => k));
  return (k) => (kept.has(k) ? k : rest);
}

export function orderFlowOf(rows: readonly Row[], kindName: (kva: string) => string): OrderFlow {
  const kind = (r: Row) => (r.kva ? kindName(r.kva) : "Not said"), part = (r: Row) => r.heldPart || NO_PART[r.held] || "Not said";
  const kinds = named(rows.map(kind), "Other sizes and products"), parts = named(rows.map(part), "Other components");
  const late = new Map<HeldAt, number>(), nodes = new Map<string, OrderFlow["nodes"][number]>(), links = new Map<string, OrderFlow["links"][number]>(), short = new Map<string, number>();
  for (const r of rows) if (r.late) late.set(r.held, (late.get(r.held) ?? 0) + 1);
  const most = Math.max(0, ...late.values()), toneOf = (h: HeldAt): Tone => { const n = late.get(h) ?? 0; return !n ? "success" : n === most ? "danger" : "warning"; };
  const add = (from: string, to: string, row: string, tone: Tone) => { const k = `${from}>${to}`, had = links.get(k); if (had) had.rows.push(row); else links.set(k, { from, to, rows: [row], tone }); };
  for (const h of HELD_ORDER) for (const r of rows) {
    if (r.held !== h) continue;
    const a = `kind|${kinds(kind(r))}`, b = `held|${h}`, c = `part|${parts(part(r))}`, tone = toneOf(h), key = rowKeyOf(r);
    nodes.set(a, { id: a, column: 0, name: a.slice(5) }).set(b, { id: b, column: 1, name: HELD_LABEL[h], tone }).set(c, { id: c, column: 2, name: c.slice(5) });
    add(a, b, key, tone); add(b, c, key, tone);
    if (r.waits) short.set(c, (short.get(c) ?? 0) + 1);
  }
  for (const [id, n] of short) nodes.get(id)!.under = `${n} for a missing part`;
  return { title: titleOf(rows, part), nodes: [...nodes.values()], links: [...links.values()] };
}

/** "12 of 50 orders are held at shot blasting, 7 of them by the top cover". */
function titleOf(rows: readonly Row[], part: (r: Row) => string): string {
  const largest = <K,>(keys: readonly K[]) => [...keys.reduce((m, k) => m.set(k, (m.get(k) ?? 0) + 1), new Map<K, number>())].sort((a, b) => b[1] - a[1])[0];
  const top = largest(rows.map((r) => r.held));
  if (!top) return "No order stands anywhere";
  const [held, n] = top, own = largest(rows.filter((r) => r.held === held && r.heldPart).map(part));
  const where = held === "idle" ? "not cut yet" : held === "made" ? "made and not delivered" : held === "hold" ? "on hold" : held === "closed" ? "closed" : `held at ${HELD_LABEL[held].toLowerCase()}`;
  return `${n} of ${rows.length} orders ${n === 1 ? "is" : "are"} ${where}${own ? `, ${own[1] === n ? "all" : own[1]} of them by the ${own[0].toLowerCase()}` : ""}`;
}
