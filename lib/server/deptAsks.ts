import "server-only";
import type { DeptAsk, Prisma } from "@prisma/client";
import { prisma, withAuditReason } from "@/lib/db";
import { askChoices, ASK_DEPT, ASK_LIVE, askedWords, askMessage, besideWords, byState, FINS, reachedOn, rowOf, standingOf, standsOf, stateWords, type AskChoice, type AskEnd, type AskState, type Standing } from "@/lib/domain/deptAsks";
import { factoryDayISO, isoOf, parseISODate, serialOf, toISODate } from "@/lib/domain/dates";
import { addDaysISO } from "@/lib/domain/dateSlicer";
import { formatDayShort, formatFigure } from "@/lib/domain/format";
import { screenLineOf, shopOf, type ProductLine } from "@/lib/domain/lines";
import { planRowKey, type BoardRow, type OrderBoard } from "@/lib/domain/orderBoard";
import type { Station } from "@/lib/domain/stationList";
import type { AskUnits, AskWords, EndAsk } from "@/lib/schemas/deptAsks";
import { papersFrom } from "@/lib/tracking/askPapers";
import { isOff } from "@/lib/tracking/engine";
import { factoryNow } from "@/lib/tracking/intake";
import { shiftEnded } from "@/lib/tracking/machinePapers";
import { paperPartOf, RECORDED_AS, STATION_STAGE } from "@/lib/tracking/panelSays";
import { UserError } from "./errors";
import { notIn, owedPapers } from "./machinePapers";
import { boardOfRun } from "./orderBoard";
import { engineTracker, trackingInputs, type TrackerRun } from "./tracking";

// What was asked of the departments (#1345, ADR 0146): made, read and ended here, by Orders, the API's cards and the
// assistant alike. How a request stands is worked out when it is read (R032, lib/domain/deptAsks.ts) off the figures
// Orders shows, to date. The app sends nothing: the person passes `message` on.

export interface AskRow {
  id: number; line: ProductLine; mo: string; bom: string; station: Station | null;
  /** The department asked, "" when a sentence names none. */ to: string;
  /** The component's name, "" for a sentence. */ part: string; partKey: string; month: string;
  qty: number | null; words: string; what: string;
  askedOn: string; due: string; state: AskState; says: string; beside: string;
  came: number | null; short: number | null;
  /** The station's figure of it now, and its need; null when it is not in the plan. */ now: Standing | null;
  /** The recorded day it was reached, when the stored days still say. */ reached: string | null;
  by: string | null; at: string; againOf: number | null; message: string;
}
export interface Asks { rows: AskRow[]; /** Still waiting for somebody. */ live: number; missed: number; today: string; papersTo: string | null }

type By = { id: number | null; name: string | null };
const iso = (d: Date) => toISODate(d);
const day = (s: string) => parseISODate(s)!;
/** How far back the stored days are asked when a request was met. */
const DAYS_KEPT = 45;

interface Now { run: TrackerRun; today: string; board: (line: ProductLine) => OrderBoard }
async function nowOf(at: Date): Promise<Now> {
  const run = await engineTracker(), today = factoryDayISO(at);
  if (!run) throw new UserError("The tracking data is not loaded yet: try again in a minute.");
  return { run, today, board: (line) => boardOfRun(run, line, today, true).board };
}
const finsOf = (run: TrackerRun) => (row: BoardRow) => run.finsLeft.get(planRowKey(row.mo, row.months[0])) ?? 0;
const partName = (board: OrderBoard, key: string) => (key === FINS ? "Fins" : board.columns.find((c) => c.key === key)?.label ?? key);
const where = (a: Pick<DeptAsk, "mo" | "month" | "part" | "station">) => ({ mo: a.mo, month: a.month, part: a.part, station: a.station as Station });

/** How far back of its day a request's papers are looked for: one nobody will bring does not hold it for ever. */
const PAPERS_BACK = 7;
/** The papers not in that could still show it, from the day it was asked to its own day; delivery waits for the MTR read
 *  after that day. A department whose paper is listed for the shop's other line alone is asked by that one. */
async function papersOut(line: ProductLine, station: Station, part: string, askedOn: string, due: string): Promise<string[]> {
  if (station === "Delivered") {
    const meta = await prisma.trackMeta.findUnique({ where: { id: 1 }, select: { mtrReadAt: true } });
    return meta?.mtrReadAt && factoryDayISO(meta.mtrReadAt) > due ? [] : [`The MTR of ${formatDayShort(due)}`];
  }
  const from = papersFrom(line, station, part), first = [askedOn, addDaysISO(due, -PAPERS_BACK)].sort()[1], days: string[] = [];
  for (let d = first < due ? first : due; d <= due; d = addDaysISO(d, 1)) days.push(d);
  const [owed, listed] = await Promise.all([Promise.all(days.map((d) => owedPapers(d))), prisma.plantDeptPaper.findMany({ where: { dept: { name: { in: from } } }, select: { line: true, dept: { select: { name: true } } } })]);
  const own = new Set(listed.filter((p) => screenLineOf(p.line) === line).map((p) => p.dept.name));
  const mine = (p: { dept: string; line: string }) => { const of = screenLineOf(p.line); return from.includes(p.dept) && (own.has(p.dept) ? of === line : !of || shopOf(of) === shopOf(line)); };
  return days.flatMap((d, i) => {
    const o = owed[i];
    return o ? [...new Set(notIn(o).filter(mine).map((p) => `${ASK_DEPT[station]} ${p.shift.toLowerCase()} of ${formatDayShort(d)}`))] : [`${ASK_DEPT[station]} of ${formatDayShort(d)}`];
  });
}

/** The days a done request's order stood at, off the stored facts as they are: a day on the list, no figure of it. */
async function reachedDays(rows: readonly DeptAsk[], need: ReadonlyMap<number, number>, today: string): Promise<Map<number, string>> {
  const mine = rows.filter((r) => iso(r.askedOn) >= addDaysISO(today, -DAYS_KEPT)), out = new Map<number, string>();
  if (!mine.length) return out;
  const from = mine.reduce((a, r) => (r.askedOn < a ? r.askedOn : a), mine[0].askedOn);
  const facts = await prisma.factStage.findMany({ where: { mo: { in: [...new Set(mine.map((r) => r.mo))] }, day: { gte: from } }, orderBy: [{ day: "asc" }, { id: "asc" }], select: { day: true, mo: true, month: true, component: true, stage: true, plan: true, done: true } });
  // an order that stands in two months has its own days in each; one moved since is found by its number
  const short = (m: string) => `${m.slice(0, 3)}${m.slice(-4)}`.toLowerCase(), ofMonth = (r: DeptAsk, f: { mo: string; month: string }) => short(f.month) === short(r.month) || !facts.some((x) => x.mo === r.mo && short(x.month) === short(r.month));
  for (const r of mine) {
    const name = (r.part === FINS ? "Fins" : paperPartOf(r.line as ProductLine, { key: r.part, name: r.part })).toLowerCase(), stage = RECORDED_AS[STATION_STAGE[r.station as Station]];
    const days = facts.filter((f) => f.mo === r.mo && ofMonth(r, f) && f.day >= r.askedOn && f.component.toLowerCase() === name && (f.stage === stage || f.stage === "")).map((f) => ({ day: iso(f.day), done: f.stage === "" ? f.plan : f.done }));
    const hit = reachedOn(days, Math.min(r.doneAt! + r.qty!, need.get(r.id) ?? Infinity));
    if (hit) out.set(r.id, hit);
  }
  return out;
}

async function standing(rows: readonly DeptAsk[], n: Now, at: Date): Promise<AskRow[]> {
  const clock = factoryNow(at), out = new Map<string, Promise<string[]>>();
  const read = await Promise.all(rows.map(async (r) => {
    const line = r.line as ProductLine, station = (r.station || null) as Station | null, due = iso(r.due), units = r.qty !== null;
    const board = n.board(line), now = units && station ? standingOf(board, where(r), finsOf(n.run)) : null;
    const facts = { qty: r.qty, doneAt: r.doneAt, due, ended: r.ended as AskEnd | null, now, today: n.today, over: shiftEnded(due, "Night", clock) };
    let papers: string[] = [], stands = standsOf({ ...facts, papers });
    if (stands.state === "missed" && station) {
      const key = `${line}|${station}|${r.part === FINS}|${iso(r.askedOn)}|${due}`, got = out.get(key) ?? papersOut(line, station, r.part, iso(r.askedOn), due);
      out.set(key, got);
      papers = await got;
      stands = standsOf({ ...facts, papers });
    }
    return { r, line, station, due, now, papers, stands };
  }));
  const reached = await reachedDays(read.filter((x) => x.stands.state === "done" && x.r.qty !== null && !x.r.ended).map((x) => x.r), new Map(read.flatMap((x) => (x.now ? [[x.r.id, x.now.need] as const] : []))), n.today);
  return read.map(({ r, line, station, due, now, papers, stands }): AskRow => {
    const part = r.qty === null ? "" : partName(n.board(line), r.part), to = station ? ASK_DEPT[station] : "", what = askedWords({ qty: r.qty, part, words: r.words }), on = reached.get(r.id) ?? null;
    return {
      id: r.id, line, mo: r.mo, bom: r.bom, station, to, part, partKey: r.part, month: r.month, qty: r.qty, words: r.words, what, askedOn: iso(r.askedOn), due, ...stands,
      says: stateWords(stands, due), beside: besideWords(stands.state, { due, papers, reached: on, reason: r.endReason }), now, reached: on,
      by: r.createdBy, at: r.createdAt.toISOString(), againOf: r.againOf,
      message: askMessage({ to, line, mo: r.mo, bom: r.bom, what, due, units: r.qty !== null, done: now?.done ?? null, need: now?.need ?? null }),
    };
  }).sort(byState);
}

/** Everything asked of the departments, what waits for somebody first. `line`, `mo` narrow it. */
export async function deptAsks(f: { line?: ProductLine | null; mo?: string | null } = {}, at = new Date()): Promise<Asks> {
  const [n, rows] = await Promise.all([nowOf(at), prisma.deptAsk.findMany({ where: { ...(f.line ? { line: f.line } : {}), ...(f.mo ? { mo: { equals: f.mo, mode: "insensitive" as const } } : {}) }, orderBy: { id: "desc" } })]);
  const all = await standing(rows, n, at);
  return { rows: all, live: all.filter((r) => ASK_LIVE.has(r.state)).length, missed: all.filter((r) => r.state === "missed" || r.state === "past").length, today: n.today, papersTo: n.run.papersTo };
}

/** A component of a line as somebody writes it, as its column's key; null when no order has it, with the names there are. */
export async function askPart(line: ProductLine, name: string, at = new Date()): Promise<{ key: string | null; names: string[] }> {
  const board = (await nowOf(at)).board(line), all = [...board.columns, ...(line === "TR" ? [{ key: FINS, label: "Fins" }] : [])], bare = (s: string) => s.toLowerCase().replace(/[^a-z]/g, "").replace(/s$/, "");
  return { key: all.find((c) => bare(c.label) === bare(name) || c.key.toLowerCase() === name.trim().toLowerCase())?.key ?? null, names: all.map((c) => c.label) };
}

/** The next working day after today: what a request is opened on. */
export async function nextWorkDay(at = new Date()): Promise<string> {
  const off = (await trackingInputs())?.settings.offDays;
  let d = serialOf(factoryDayISO(at))! + 1;
  for (let i = 0; i < 7 && isOff(d, off); i++) d++;
  return isoOf(d);
}

/** What the form of a request opens on: the day it proposes, what can be asked of the order, and what was asked of it and
 *  still waits. */
export interface AskOpening { next: string; today: string; papersTo: string | null; mo: string; bom: string; month: string; choices: AskChoice[]; waiting: AskRow[] }
export async function askOpening(line: ProductLine, at: { mo: string; month: string }, now = new Date()): Promise<AskOpening> {
  const [n, next, asks] = await Promise.all([nowOf(now), nextWorkDay(now), deptAsks({ line, mo: at.mo }, now)]), board = n.board(line), row = rowOf(board, at);
  if (!row) throw new UserError(`${at.mo} is not in this line's plans: refresh the page.`, "stale");
  const spot = { mo: row.mo, month: at.month || (row.months[0] ?? "") };
  return { next, today: n.today, papersTo: n.run.papersTo, ...spot, bom: row.bom, choices: askChoices(board, spot, finsOf(n.run)), waiting: asks.rows.filter((r) => ASK_LIVE.has(r.state) && r.qty !== null && rowOf(board, r) === row) };
}

export interface AskReview { row: BoardRow; month: string; part: string; standing: Standing; closesAt: number; again: AskRow | null; /** The requests of the same thing it was checked beside. */ beside: number[]; message: string }

/** What asking for units would keep, checked against the plan as it stands; refuses with a sentence. */
export async function reviewAsk(a: AskUnits, at = new Date()): Promise<AskReview> {
  const n = await nowOf(at), board = n.board(a.line), order = rowOf(board, a), to = ASK_DEPT[a.station];
  if (a.due < n.today) throw new UserError("That day is over: pick today or a day after it.", "invalid", { due: "Pick today or a day after it." });
  if (!order) {
    const months = board.rows.filter((r) => r.mo.toUpperCase() === a.mo.toUpperCase()).flatMap((r) => r.months);
    throw new UserError(months.length ? `${a.mo} stands in ${[...new Set(months)].join(" and ")}: name its month.` : `${a.mo} is not in this line's plans: refresh the page.`, "stale");
  }
  const spot = { mo: order.mo, month: a.month || (order.months[0] ?? ""), part: a.part, station: a.station }, now = standingOf(board, spot, finsOf(n.run)), part = partName(board, a.part);
  if (!now) throw new UserError(`${part} of ${order.mo} does not pass ${to.toLowerCase()}.`);
  const left = now.need - now.done;
  if (left <= 0) throw new UserError(`${to} has finished the ${part.toLowerCase()} of ${order.mo}.`);
  if (a.qty > left) throw new UserError(`Only ${formatFigure(left)} are left at ${to.toLowerCase()}.`, "invalid", { qty: `At most ${formatFigure(left)}.` });
  const same = await standing(await prisma.deptAsk.findMany({ where: { ...sameAs(a.line, spot), ended: null } }), n, at);
  // one kept under the month the order stood in then is of this order; another month's own row is not
  const mine = same.filter((r) => rowOf(board, r) === order);
  const again = a.again === null ? null : mine.find((r) => r.id === a.again && ASK_LIVE.has(r.state)) ?? null;
  if (a.again !== null && !again) throw new UserError("That request does not wait any more: refresh the page.", "stale");
  const open = mine.find((r) => ASK_LIVE.has(r.state) && r.id !== a.again);
  if (open) throw new UserError(`Asked already: ${open.what} by ${formatDayShort(open.due)}. Ask for that one again, or cancel it first.`, "conflict");
  return {
    row: order, month: spot.month, part, standing: now, closesAt: Math.floor(now.done) + a.qty, again, beside: same.map((r) => r.id),
    message: askMessage({ to, line: a.line, mo: order.mo, bom: order.bom, what: askedWords({ qty: a.qty, part, words: a.words }), due: a.due, units: true, done: now.done, need: now.need }),
  };
}
const sameAs = (line: ProductLine, x: { mo: string; part: string; station: Station }) => ({ line, mo: x.mo, part: x.part, station: x.station });

/** Two presses at once are one request: the lock orders them, the second meets the first. */
async function writeAsk(data: Prisma.DeptAskUncheckedCreateInput, by: By, beside: readonly number[], again: number | null): Promise<number> {
  return prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('dept-ask'))`;
    const same = await tx.deptAsk.findFirst({ where: { line: data.line, mo: data.mo, part: data.part, station: data.station, ended: null, id: { notIn: beside.filter((x) => x !== again) }, ...(data.qty == null ? { words: data.words, due: data.due } : {}) } });
    if (same && same.id !== again) throw new UserError("This was asked a moment ago: refresh the page.", "conflict");
    if (again !== null) {
      const { count } = await tx.deptAsk.updateMany({ where: { id: again, ended: null }, data: { ended: "again", endedAt: new Date(), endedBy: by.name, endReason: `Asked again by ${formatDayShort(iso(data.due as Date))}` } });
      if (!count) throw new UserError("That request was ended meanwhile: refresh the page.", "stale");
    }
    return (await tx.deptAsk.create({ data: { ...data, createdBy: by.name, againOf: again }, select: { id: true } })).id;
  });
}

/** Asks a department for units of an order's component by a day. Asking again ends the request it stands for. */
export async function askUnits(a: AskUnits, by: By, at = new Date()): Promise<{ id: number; message: string }> {
  const v = await reviewAsk(a, at), n = await nowOf(at);
  const id = await writeAsk({ line: a.line, mo: v.row.mo, month: v.month, bom: v.row.bom, part: a.part, station: a.station, qty: a.qty, doneAt: Math.floor(v.standing.done), askedOn: day(n.run.papersTo ?? n.today), words: a.words, due: day(a.due) }, by, v.beside, a.again);
  return { id, message: v.message };
}

/** The order a sentence names, by its number or by a BoM one open order has. */
function namedOrder(board: OrderBoard, name: string): BoardRow | null {
  if (!name) return null;
  const is = (x: string) => x.trim().toUpperCase() === name.toUpperCase(), byMo = board.rows.find((r) => is(r.mo));
  if (byMo) return byMo;
  const byBom = board.rows.filter((r) => is(r.bom)), mos = [...new Set(byBom.map((r) => r.mo))];
  if (mos.length > 1) throw new UserError(`${name} has ${formatFigure(mos.length)} orders: ${mos.slice(0, 6).join(", ")}. Name one of them.`, "invalid", { mo: "Name one of its orders." });
  if (!byBom.length) throw new UserError(`${name} is not in this line's plans.`, "invalid", { mo: "No such order on this line." });
  return byBom[0];
}

/** Keeps a plain sentence with a day, about an order or for a department. */
export async function askWords(a: AskWords, by: By, at = new Date()): Promise<{ id: number; message: string; mo: string; bom: string }> {
  const n = await nowOf(at);
  if (a.due < n.today) throw new UserError("That day is over: pick today or a day after it.", "invalid", { due: "Pick today or a day after it." });
  const order = namedOrder(n.board(a.line), a.mo), mo = order?.mo ?? "", bom = order?.bom ?? "";
  const id = await writeAsk({ line: a.line, mo, month: "", bom, part: "", station: a.station ?? "", askedOn: day(n.run.papersTo ?? n.today), words: a.words, due: day(a.due) }, by, [], null);
  return { id, mo, bom, message: askMessage({ to: a.station ? ASK_DEPT[a.station] : "", line: a.line, mo, bom, what: a.words, due: a.due, units: false, done: null, need: null }) };
}

/** Ends a request by hand: a sentence is done, or anything is not needed any more. */
export async function endAsk(e: EndAsk, by: By, at = new Date()): Promise<void> {
  const row = await prisma.deptAsk.findUnique({ where: { id: e.id } });
  if (!row) throw new UserError("That request is not there any more: refresh the page.", "stale");
  if (e.as === "done" && row.qty !== null) throw new UserError("Units close by themselves once their papers are in. Cancel it if they are not needed.");
  const { count } = await withAuditReason(e.reason, () => prisma.deptAsk.updateMany({ where: { id: e.id, ended: null }, data: { ended: e.as, endedAt: at, endedBy: by.name, endReason: e.reason } }));
  if (!count) throw new UserError("That request was ended already: refresh the page.", "stale");
}

/** Takes an end back: the request is followed again. One asked again stays with the newer one. */
export async function reopenAsk(id: number): Promise<void> {
  const row = await prisma.deptAsk.findUnique({ where: { id } }), board = row && row.qty !== null ? (await nowOf(new Date())).board(row.line as ProductLine) : null;
  const newer = row && row.qty !== null && (await prisma.deptAsk.findMany({ where: { ...sameAs(row.line as ProductLine, where(row)), ended: null, id: { gt: id } } })).some((x) => rowOf(board!, x) === rowOf(board!, row));
  if (newer) throw new UserError("The same was asked again since: that newer request is the one followed.", "conflict");
  const { count } = await prisma.deptAsk.updateMany({ where: { id, ended: { in: ["done", "cancelled"] } }, data: { ended: null, endedAt: null, endedBy: null, endReason: "" } });
  if (!count) throw new UserError("That request is open already, or was asked again: refresh the page.", "stale");
}
