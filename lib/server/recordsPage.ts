import "server-only";
import { logError } from "@/lib/server/errorLog";
import { addDaysISO } from "@/lib/domain/dateSlicer";
import { componentName } from "@/lib/domain/componentName";
import { formatFigure } from "@/lib/domain/format";
import { planStageOf } from "@/lib/domain/rules/routing";
import { machineWorkCentre, WORK_CENTRE_LABEL } from "@/lib/domain/shifts";
import type { ShopLine } from "@/lib/domain/lines";
import type { PageShift } from "@/lib/domain/pageDay";
import { prisma } from "@/lib/db";
import { canTypeAtt } from "@/lib/server/attTyping";
import { getShiftHours } from "@/lib/server/data";
import { getDowntimeDay, stopHoursIn, type DowntimeDay } from "@/lib/server/downtime";
import { attOfDay, attRowsOfDay, attSourcesOf, engineShifts, engineTracker, logTabCounts, logView, recordedRows, recordingPapersOf, type RecordingPapers } from "@/lib/server/tracking";
import { noProductionOf } from "@/lib/server/zeroPapers";
import type { OrderParts } from "@/lib/tracking/engine";
import { factoryNow, SHIFT_NAMES, SHIFT_START, shiftStarted, type AttFigures, type ShiftName } from "@/lib/tracking/intake";
import type { Reviewed } from "@/lib/tracking/logReview";
import { machineName, machineRowsOf, USUAL, type MachineRow } from "@/lib/tracking/machineDays";
import type { AttEntry, LogEntry } from "@/lib/tracking/recordingLog";
import { outsideOf } from "@/lib/tracking/rowPlaces";
import type { NoProductionRow } from "@/lib/tracking/zeroPapers";
import type { User } from "@prisma/client";

// What the new Records page reads (#1287, ADR 0134): the Log's own view of the day or period, the words of what a
// waiting row waits for (the engine's Parts window), and each machine's last days. No figure of its own.

export type RecordsFeed = NonNullable<Awaited<ReturnType<typeof logView>>> & {
  tabs: Awaited<ReturnType<typeof logTabCounts>>;
  /** What a waiting row waits for, by its id: "Order 44762 waits for its top plate, 702 of 1,000". */
  waits: Record<number, string>;
};

export async function recordsFeed(from: string, to: string, output?: string): Promise<RecordsFeed | null> {
  const [view, tabs] = await Promise.all([logView(from, to, output), logTabCounts(from, to, to)]);
  if (!view) return null;
  const waiting = view.entries.filter((e) => e.went?.at === "waiting");
  const parts = waiting.length ? (await engineTracker(to))?.parts ?? [] : [];
  return { ...view, tabs, waits: Object.fromEntries(waiting.flatMap((e) => { const w = waitsFor(e, parts); return w ? [[e.id, w]] : []; })) };
}

/** The part a unit is short of at the row's stage, off the Parts window of the order the row went on. */
function waitsFor(e: Pick<LogEntry, "placedMo" | "part" | "stage">, orders: readonly OrderParts[]): string | null {
  const mo = e.placedMo.trim();
  const order = mo ? orders.find((o) => o.mo.split(/\s*\+\s*/).includes(mo) || o.mo === mo) : undefined;
  if (!order) return null;
  const stage = order.components.find((c) => c.component === e.part)?.stages.find((s) => s.stage === planStageOf(e.stage));
  const short = stage?.parts.filter((p) => p.key && p.missing) ?? [];
  if (!short.length) return "Waits for another part of its unit";
  const least = [...short].sort((a, b) => a.done / a.perUnit - b.done / b.perUnit)[0];
  const more = short.length > 1 ? ` and ${short.length - 1} more` : "";
  return `Waits for ${least.name.split(" · ")[0] || (least.no === null ? componentName(e.part) : `Part ${least.no}`)}, ${formatFigure(least.done)} of ${formatFigure(least.needed)}${more}`;
}

/** Each machine's last days up to the day, against its usual day (R017). */
export async function machineFeed(day: string, floor: boolean): Promise<MachineRow[]> {
  const days = Array.from({ length: USUAL.shown }, (_, i) => addDaysISO(day, i - USUAL.shown + 1));
  return machineDaysFeed(days, floor ? await stopHoursIn(days[0], day, new Date()) : []);
}
/** The same over any days, oldest first, with the stops the page counts. */
export async function machineDaysFeed(days: readonly string[], stops: readonly { machine: string; hours: number }[]): Promise<MachineRow[]> {
  const [rows, machines] = await Promise.all([recordedRows(), prisma.machine.findMany({ select: { name: true, dept: true, center: true } })]);
  const centres = new Map(machines.map((m) => { const c = machineWorkCentre(m.dept, m.center); return [machineName(m.name).toLowerCase(), c ? WORK_CENTRE_LABEL[c] : m.dept]; }));
  return machineRowsOf(rows, days, (m) => centres.get(m.toLowerCase()) ?? "Not on the machine list", stops);
}

export interface AttendanceFeed {
  rows: AttEntry[];
  hours: { short: number; overtime: number };
  /** The departments of each shop, as the engine lists them, and those this person types. */
  groups: { line: ShopLine; depts: string[] }[];
  typable: string[];
  /** A shift's recorded figures by department, and when they were read (null when they could not be). */
  typed: { at: number; rows: Record<string, AttFigures> } | null;
  /** The department shifts a paper recorded: those are changed on their own rows. */
  onPaper: string[];
  noProduction: NoProduction;
  /** Why a shift cannot be typed yet; null when it can. */
  notStarted: Record<ShiftName, string | null>;
  error: string | null;
}

/** Records › Attendance: the day's rows as recorded and what a shift typed by hand starts from (#977, #269, ADR 0042). */
export async function attendanceFeed(day: string, me: User): Promise<AttendanceFeed> {
  const [hours, eng, typed, sources, rows, noProduction] = await Promise.all([
    getShiftHours(), engineShifts(day).catch((e: unknown) => { logError("[records] the engine's attendance failed", e); return null; }), attOfDay(day).catch(() => null), attSourcesOf(day), attRowsOfDay(day), noProductionFeed(day, me),
  ]);
  const groups = (eng?.groups ?? []).map((g) => ({ line: g.line, depts: g.rows.map((r) => r.dept) })), now = factoryNow(new Date());
  return {
    rows, hours, groups, typed, noProduction,
    typable: groups.flatMap((g) => g.depts).filter((x) => typed?.depts.includes(x) && canTypeAtt(me, x)),
    onPaper: Object.entries(sources.sources).filter(([, xs]) => xs.some((x) => x.recording !== null)).map(([k]) => k),
    notStarted: Object.fromEntries(SHIFT_NAMES.map((s) => [s, shiftStarted(day, s, now) ? null : `The ${s.toLowerCase()} shift starts at ${SHIFT_START[s]}: it has not begun, so it cannot be typed yet.`])) as Record<ShiftName, string | null>,
    error: eng ? null : "The day's attendance could not be counted. Refresh the page; if it stays, tell Claude.",
  };
}

type NoProduction = Partial<Record<ShiftName, (NoProductionRow & { can: boolean })[]>>;
/** Which departments made nothing on each shift of the day, and which of them this person may say it for. */
export async function noProductionFeed(day: string, me: User): Promise<NoProduction> {
  const now = factoryNow(new Date());
  return Object.fromEntries(await Promise.all(SHIFT_NAMES.map(async (s) => {
    const rows = shiftStarted(day, s, now) ? (await noProductionOf(day, s).catch(() => null))?.rows ?? [] : [];
    return [s, rows.map((r) => ({ ...r, can: canTypeAtt(me, r.dept) && (r.ticked || r.rows === 0) }))];
  })));
}

/** The machine stops of some days, each once, the newest first, with their hours inside those days (R018). */
export async function stopsFeed(from: string, to: string): Promise<DowntimeDay> {
  const days: string[] = [];
  for (let d = from; d <= to; d = addDaysISO(d, 1)) days.push(d);
  const all = await Promise.all(days.map((d) => getDowntimeDay(d))), by = new Map<number, DowntimeDay["rows"][number]>();
  for (const x of all) for (const r of x.rows) { const was = by.get(r.id); by.set(r.id, was ? { ...was, dayHours: (was.dayHours ?? 0) + (r.dayHours ?? 0) } : r); }
  const last = all.at(-1) ?? await getDowntimeDay(to);
  return { ...last, rows: [...by.values()].sort((a, b) => (b.dateISO ?? "").localeCompare(a.dateISO ?? "")) };
}

/** What the page's tabs count: the photos' own rows as the Log counts them, the rest off the same feed. */
export function countsOf(feed: RecordsFeed, shift: PageShift): { look: number; rows: number; papers: number; outside: number; attendance: number; stops: number } {
  const rows = [...feed.entries, ...feed.extra].filter((e) => !e.voided && (shift === "full" || e.shift.toLowerCase() === shift));
  return {
    look: rows.filter((e) => e.review?.length && !(e.recording !== null && feed.reviewed[e.recording])).length, rows: rows.length,
    papers: feed.grid.reduce((n, g) => n + g.got, 0), outside: rows.filter((e) => outsideOf(e) !== null).length, attendance: feed.tabs.att, stops: feed.tabs.stops,
  };
}

/** What the page shows of these recordings beside their rows: the kept files and words, and the review marks. */
export async function photosFeed(ids: readonly (number | null)[]): Promise<{ photos: Record<number, RecordingPapers>; reviewed: Record<number, Reviewed> }> {
  const known = [...new Set(ids.filter((x): x is number => x !== null))];
  const [photos, marks] = await Promise.all([recordingPapersOf(known), prisma.trackRecording.findMany({ where: { id: { in: known }, reviewedAt: { not: null } }, select: { id: true, reviewedAt: true, reviewedBy: true } })]);
  return { photos, reviewed: Object.fromEntries(marks.map((m) => [m.id, { at: m.reviewedAt!.toISOString(), by: m.reviewedBy }])) };
}
