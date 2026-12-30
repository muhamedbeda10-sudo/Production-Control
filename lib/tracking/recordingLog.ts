// The recording log (H4, Beda 10-12 04:16 + 04:18): every production row that entered the app, with where it came from,
// who recorded it, the MO the engine placed it on, and its fixes and voids. Pure: the rows in, the view out
// (lib/server/tracking.ts reads the database; app/log shows it).
// the engine's inner file, not its entry: the Log screen loads this file in the browser (#291)
import type { Cell, LogCheck, OrderFigures, OrderParts, TrackInputs, TrackOutput } from "./engine";
import { ATT_COLS as ATT_COL, LOG_COLS as LOG, MTR_COLS as MTR, PMAP_COLS, WEEKLY_COLS as WEEK, ZERO_COLS as ZERO, partsMapLines } from "./engine/inputs/tables";
import { paperPieces, partNos } from "@/lib/domain/rules/partNumbers";
import { isoOf } from "@/lib/domain/dates";
import { fgLine, paperRowLine } from "./paperLine";
import { RECORD_STAGES } from "./engine/layout";
import { MAX_PEOPLE, SHIFT_NAMES, type LogDraft, type OpenOrder } from "./intake";
import { PMAP_LINES, changedMapWords, mapRowSubject, norm } from "./partsMap";
import type { RowWent } from "./rowPlaces";
import { EXTRA_TAB, extraKindOf, extraLineOf, extraSubject, extraWords } from "./extraWork";
import { componentName } from "@/lib/domain/componentName";
import { LINE_LABEL, PRODUCT_LINES, linesOfShop, screenLineOf, type ShopLine, type ProductLine } from "@/lib/domain/lines";

const text = (c: Cell | undefined) => (c === undefined || c === null ? "" : String(c).trim());
const dayOf = (c: Cell | undefined) => (typeof c === "number" ? isoOf(Math.floor(c)) : text(c));

/** What a Change history row is about: a production row's MO (else its department and day), an attendance row's day,
 *  shift and department (as typed attendance writes it), a Parts Map row's map and line. */
export function rowSubject(tab: string, cells: readonly Cell[]): string {
  if (tab === "att") return `Attendance ${dayOf(cells[ATT_COL.date])} ${text(cells[ATT_COL.shift])} ${text(cells[ATT_COL.dept])}`.trim();
  if (tab === "log") return text(cells[LOG.mo]) || `Production ${dayOf(cells[LOG.date])} ${text(cells[LOG.stage])}`.trim();
  if (tab === "weekly") return `Weekly plan ${text(cells[WEEK.week])} ${text(cells[WEEK.mo])}`.trim();
  if (tab === "pmap") return mapRowSubject(cells);
  if (tab === EXTRA_TAB) return extraSubject(cells);
  if (tab === "mtr") return `MTR ${dayOf(cells[MTR.date])} ${text(cells[MTR.soi])} ${text(cells[MTR.item])} ×${text(cells[MTR.qty])}`.trim();
  return tab;
}

/** The line a recorded row's Change history row is on (AuditLog.line): a production row's (lineOfLog, by its FG or
 *  machine), an attendance or "No production" row's shop (LV for the box shop; a mark of one line: that line), a Parts Map row's line, else none. */
export function auditLineOf(tab: string, cells: readonly Cell[]): ProductLine | null {
  if (tab === "log") return lineOfLog(cells, undefined);
  if (tab === "att") return lineOfDept(text(cells[ATT_COL.dept]));
  if (tab === "zero") return screenLineOf(cells[ZERO.line]) ?? lineOfDept(text(cells[ZERO.dept]));
  if (tab === "pmap") return screenLineOf(cells[PMAP_COLS.line]);
  if (tab === EXTRA_TAB) return extraLineOf(cells);
  if (tab === "mtr") return "TR"; // the MTR is the transformers' supply
  return null;
}

/** The lines a recorded row is on, for the Log's fix / void right (#635): a production row's line when it is known for
 *  sure (its MO's plan, else its FG: paperRowLine), an attendance row's shop's lines (the box shop: LV and MB); none
 *  when nothing says (such a row needs the right on some line only, as Record papers does). */
export function rowLines(tab: "log" | "att" | "mtr" | typeof EXTRA_TAB, cells: readonly Cell[], mos: ReadonlyMap<string, ProductLine>): ProductLine[] {
  if (tab === "mtr") return ["TR"];
  if (tab === "att") return linesOfShop(lineOfDept(text(cells[ATT_COL.dept])));
  if (tab === EXTRA_TAB) { const l = extraLineOf(cells); return l ? [l] : []; }
  const line = paperRowLine({ mo: text(cells[LOG.mo]), fg: text(cells[LOG.fg]) }, mos);
  return line ? [line] : [];
}

/** A production row in words, as a flag on the Log names it: its quantity, part, stage, day and shift. */
export const logRowWords = (cells: readonly Cell[]): string =>
  `${text(cells[LOG.qty])} × ${text(cells[LOG.part]) || "units"} at ${text(cells[LOG.stage])}, ${dayOf(cells[LOG.date])} ${text(cells[LOG.shift])}`.trim();

/** The line a production row is on: the engine's own word for it (its LogCheck: TX / USS / PSS / MB ...), else its FG code. */
export function lineOfLog(cells: readonly Cell[], engineLine: Cell | undefined): ProductLine {
  const said = screenLineOf(text(engineLine));
  if (said) return said;
  // no line from the engine (a standard part with no FG): the FG, else the machine (GR / GF / punches / blanking are
  // the box shop's: LV, as the panels and the boxes share it)
  const fg = fgLine(text(cells[LOG.fg]));
  if (fg === "MB") return "MB";
  return fg === "LV" || /^(gf|gr|punch|blanking)\b/i.test(text(cells[LOG.machine])) ? "LV" : "TR";
}

/** One production row as the Log shows it. */
export interface LogEntry {
  id: number;
  day: string;
  shift: string;
  stage: string;
  machine: string;
  fg: string;
  part: string;
  /** The Parts # as the paper wrote it ("1, 3-5"; "" when the row is not a part row, #453). */
  partsNo: string;
  /** Its Parts # with their names off the parts map ("3 Top plate · 5 Side wall", #931); "" when not a part row. */
  partsName?: string;
  qty: number | null;
  mo: string;
  bom: string;
  note: string;
  line: ProductLine;
  /** Where the engine put it ("PF01/MO/49333 ×6"), and whether it took it (✓) or flagged it. */
  placed: string;
  placedOk: boolean;
  /** the MO the row names, else the one the engine placed it on ("" when neither) */
  placedMo: string;
  origin: "sheet" | "app";
  by: string | null;
  at: string | null;
  source: string;
  recording: number | null;
  changed: boolean;
  voided: { at: string; by: string | null; reason: string | null } | null;
  /** Extra work (ADR 0090): the kind of a row that is on no plan (Recut, Repair…); absent on a production row. */
  extra?: string;
  /** Why it needs a person's look on the Log (lib/tracking/logReview.ts, #931); set by the Log's view only. */
  review?: string[];
  /** Where it was written on its paper's photo, when the reader said (#931). */
  place?: { file: number; top: number; bottom: number };
  /** A TR row whose MO is not on the weekly plan in force on its day (#1003); set by the Log's view only. */
  offWeek?: boolean;
  /** The department whose paper it is on, as the engine places it (#1257); set by the Log's view only. */
  dept?: string;
  /** Where its pieces went (lib/tracking/rowPlaces.ts, #1287); set by the Log's view only. */
  went?: RowWent;
  /** The plan rows it was placed on with the units on each, when that is more than `placedMo` says; set by the Log's view only. */
  placedOn?: { mo: string; units: number | null }[];
  /** The plan's stage the engine read its paper's stage as; set by the trees' rows only (`logRowsOf`). */
  planStage?: string;
}

/** The database row the Log is built from. */
export interface LogSourceRow {
  id: number;
  rowNo: number;
  cells: Cell[];
  origin: string;
  recordedBy: string | null;
  recordedAt: Date | null;
  fromFile: string | null;
  recordingId: number | null;
  changedAt: Date | null;
  voidedAt: Date | null;
  voidedBy: string | null;
  voidReason: string | null;
}

/** An MO number at the start of a text (SF01/MO/16503-001, PF01/MO/44762): the Log's placements, Change history subjects. */
export const MO_AT_START = /^[A-Z]{2}\d{2}\/MO\/\S+/;

/** The Log tab's rows (in rowNo order, as the engine reads them: the n-th is checks[n]) as Log entries. */
export function logEntries(rows: readonly LogSourceRow[], checks: readonly LogCheck[]): LogEntry[] {
  return [...rows].sort((a, b) => a.rowNo - b.rowNo).map((r, n) => {
    const c = r.cells, ck = checks?.[n];
    const qty = c[LOG.qty];
    return {
      id: r.id,
      day: dayOf(c[LOG.date]),
      shift: text(c[LOG.shift]),
      stage: text(c[LOG.stage]),
      machine: text(c[LOG.machine]),
      fg: text(c[LOG.fg]),
      part: text(c[LOG.part]),
      partsNo: text(c[LOG.partsNo]),
      qty: typeof qty === "number" ? qty : null,
      mo: text(c[LOG.mo]),
      bom: text(c[LOG.bom]),
      note: text(c[LOG.note]),
      line: lineOfLog(c, ck?.line),
      placed: r.voidedAt ? "" : ck?.placed ?? "",
      placedOk: !r.voidedAt && !!ck?.check.startsWith("✓"), // the engine's own isOk: '✓' or '✓ · …'
      placedMo: text(c[LOG.mo]) || (r.voidedAt ? "" : (ck?.placements[0]?.mos[0] ?? "")),
      origin: r.origin === "app" ? "app" : "sheet",
      by: r.recordedBy,
      at: r.recordedAt?.toISOString() ?? null,
      // a sheet-era row names its paper inside its note; an app row has the file it was read from
      source: r.origin === "app" ? r.fromFile ?? "" : "the planning sheet",
      recording: r.recordingId,
      changed: r.changedAt !== null,
      voided: r.voidedAt ? { at: r.voidedAt.toISOString(), by: r.voidedBy, reason: r.voidReason } : null,
    };
  });
}

/** A fix of a production row: the fields the Log lets change. */
export interface LogFix { day: string; shift: string; stage: string; machine: string; fg: string; part: string; qty: number | null; mo: string; bom: string }

/** What the Log's Fix form picks from (#904): the stages, the machines, the orders open in the plans with their line,
 *  each line's parts (its components and its parts maps' names) and each parts map's own (by its model: a BoM, a box
 *  design or a plan FG; its components and part names). */
export interface FixPicks {
  stages: string[];
  machines: string[];
  orders: OpenOrder[];
  lineParts: Record<ProductLine, string[]>;
  /** a map's model (norm) -> its components and part names */
  bomParts: Record<string, string[]>;
  /** a panel project's FG (norm) -> its cutting programs, in the list's order (ADR 0150) */
  programs: Record<string, string[]>;
}

const byName = (a: string, b: string) => a.localeCompare(b, undefined, { numeric: true, sensitivity: "base" });
const sortedUniq = (xs: Iterable<string>) => [...new Set([...xs].map((x) => x.trim()).filter(Boolean))].sort(byName);

export function fixPicks(inp: Pick<TrackInputs, "settings" | "pmap">, orders: readonly OpenOrder[]): FixPicks {
  const lineOfPlan = new Map<string, ProductLine>(PRODUCT_LINES.flatMap((l) => PMAP_LINES[l].map((p) => [norm(p), l] as const)));
  const line: Record<ProductLine, string[]> = { TR: [...inp.settings.txParts], LV: [], MB: [] };
  for (const u of inp.settings.perUnit) { const l = lineOfPlan.get(norm(u.line)); if (l) line[l].push(u.part); }
  const bom = new Map<string, string[]>();
  for (const m of partsMapLines(inp.pmap).slice(1)) { // row 0 = the map's header
    const names = [String(m.component ?? ""), String(m.name ?? "")], l = lineOfPlan.get(norm(m.line));
    if (l) line[l].push(...names);
    const k = norm(m.model);
    if (k) bom.set(k, [...(bom.get(k) ?? []), ...names]);
  }
  return {
    stages: [...RECORD_STAGES],
    machines: sortedUniq(inp.settings.machines),
    orders: [...orders].sort((a, b) => byName(a.mo, b.mo)),
    lineParts: { TR: sortedUniq(line.TR), LV: sortedUniq(line.LV), MB: sortedUniq(line.MB) },
    bomParts: Object.fromEntries([...bom].map(([k, v]) => [k, sortedUniq(v)])),
    programs: Object.fromEntries([...Map.groupBy([...(inp.settings.programs ?? [])].sort((a, b) => a.no - b.no), (p) => norm(p.fg))].map(([k, ps]) => [k, ps.map((p) => p.name)])),
  };
}

/** One choice of a Fix form's pick (the app's dropdown's option): `hint` is the words beside it (an MO's FG · BOM). */
export interface FixOption { value: string; label: string; group?: string; hint?: string }
export type FixField = "stage" | "machine" | "fg" | "part" | "mo" | "bom";

/** The choices of each pick of a row's Fix form (#904): sorted, the row's own line first; the part's the row's BoM's
 *  parts first (by its BOM, else its FG), then the rest of its line's (Beda 16-12); a value the lists do not hold is
 *  kept as the row's own; FG, BOM, MO and machine may be left blank (the engine picks the MO). */
export function fixOptions(p: FixPicks, fix: LogFix, line: ProductLine): Record<FixField, FixOption[]> {
  const lines = [line, ...PRODUCT_LINES.filter((l) => l !== line)];
  const kept = (opts: FixOption[], v: string): FixOption[] => (v.trim() && !opts.some((o) => o.value === v) ? [{ value: v, label: v, group: "This row" }, ...opts] : opts);
  const ordersOf = (l: ProductLine) => p.orders.filter((o) => (o.line ?? line) === l);
  const ofOrders = (key: "fg" | "bom", blank: string): FixOption[] => kept([{ value: "", label: blank },
    ...lines.flatMap((l) => sortedUniq(ordersOf(l).map((o) => o[key])).map((v) => ({ value: v, label: v, group: LINE_LABEL[l] })))
      .filter((o, i, all) => all.findIndex((x) => x.value === o.value) === i)], fix[key]);
  const own = p.bomParts[norm(fix.bom)] ?? p.bomParts[norm(fix.fg)] ?? [];
  const ownSet = new Set(own.map(norm));
  // the cutting of a panel project counted by its programs is written by them (ADR 0150)
  const programs = norm(fix.stage) === "cutting" ? p.programs[norm(fix.fg || p.orders.find((o) => norm(o.mo) === norm(fix.mo))?.fg)] ?? [] : [];
  const bomName = fix.bom || fix.fg;
  return {
    stage: kept(p.stages.map((s) => ({ value: s, label: s })), fix.stage),
    machine: kept([{ value: "", label: "—" }, ...p.machines.map((m) => ({ value: m, label: m }))], fix.machine),
    fg: ofOrders("fg", "—"),
    bom: ofOrders("bom", "—"),
    part: kept([
      ...programs.map((x) => ({ value: x, label: x, group: "Cutting programs" })),
      ...own.map((x) => ({ value: x, label: componentName(x), group: `This BoM · ${bomName}` })),
      ...p.lineParts[line].filter((x) => !ownSet.has(norm(x))).map((x) => ({ value: x, label: componentName(x), group: `${LINE_LABEL[line]} parts` })),
    ], fix.part),
    mo: kept([{ value: "", label: "The engine picks" },
      ...lines.flatMap((l) => ordersOf(l).map((o) => ({ value: o.mo, label: o.mo, group: LINE_LABEL[l], hint: [o.fg, o.bom !== o.fg ? o.bom : ""].filter(Boolean).join(" · ") })))
        .filter((o, i, all) => all.findIndex((x) => x.value === o.value) === i)], fix.mo),
  };
}

/** A production row as a fix starts from it: its fields as they are (the Log's Fix form opens on the same). */
export function logFixOf(cells: readonly Cell[]): LogFix {
  const qty = cells[LOG.qty];
  return { day: dayOf(cells[LOG.date]), shift: text(cells[LOG.shift]), stage: text(cells[LOG.stage]), machine: text(cells[LOG.machine]), fg: text(cells[LOG.fg]), part: text(cells[LOG.part]), qty: typeof qty === "number" ? qty : null, mo: text(cells[LOG.mo]), bom: text(cells[LOG.bom]) };
}

const FIX_WORD: Record<keyof LogFix | keyof AttFix, string> = { day: "day", shift: "shift", stage: "stage", machine: "machine", fg: "FG", part: "part", qty: "quantity", mo: "MO", bom: "BoM", present: "present", absent: "absent", vacation: "vacation", rental: "rental", overtime: "overtime", leadman: "leadman", note: "note" };
/** Why a fix is refused when its row was changed by someone else after the page was read (#1291): `was` = the row as the
 *  page held it, `now` = as it is kept. Null while they agree: the fix sends every field, so an old page would put the
 *  other person's figure back. */
export function movedSince<T extends LogFix | AttFix>(now: T, was: T): string | null {
  const said = (v: unknown) => String(v ?? "").trim();
  const moved = (Object.keys(now) as (keyof T & keyof typeof FIX_WORD)[]).filter((k) => said(now[k]) !== said(was[k]));
  return moved.length ? `This row changed after the page was read: ${moved.map((k) => `${FIX_WORD[k]} is ${said(now[k]) || "empty"} now`).join(", ")}. Close this and change the row as it stands now.` : null;
}

/** A fix as the Record papers checks take a row (logIssues): the parts # and note it keeps from the row's cells. */
export function fixDraft(cells: readonly Cell[], fix: LogFix): LogDraft {
  return { date: fix.day, shift: SHIFT_NAMES.find((s) => s === fix.shift) ?? "", stage: fix.stage, machine: fix.machine, fg: fix.fg, part: fix.part, qty: fix.qty, partsNo: text(cells[LOG.partsNo]), mo: fix.mo, bom: fix.bom, note: text(cells[LOG.note]), sure: true, file: -1 };
}

/** The row's cells with a fix applied (the note, parts number and any later cell kept). */
export function fixedLogCells(cells: readonly Cell[], fix: LogFix, serial: number): Cell[] {
  const out = [...cells];
  while (out.length < 11) out.push("");
  out[LOG.date] = serial;
  out[LOG.shift] = fix.shift;
  out[LOG.stage] = fix.stage;
  out[LOG.machine] = fix.machine;
  out[LOG.fg] = fix.fg;
  out[LOG.part] = fix.part;
  out[LOG.qty] = fix.qty ?? "";
  out[LOG.mo] = fix.mo;
  out[LOG.bom] = fix.bom;
  return out;
}

/** The fields a fix changed, by name (Change history's "changed"). */
export function fixedFields(before: readonly Cell[], after: readonly Cell[]): string[] {
  return (Object.keys(LOG) as (keyof typeof LOG)[]).filter((k) => text(before[LOG[k]]) !== text(after[LOG[k]]));
}

/** An MO whose figures a fix or a void would move, from -> to. */
export interface MovedMo { mo: string; /** Its BoM, for its name on a screen; a panel's or a box's FG. */ bom?: string; line: string; was: { done: number; status: string }; now: { done: number; status: string } }

/** An MO's own figures, the line's projection left out (ADR 0062): a paper on one order moves every later order's
 *  projected finish, which is not a figure of theirs that moved. */
const madeOf = ({ projectedFinish: _p, atRisk: _r, dueDay: _d, ...own }: OrderFigures) => own;

/** Every MO whose figures differ between two runs (its complete units, status or stage figures). `status` = the plan's
 *  delivery status column, as the engine's orders have always shown here. */
export function movedMos(before: TrackOutput, after: TrackOutput): MovedMo[] {
  const fig = (o: OrderFigures) => ({ done: Number(o.done) || 0, status: text(o.planStatus) });
  const none = { done: 0, status: "" }, row = (o: OrderFigures, was: MovedMo["was"], now: MovedMo["now"]): MovedMo => ({ mo: text(o.mo) || text(o.key), line: text(o.lineLabel), was, now });
  const was = new Map(before.result.orders.map((o) => [text(o.key), o]));
  const moved = after.result.orders.flatMap((o) => {
    const k = text(o.key), old = was.get(k); was.delete(k);
    return old && JSON.stringify(madeOf(old)) === JSON.stringify(madeOf(o)) ? [] : [row(o, old ? fig(old) : none, fig(o))];
  });
  // what is left had an order before and none after: cancelled by the change (quantity 0, ADR 0081), it moves to nothing
  return [...moved, ...[...was.values()].map((o) => row(o, fig(o), none))];
}

/** A part's pieces on a stage a change moves: before -> after against what the order needs (brief 03). */
export interface MovedPart { no: number | null; name: string; was: number; now: number; needed: number; left: number; excess: number; next: number | null }
/** A component stage a change moves: whole sets before -> after of the plan, what is left, and the parts that moved
 *  (pieces, excess, and the pieces still short for the next set). */
export interface MovedStage { mo: string; line: string; component: string; stage: string; plan: number; was: number; now: number; left: number; parts: MovedPart[] }

/** Every MO stage whose sets or pieces differ between two runs of the engine (the card's preview and its recheck): the
 *  engine's own Parts window figures (`orderPartsOf`), compared, no figure of its own. */
export function movedStages(before: readonly OrderParts[], after: readonly OrderParts[]): MovedStage[] {
  const at = (o: OrderParts, c: string, s: string) => `${o.key}|${c}|${s}`;
  const was = new Map<string, OrderParts["components"][number]["stages"][number]>();
  for (const o of before) for (const c of o.components) for (const s of c.stages) was.set(at(o, c.component, s.stage), s);
  return after.flatMap((o) => o.components.flatMap((c) => c.stages.flatMap((s): MovedStage[] => {
    const old = was.get(at(o, c.component, s.stage));
    const oldPcs = new Map((old?.parts ?? []).map((p) => [`${p.no}|${p.name}`, p.done]));
    const parts = s.parts.flatMap((p): MovedPart[] => {
      const w = oldPcs.get(`${p.no}|${p.name}`) ?? 0;
      return w === p.done ? [] : [{ no: p.no, name: p.name, was: w, now: p.done, needed: p.needed, left: p.left, excess: Math.max(p.done - p.needed, 0), next: p.next }];
    });
    return (old?.done ?? 0) === s.done && !parts.length ? []
      : [{ mo: o.mo || o.key, line: o.line, component: c.component, stage: s.stage, plan: s.plan, was: old?.done ?? 0, now: s.done, left: s.left, parts }];
  })));
}

// ---- a TrackRow's line in Change history (lib/domain/audit.ts): papers, attendance, plan rows, fixes and voids ----

type Stored = unknown;
/** The cells a Change history row kept: the cells themselves (typed attendance, plan rows) or { cells, … } (H4). */
const cellsIn = (v: Stored): Cell[] | null => (Array.isArray(v) ? (v as Cell[]) : v && typeof v === "object" && Array.isArray((v as { cells?: unknown }).cells) ? (v as { cells: Cell[] }).cells : null);
/** The file a row came in by (a paper, a plan file), as Change history keeps it. */
const fileIn = (v: Stored) => (v && typeof v === "object" && !Array.isArray(v) && typeof (v as { file?: unknown }).file === "string" ? (v as { file: string }).file : "");
/** The reason an older row kept inside its `after` (a row logged since #289 keeps it in AuditLog.reason). */
export const trackRowReason = (v: Stored) => (v && typeof v === "object" && !Array.isArray(v) && typeof (v as { reason?: unknown }).reason === "string" ? (v as { reason: string }).reason : "");

/** A production row in words: "6 × BODY at Cutting (Punch 3), 08-12 Day". */
function production(c: readonly Cell[]): string {
  const qty = c[LOG.qty], part = text(c[LOG.part]) || "units";
  const where = [text(c[LOG.stage]), text(c[LOG.machine]) ? `(${text(c[LOG.machine])})` : ""].filter(Boolean).join(" ");
  return `${typeof qty === "number" ? qty : "?"} × ${part}${where ? ` at ${where}` : ""}, ${dayOf(c[LOG.date])} ${text(c[LOG.shift])}`.trim();
}

/** What a TrackRow's Change history row did, in one sentence. */
export function trackRowSentence(r: { action: string; subject: string | null; changed: readonly string[]; before: Stored; after: Stored }): string {
  const subject = r.subject ?? "";
  const now = cellsIn(r.after), was = cellsIn(r.before), row = now ?? was ?? [];
  const from = fileIn(r.after) ? ` — from ${fileIn(r.after)}` : "";
  if (subject.startsWith("Attendance ")) {
    const fig = (c: readonly Cell[] | null) => (c ? `present ${text(c[ATT_COL.present]) || "—"}, absent ${text(c[ATT_COL.absent]) || "—"}` : "");
    if (r.action === "delete") return `Removed the attendance of ${subject.slice(11)} (${fig(was)})`;
    return was && now ? `Changed the attendance of ${subject.slice(11)}: ${fig(was)} → ${fig(now)}` : `Recorded the attendance of ${subject.slice(11)}: ${fig(now)}${from}`;
  }
  if (subject.startsWith("Plan ")) return `${r.action === "insert" ? "Added" : r.action === "delete" ? "Removed" : "Changed"} the plan order ${subject.slice(5)}${from}`;
  if (subject.startsWith("Parts map ")) {
    const did = r.changed.includes("voided") ? "Voided" : r.changed.includes("restored") ? "Put back" : r.action === "insert" ? "Added" : r.action === "delete" ? "Removed" : "Changed";
    return `${did} a line of the parts map: ${subject.slice(10)} ${text(row[4])}`.trim();
  }
  // the reason is the line's own (AuditLine.reason), not the sentence's
  const said = subject.startsWith("Extra work ") ? extraWords : production;
  if (r.changed.includes("voided")) return `Voided the record of ${said(row)}`;
  if (r.changed.includes("restored")) return `Put back the record of ${said(row)}`;
  if (r.action === "insert") return `Recorded ${said(row)}${from}`;
  if (r.action === "delete") return `Removed the record of ${said(row)}`;
  return `Fixed the record of ${said(was ?? row)}`;
}

const FIX_LABEL: Partial<Record<keyof typeof LOG, string>> = { date: "Day", mo: "MO", bom: "BoM", fg: "FG", partsNo: "Parts no." };

/** A fix's changed fields, each before and after. */
export function trackRowChanges(r: { subject: string | null; changed: readonly string[]; before: Stored; after: Stored }): { label: string; from: string; to: string }[] {
  const was = cellsIn(r.before), now = cellsIn(r.after);
  if (!was || !now) return [];
  const subject = r.subject ?? "";
  if (subject.startsWith("Attendance ")) return [];
  if (subject.startsWith("Parts map ")) return changedMapWords(was, now);
  if (subject.startsWith("Extra work ")) return extraKindOf(was) === extraKindOf(now) ? [] : [{ label: "Kind", from: extraKindOf(was), to: extraKindOf(now) }];
  if (subject.startsWith("Plan ")) {
    // a plan order's changed fields (lib/tracking/planUpload.ts FIELDS: Quantity, Remarks) are its changed cells, in column order
    const cols = now.flatMap((c, i) => (text(c) !== text(was[i]) ? [i] : []));
    return cols.length === r.changed.length ? cols.map((c, i) => ({ label: r.changed[i], from: text(was[c]) || "—", to: text(now[c]) || "—" })) : [];
  }
  return r.changed.filter((k): k is keyof typeof LOG => k in LOG).map((k) => {
    const v = (c: readonly Cell[]) => (k === "date" ? dayOf(c[LOG.date]) : text(c[LOG[k]])) || "—";
    return { label: FIX_LABEL[k] ?? k[0].toUpperCase() + k.slice(1), from: v(was), to: v(now) };
  });
}

// ---- attendance rows, as the Log's day summary shows them beside the production ----


/** A machine stop read from a paper (#969), shown with that paper on the Log; edited on Log › Machine stops. */
export interface PaperStop { id: number; recording: number; day: string; machine: string; start: string | null; end: string | null; open: boolean; hours: number; why: string }

export interface AttEntry {
  id: number;
  day: string;
  shift: string;
  dept: string;
  present: number | null;
  absent: number | null;
  vacation: number | null;
  rental: number | null;
  overtime: number | null;
  leadman: number | null;
  note: string;
  origin: "sheet" | "app";
  by: string | null;
  at: string | null;
  source: string;
  recording: number | null;
  voided: { at: string; by: string | null; reason: string | null } | null;
  /** Why it needs a look (#931, lib/tracking/logReview.ts): set by the Log's view only. */
  review?: string[];
  place?: { file: number; top: number; bottom: number };
}

/** A paper's own attendance row fixed on the Log (ADR 0120, #977): its figures and note; the day, shift and department
 *  stay (a wrong department is voided and recorded again). */
export interface AttFix { present: number | null; absent: number | null; vacation: number | null; rental: number | null; overtime: number | null; leadman: number | null; note: string }
/** The figures of an attendance row, in the order of its cells. */
export const ATT_FIGURES = ["present", "absent", "vacation", "rental", "overtime", "leadman"] as const;
/** What blocks an attendance fix: a figure that is no whole number from 0 to MAX_PEOPLE, or no figure at all. */
export function attFixIssue(f: AttFix): string | null {
  if (ATT_FIGURES.every((k) => f[k] === null)) return "no figures";
  if (ATT_FIGURES.some((k) => f[k] !== null && (!Number.isInteger(f[k]) || (f[k] as number) < 0 || (f[k] as number) > MAX_PEOPLE))) return `figures must be whole numbers from 0 to ${MAX_PEOPLE}`;
  return null;
}
/** An attendance row's fix as it starts: the row's own figures and note. */
export const attFixOf = (cells: readonly Cell[]): AttFix => {
  const n = (c: Cell | undefined) => (typeof c === "number" ? c : null);
  return { ...Object.fromEntries(ATT_FIGURES.map((k) => [k, n(cells[ATT_COL[k]])])) as Omit<AttFix, "note">, note: text(cells[ATT_COL.note]) };
};
/** The row's cells with the fix's figures and note (a blank figure an empty cell, as a paper's). */
export function attFixedCells(cells: readonly Cell[], f: AttFix): Cell[] {
  const out = [...cells];
  while (out.length <= ATT_COL.note) out.push("");
  for (const k of ATT_FIGURES) out[ATT_COL[k]] = f[k] ?? "";
  out[ATT_COL.note] = f.note.trim();
  return out;
}
/** The fields an attendance fix changed (Change history's list). */
export const attFixedFields = (before: readonly Cell[], after: readonly Cell[]): string[] =>
  ([...ATT_FIGURES, "note"] as const).filter((k) => text(before[ATT_COL[k]]) !== text(after[ATT_COL[k]]));

/** Who recorded a row, when, from what, and its void: the same on every tab the Log lists. */
function recordedOf(r: LogSourceRow) {
  return {
    origin: r.origin === "app" ? "app" as const : "sheet" as const, by: r.recordedBy, at: r.recordedAt?.toISOString() ?? null,
    source: r.origin === "app" ? r.fromFile ?? "" : "the planning sheet", recording: r.recordingId,
    voided: r.voidedAt ? { at: r.voidedAt.toISOString(), by: r.voidedBy, reason: r.voidReason } : null,
  };
}

export function attEntries(rows: readonly LogSourceRow[]): AttEntry[] {
  const n = (c: Cell | undefined) => (typeof c === "number" ? c : null);
  return rows.map((r) => {
    const c = r.cells;
    return {
      id: r.id, day: dayOf(c[ATT_COL.date]), shift: text(c[ATT_COL.shift]), dept: text(c[ATT_COL.dept]),
      present: n(c[ATT_COL.present]), absent: n(c[ATT_COL.absent]), vacation: n(c[ATT_COL.vacation]), rental: n(c[ATT_COL.rental]),
      overtime: n(c[ATT_COL.overtime]), leadman: n(c[ATT_COL.leadman]), note: text(c[ATT_COL.note]),
      ...recordedOf(r),
    };
  });
}

/** A department shift ticked "No production" on Shifts (its Zero Papers row, lib/tracking/zeroPapers.ts), as the Log
 *  lists it beside the attendance. `line` blank: every line of the department; else that line's paper alone. Ticked and unticked on Shifts only. */
export interface ZeroEntry extends ReturnType<typeof recordedOf> {
  id: number;
  day: string;
  shift: string;
  dept: string;
  line: string;
  note: string;
}

/** The note a Zero Papers row carries: the sheet's fifth column, after ZERO_COLS (zeroCells writes it). */
const ZERO_NOTE_COL = 4;

export function zeroEntries(rows: readonly LogSourceRow[]): ZeroEntry[] {
  return rows.map((r) => {
    const c = r.cells;
    return { id: r.id, day: dayOf(c[ZERO.date]), shift: text(c[ZERO.shift]), dept: text(c[ZERO.dept]), line: text(c[ZERO.line]), note: text(c[ZERO_NOTE_COL]), ...recordedOf(r) };
  });
}

/** The attendance line a department works for: the transformers', or the panels' and boxes' shared one (LV). */
export const lineOfDept = (d: string): ShopLine => (/(LV|MB|USS)/.test(d) || d === "Robot Press Machine" ? "LV" : "TR");

/** A paper row Data quality names beside the engine's own checks (#716): the same row recorded twice (all its fields,
 *  quantity and Parts # alike), or a Parts # that cannot be read on a row the engine still counted (a row it could not
 *  count is Data quality's "not counted" already). `row` = its index in the Log grid. */
export interface PaperFlag { reason: "Possible duplicate" | "Unreadable Parts #"; line: ProductLine; row: number; day: string; mo: string; bom: string; pieces: number | null; detail: string }

export function paperFlags(log: readonly (readonly Cell[])[], checks: readonly LogCheck[]): PaperFlag[] {
  const seen = new Map<string, number>(), flags: PaperFlag[] = [];
  log.forEach((row, i) => {
    const ck = checks[i], qty = row[LOG.qty];
    if (!ck || typeof qty !== "number" || qty <= 0) return;
    const numbers = partNos(text(row[LOG.partsNo]));
    const add = (reason: PaperFlag["reason"], why: string) => flags.push({
      reason, line: lineOfLog(row, ck.line), row: i, day: dayOf(row[LOG.date]), mo: text(row[LOG.mo]), bom: text(row[LOG.bom]),
      pieces: numbers ? paperPieces(qty, numbers) : null,
      detail: [row[LOG.stage], row[LOG.machine], row[LOG.part], row[LOG.partsNo] && "#" + row[LOG.partsNo], why].filter(Boolean).join(" · "),
    });
    if (!numbers) { if (ck.check.startsWith("✓")) add("Unreadable Parts #", "Parts # cannot be read"); return; }
    const key = JSON.stringify([row[LOG.date], ...[LOG.shift, LOG.stage, LOG.machine, LOG.fg, LOG.part, LOG.mo, LOG.bom].map((k) => norm(row[k])), qty, numbers]);
    const first = seen.get(key);
    if (first === undefined) seen.set(key, i);
    else add("Possible duplicate", `same as Log row ${first + 2}`);
  });
  return flags;
}
