import "server-only";
import { prisma } from "@/lib/db";
import { normMo } from "@/lib/domain/mo";
import { isoOf, serialOf, toISODate } from "@/lib/domain/dates";
import { CANCEL_NEEDS_NOTE, CLOSEOUT_STATUSES } from "@/lib/domain/closeout";
import { DOWNTIME_REASONS, downtimeLabel, stopHours } from "@/lib/domain/downtime";
import { ROSTER_DEPTS, WORK_CENTRES } from "@/lib/domain/shifts";
import { addStop, deleteStop, reviewAddStop, reviewUpdateStop, updateStop, type AddStopForm, type StopReview, type UpdateStopForm } from "@/lib/server/downtimeWrites";
import { FIGURE_SCREENS } from "@/lib/server/refresh";
import { changeRows, guardRows } from "@/lib/server/closeoutWrites";
import { cancelRefused } from "@/lib/server/closeoutNotes";
import { DELAY_REASONS } from "@/lib/domain/delayNotes";
import { delayNoteSchema } from "@/lib/schemas/managementReport";
import type { ProductLine } from "@/lib/domain/lines";
import { noProductionSchema } from "@/lib/schemas/shifts";
import { actorOf } from "@/lib/server/access";
import { refusalOf, UserError } from "@/lib/server/errors";
import { saveDelayNote } from "@/lib/server/managementReport";
import { reportFor } from "@/lib/server/tracking";
import { markLineOf, tickRefusal } from "@/lib/tracking/zeroPapers";
import { assertMayTickNoProduction, noProductionOf, saveNoProduction } from "@/lib/server/zeroPapers";
import { SHIFT_NAMES, type ShiftName } from "@/lib/tracking/intake";
import { proposeTool } from "../actions";
import type { ActionDef } from "./types";

// The floor's other records through the API (#633, phase 1 of #628): what the Records page and the Management report
// write by hand, on a card each, made and saved by the screen's own write (ADR 0061) with Change history. The person's
// own rights decide, as on the screen.

const DAY = { type: "string", format: "date", description: "The day, YYYY-MM-DD." } as const;
const SHIFT = { type: "string", enum: [...SHIFT_NAMES], description: "The shift." } as const;

// ---------------------------------------------------------------- No production on Records

interface NoProdIn { day: string; shift: ShiftName; dept: string; line?: ProductLine; on: boolean }

const noProductionCard: ActionDef<NoProdIn> = {
  name: "propose_no_production", title: "Mark a shift with no production", access: "shifts.noProduction", screens: FIGURE_SCREENS,
  description: "PROPOSE ticking (on: true) or unticking (on: false) \"No production\" for a department's shift, as the Records page does: a department shift that made nothing (its paper says so, or it did not work), so its missing paper is not a gap. A department that hands in a paper of the LV panels and one of the meter boxes can be marked for one of them alone (line: LV or MB); without line the whole department is marked. One with production rows on that shift is refused; untick voids the mark (kept in Change history). The person must type that department's attendance (its shift key). It changes nothing by itself: it shows the person an approval card; saved only when they tap Approve, as them.",
  schema: {
    type: "object", additionalProperties: false, required: ["day", "shift", "dept", "on"],
    properties: { day: DAY, shift: SHIFT, dept: { type: "string", maxLength: 120, description: "The department as Records names it (get_shift_day)." }, line: { type: "string", enum: ["LV", "MB"], description: "Only that line's paper of the department; left out = the whole department." }, on: { type: "boolean", description: "true = no production; false = take the mark off." } },
  },
  parse(raw) {
    const i = raw as unknown as NoProdIn;
    const t = noProductionSchema.safeParse({ date: i.day, shift: i.shift, dept: i.dept, line: i.line, on: i.on });
    return t.success ? { ...i, dept: t.data.dept } : t.error.issues[0]?.message ?? "Check the day, shift and department.";
  },
  async prepare(i, ctx) {
    const refused = await refusalOf(() => assertMayTickNoProduction(ctx.user, { date: i.day, shift: i.shift, dept: i.dept }, ctx.now));
    if (refused) return refused;
    const view = await noProductionOf(i.day, i.shift);
    if (!view) return "The tracking data is not loaded yet: try again in a minute.";
    const row = view.rows.find((r) => r.dept.toLowerCase() === i.dept.toLowerCase());
    if (!row) return `${i.dept} sends no paper on ${i.day} ${i.shift} (Records lists ${view.rows.map((r) => r.dept).join(", ") || "none"}).`;
    const line = markLineOf(row, i.line ?? ""), own = line ? row.byLine.find((x) => x.line === line)?.ticked ?? false : row.ticked, name = `${row.dept}${line && ` (${line} only)`}`;
    if (line && row.ticked) return i.on ? `${row.dept} on ${i.day} ${i.shift} is already marked no production, every line of it.` : `${row.dept} on ${i.day} ${i.shift} is marked whole: take that mark off without a line.`;
    const marked = row.byLine.filter((x) => x.ticked).map((x) => x.line);
    if (!i.on && !own && !line && marked.length) return `${row.dept} on ${i.day} ${i.shift} is marked for ${marked.join(" and ")} alone: name the line to take it off.`;
    if (own === i.on) return `${name} on ${i.day} ${i.shift} is already ${i.on ? "marked no production" : "not marked"}.`;
    const no = i.on ? tickRefusal(row, i.shift, line) : null;
    if (no) return no;
    const unread = i.on && line && row.noLine > 0 ? ` ${row.noLine} of the department's rows on this shift name no line: look that none of them is ${line}.` : "";
    return {
      title: `${i.on ? "Mark" : "Unmark"} ${name}, ${i.day} ${i.shift}: no production`,
      summary: `As the Records page's "No production" tick, by the person: ${i.on ? "the shift's missing paper stops being a gap" : "the mark is voided (kept in Change history), the paper is expected again"}.${unread}`,
      changes: [{ label: `No production · ${name} · ${i.day} ${i.shift}`, before: own ? "ticked" : "not ticked", after: i.on ? "ticked" : "not ticked" }],
      risk: "low",
      snapshot: { dept: row.dept },
    };
  },
  async execute(i, by, snapshot) {
    assertMayTickNoProduction(by, { date: i.day, shift: i.shift, dept: i.dept }, new Date());
    const res = await saveNoProduction({ date: i.day, shift: i.shift, dept: snapshot.dept as string, line: i.line ?? "", on: i.on }, actorOf(by));
    if ("error" in res) throw new UserError(res.error, "stale");
    return `${snapshot.dept}${i.line ? ` (${i.line})` : ""} ${i.day} ${i.shift}: ${i.on ? "no production" : "mark taken off"}, by ${by.name}.`;
  },
};

// ---------------------------------------------------------------- a delayed MO's note (Management report)

interface DelayIn { day: string; mo: string; reason: string; action?: string; expected?: string }

/** What an order's notes hold now, as a card shows it: a day may stand as its number, and a dash for nothing. */
const typed = (v: unknown) => { const t = typeof v === "number" ? isoOf(Math.floor(v)) : String(v ?? "").trim(); return t && t !== "-" ? t : "none"; };
const heldOf = (o: { delayReason: unknown; recoveryAction: unknown; expectedTyped: unknown }) => ({ reason: typed(o.delayReason), action: typed(o.recoveryAction), expected: typed(o.expectedTyped) });

const delayNoteCard: ActionDef<DelayIn> = {
  name: "propose_delay_note", title: "Note why an MO is delayed", access: "report.delays", screens: FIGURE_SCREENS,
  description: `PROPOSE keeping a delayed MO's note on Orders (was the Management report), as its row does: the delay reason (one of ${DELAY_REASONS.join(", ")}), the recovery plan in words and the expected completion day, for a report day on which the MO is Delayed (every line). A recovery plan or an expected day left out stays as the older note has it. A note is never changed: a new one is kept after it (the newest shows). It changes nothing by itself: it shows the person an approval card; kept only when they tap Approve, as them.`,
  schema: {
    type: "object", additionalProperties: false, required: ["day", "mo", "reason"],
    properties: {
      day: { ...DAY, description: "The report day (a recorded day) on which the MO is Delayed." },
      mo: { type: "string", maxLength: 200, description: "The MO as the plans write it." },
      reason: { type: "string", enum: [...DELAY_REASONS], description: "The delay reason." },
      action: { type: "string", maxLength: 500, description: "The recovery plan, in words." },
      expected: { type: "string", format: "date", description: "The expected completion day, YYYY-MM-DD (not before the report day)." },
    },
  },
  async prepare(i) {
    const rep = await reportFor(i.day, "full");
    if (!rep?.out.result) return "The tracking data is not loaded yet: try again in a minute.";
    const hits = rep.out.result.orders.filter((o) => normMo(o.mo) === normMo(i.mo));
    if (!hits.length) return `${i.mo} is not in the plans.`;
    const o = hits.find((x) => x.status === "Delayed") ?? hits[0];
    if (hits.filter((x) => x.status === "Delayed").length > 1) return `${i.mo} is Delayed on more than one plan row: note it on the Orders page.`;
    const n = delayNoteSchema.safeParse({ day: i.day, moKey: o.moKey, reason: i.reason, action: i.action ?? "", expected: i.expected ?? null }), held = heldOf(o);
    if (!n.success) return n.error.issues[0]?.message ?? "Check the note.";
    if (o.status !== "Delayed") return `Only a delayed MO takes a delay note: ${o.mo} is ${o.status || "not planned"} on ${i.day}.`;
    // what was not said is left out of the note, so the older one's stands (as saveDelayReasons keeps it)
    const { action, expected, ...said } = n.data, note = { ...said, ...(i.action !== undefined && { action }), ...(i.expected !== undefined && { expected }) };
    return {
      title: `Delay note for ${o.mo}`,
      summary: `Kept as Orders keeps a note (a new MO Follow-up row), by the person; it shows on the Orders page and in the reports from ${i.day}.`,
      changes: [
        { label: "Delay reason", before: held.reason, after: n.data.reason },
        { label: "Recovery plan", ...(i.action !== undefined && { before: held.action }), after: i.action !== undefined ? action || "none" : held.action },
        { label: "Expected completion", ...(i.expected !== undefined && { before: held.expected }), after: i.expected !== undefined ? expected ?? "none" : held.expected },
        { label: "Noted on", after: i.day },
      ],
      risk: "low",
      snapshot: { note, held },
    };
  },
  async recheck(i, snapshot) {
    const orders = (await reportFor(i.day, "full"))?.out.result?.orders.filter((o) => o.moKey === (snapshot.note as { moKey: string }).moKey) ?? [];
    const o = orders.find((x) => x.status === "Delayed") ?? orders[0];
    // a card made before the notes were kept in it
    const held = snapshot.held as ReturnType<typeof heldOf> | undefined, now = o && heldOf(o);
    return held && now && (now.reason !== held.reason || now.action !== held.action || now.expected !== held.expected) ? "Its notes changed after this card was made: ask for it again." : null;
  },
  async execute(_i, by, snapshot) {
    const res = await saveDelayNote(snapshot.note as Parameters<typeof saveDelayNote>[0], actorOf(by));
    if ("error" in res) throw new UserError(res.error, "stale");
    return `Delay note kept by ${by.name}.`;
  },
};

// ---------------------------------------------------------------- a machine stop on Records

interface StopIn { day: string; machine: string; dept?: string; centre?: string; start?: string; end?: string; end_day?: string; hours?: number; shift?: string; reason_code: string; note?: string; paper?: number; record_anyway?: boolean }

/** The yes to a stop flagged as recorded already (ADR 0133). */
const STOP_ANYWAY = { type: "boolean", description: "Only when the person said to save a stop flagged as a possible repeat (the same machine, day and shift as a recorded one, one of the two with no clock time): it is another stop." } as const;
/** What a card answers when its stop is refused, or may repeat a recorded one and nobody said yes; null: go on. */
const stopAsk = (r: StopReview, anyway: boolean | undefined): string | null =>
  r.refused ?? (r.repeats && !anyway ? `${r.repeats} Ask the person whether it is another stop; send their yes as record_anyway, or leave it out.` : null);
/** The yes a card carries to the save: the question it showed, so a stop recorded since is asked about. */
const agreed = (snapshot: Record<string, unknown>) => ({ anyway: (snapshot.anyway as string | null) ?? null });
const repeatLine = (r: StopReview) => (r.repeats ? [{ label: "Saved anyway", after: r.repeats }] : []);

const CLOCK = { type: "string", pattern: "^([01]\\d|2[0-3]):[0-5]\\d$", description: "Clock time HH:MM, factory time." } as const;

const machineStopCard: ActionDef<StopIn> = {
  name: "propose_machine_stop", title: "Record a machine stop", access: "shifts.stops", screens: FIGURE_SCREENS,
  description: `PROPOSE recording a machine stop on Records, as the page's stops do: the machine by its name as papers write it (get_machine_stops lists them; Factory settings › Machines, ADR 0114) or, for equipment not on the list (a paint line, a welding station, a compressor), its name with its department (and work centre for Cut), the day, the start time, the end time (leave it out while the machine is still stopped: an open stop, ended later with propose_stop_end), the end day when it ended on a later day; when the paper gives NO clock time, send no start and no end but its duration in hours and its shift (Beda 16-12: never estimate a time window), the reason code (${DOWNTIME_REASONS.map((r) => `${r.code} = ${r.label}`).join(", ")}) and a note. The stop's rules decide (no overlap with another stop of the machine, an open stop holds it, no more than a day; one on the same machine, day and shift as a recorded stop, either with no clock time, is asked about: record_anyway); the person needs the department's shift key. It changes nothing by itself: it shows the person an approval card; saved only when they tap Approve, as them.`,
  schema: {
    type: "object", additionalProperties: false, required: ["day", "machine", "reason_code"],
    properties: {
      day: DAY, machine: { type: "string", maxLength: 120, description: "The machine's name as Records lists it (or its asset code); any name when dept is sent." },
      dept: { type: "string", enum: [...ROSTER_DEPTS], description: "Only for equipment not on the list: its department." },
      centre: { type: "string", enum: [...WORK_CENTRES], description: "Only for equipment not on the list, in Cut: its work centre." },
      start: CLOCK, end: { ...CLOCK, description: "The end time HH:MM; leave it out while still stopped." },
      end_day: { ...DAY, description: "The day it ended, when after the start day." },
      hours: { type: "number", minimum: 0.25, maximum: 24, description: "Only with no start: how long it stood, in hours, as the paper says." },
      shift: { type: "string", enum: [...SHIFT_NAMES], description: "Only with no start: the shift it stood in." },
      reason_code: { type: "string", enum: DOWNTIME_REASONS.map((r) => r.code), description: "Why it stopped." },
      note: { type: "string", maxLength: 200, description: "A SHORT note on the stop (one line)." },
      paper: { type: "integer", minimum: 1, description: "The recording of the paper the stop was read from (propose_record_papers' result, get_day_papers' recording): Records shows the stop with that paper. Leave it out when no paper wrote it." },
      record_anyway: STOP_ANYWAY,
    },
  },
  /** The day it ended and the quarters of an hour that will be saved, so that the card shows them. */
  parse(raw) {
    const i = raw as unknown as StopIn, day = serialOf(i.day);
    if (day === null) return "That day is not on the calendar.";
    return {
      ...i,
      ...(i.start && i.end && !i.end_day && { end_day: i.end < i.start ? isoOf(day + 1) : i.day }),
      ...(i.hours !== undefined && { hours: stopHours(i.hours) }),
    };
  },
  async prepare(i) {
    if (!i.start && (i.end || i.end_day)) return "An end needs its start: with no clock time on the paper, send hours and shift only.";
    if (!i.start && (!i.hours || !i.shift)) return "With no start time, send the stop's hours and shift (the paper's duration).";
    if (i.start && (i.hours || i.shift)) return "Hours and shift are for a stop with no clock time: with a start, send start / end only.";
    const name = i.machine.trim();
    const listed = await prisma.machine.findFirst({ where: { OR: [{ name: { equals: name, mode: "insensitive" } }, { code: { equals: name, mode: "insensitive" } }] }, select: { id: true, name: true, dept: true } });
    if (!listed && !i.dept) return `No machine ${i.machine} on the list (get_machine_stops lists them): for equipment not on it, send its name with dept.`;
    const m = listed ?? { id: null, name, dept: i.dept! };
    const form = stopForm(i, m.id);
    const review = await reviewAddStop(form), ask = stopAsk(review, i.record_anyway);
    if (ask) return ask;
    return {
      title: i.start ? `Stop on ${m.name}, ${i.day} from ${i.start}` : `Stop on ${m.name}, ${i.day} ${i.shift}, ${i.hours} h`,
      summary: `Recorded as Records records a stop, by the person${i.start && !i.end ? "; open until it is ended (propose_stop_end)" : ""}.`,
      changes: [
        { label: "Machine", after: `${m.name} (${m.dept})${listed ? "" : ", not on the list"}` },
        ...(i.start
          ? [{ label: "From", after: `${i.day} ${i.start}` }, { label: "To", after: i.end ? `${i.end_day ?? i.day} ${i.end}` : "still stopped" }]
          : [{ label: "When", after: `${i.day} ${i.shift} shift, no clock time` }, { label: "Duration", after: `${i.hours} h` }]),
        { label: "Reason", after: `${downtimeLabel(i.reason_code, i.note ?? null)}` },
        ...(i.note?.trim() ? [{ label: "Note", after: i.note.trim() }] : []),
        ...(i.paper ? [{ label: "From the paper", after: `recording #${i.paper}` }] : []),
        ...repeatLine(review),
      ],
      risk: "low",
      snapshot: { machineId: m.id, name: m.name, anyway: review.repeats },
    };
  },
  async execute(i, by, snapshot) {
    const saved = await addStop({ ...stopForm(i, snapshot.machineId as number | null), ...agreed(snapshot) });
    return `Stop #${saved.id} on ${String(snapshot.name)} recorded by ${by.name}${saved.isOpen ? " (open)" : `, ${saved.hours} h`}.`;
  },
};

/** The Records form a card's stop stands for (the page's fields, as sent). */
function stopForm(i: StopIn, machineId: number | null): AddStopForm {
  return {
    date: i.day,
    // a listed machine by its id, else the equipment typed by name with its department (the page's "unlisted" stop)
    ...(machineId !== null ? { machineId: String(machineId), customName: null, customDept: null, customCentre: null } : { machineId: "custom", customName: i.machine.trim(), customDept: i.dept ?? "", customCentre: i.centre ?? "" }),
    ...(i.start
      ? { startTime: i.start, endTime: i.end ?? null, isOpen: i.end ? "false" : "true", endDate: i.end ? i.end_day ?? null : null, endsNextDay: null, hours: null, shift: null }
      : { startTime: null, endTime: null, isOpen: null, endDate: null, endsNextDay: null, hours: String(i.hours ?? ""), shift: i.shift ?? null }),
    reasonCode: i.reason_code, reason: i.note ?? null, paper: i.paper ? String(i.paper) : null, anyway: null,
  };
}

interface StopEndIn { stop_id: number; end: string; end_day?: string; record_anyway?: boolean }
type StopBefore = { hours: number; startTime: string | null; reasonCode: string | null; reason: string | null };
const endForm = (i: StopEndIn, b: StopBefore): UpdateStopForm => ({
  id: i.stop_id, before: JSON.stringify(b), startTime: b.startTime, endTime: i.end, isOpen: "false", endDate: i.end_day ?? null,
  endsNextDay: null, hours: String(b.hours), shift: null, reasonCode: b.reasonCode, reason: b.reason, anyway: null,
});

const stopEndCard: ActionDef<StopEndIn> = {
  name: "propose_stop_end", title: "End an open machine stop", access: "shifts.stops", screens: FIGURE_SCREENS,
  description: "PROPOSE ending an open machine stop (get_machine_stops gives its id): the time it ran again and the day, when after the stop's day. Its machine, day, start and reason stay. It changes nothing by itself: it shows the person an approval card; saved only when they tap Approve, as them.",
  schema: {
    type: "object", additionalProperties: false, required: ["stop_id", "end"],
    properties: { stop_id: { type: "integer", minimum: 1, description: "The open stop's id." }, end: { ...CLOCK, description: "When it ran again, HH:MM." }, end_day: { ...DAY, description: "The day it ran again, when after the stop's day." }, record_anyway: STOP_ANYWAY },
  },
  async prepare(i) {
    const row = await prisma.machineDowntime.findUnique({ where: { id: i.stop_id }, include: { machine: { select: { code: true } } } });
    if (!row) return `There is no stop #${i.stop_id}.`;
    if (!row.isOpen || !row.startTime) return `Stop #${i.stop_id} is not open: change it on Records.`;
    const label = row.machine?.code ?? row.customName ?? "equipment";
    const before = { hours: row.hours, isOpen: true, endDate: row.endDate ? toISODate(row.endDate) : null, reasonCode: row.reasonCode, reason: row.reason, startTime: row.startTime, endTime: row.endTime ?? null, endsNextDay: row.endsNextDay ?? false };
    const review = await reviewUpdateStop(endForm(i, before)), ask = stopAsk(review, i.record_anyway);
    if (ask) return ask;
    return {
      title: `End the stop on ${label} at ${i.end_day ?? toISODate(row.date)} ${i.end}`,
      summary: "Ended as Records ends an open stop, by the person.",
      changes: [{ label: `${label} · from ${toISODate(row.date)} ${row.startTime}`, before: "still stopped", after: `ran again ${i.end_day ?? toISODate(row.date)} ${i.end}` }, ...repeatLine(review)],
      risk: "low",
      snapshot: { before, label, anyway: review.repeats },
    };
  },
  async execute(i, by, snapshot) {
    const saved = await updateStop({ ...endForm(i, snapshot.before as StopBefore), ...agreed(snapshot) });
    return `The stop on ${String(snapshot.label)} ended (${saved.hours} h), by ${by.name}.`;
  },
};

// ---------------------------------------------------------------- a stop fixed or deleted (Beda 16-12)

interface StopFixIn { stop_id: number; start?: string; end?: string; end_day?: string; hours?: number; shift?: string; reason_code?: string; note?: string; record_anyway?: boolean }
type StopAfter = { startTime: string | null; endTime: string | null; endDate: string | null; hours: number; shift: string | null; reasonCode: string | null; reason: string | null };
const fixForm = (i: StopFixIn, before: unknown, a: StopAfter): UpdateStopForm => ({
  id: i.stop_id, before: JSON.stringify(before), startTime: a.startTime, endTime: a.endTime, isOpen: a.startTime ? (a.endTime ? "false" : "true") : null,
  endDate: a.endDate, endsNextDay: null, hours: String(a.hours), shift: a.shift, reasonCode: a.reasonCode, reason: a.reason, anyway: null,
});

/** A stop as stored, for a card's before and the stale check `updateStop` makes. */
async function stopOf(id: number) {
  const row = await prisma.machineDowntime.findUnique({ where: { id }, include: { machine: { select: { name: true } } } });
  if (!row) return null;
  const before = { hours: row.hours, isOpen: row.isOpen, endDate: row.endDate ? toISODate(row.endDate) : null, reasonCode: row.reasonCode, reason: row.reason, startTime: row.startTime, endTime: row.endTime, endsNextDay: row.endsNextDay };
  const when = row.startTime ? `${row.startTime} -> ${row.isOpen ? "still stopped" : row.endTime}` : `${row.shift ?? "no shift"}, ${row.hours} h, no clock time`;
  return { row, before, label: `${row.machine?.name ?? row.customName ?? "equipment"} · ${toISODate(row.date)} ${when}` };
}

const stopFixCard: ActionDef<StopFixIn> = {
  name: "propose_stop_fix", title: "Fix a machine stop", access: "shifts.stops", screens: FIGURE_SCREENS,
  description: "PROPOSE fixing a recorded machine stop (get_machine_stops gives its id): its clock times (start / end / end_day), or, when the paper gives no clock time, its hours and shift with no start (this takes an estimated time window off: Beda 16-12), its reason code and a SHORT note. A field left out keeps the stop's own. Its machine and day stay. It changes nothing by itself: it shows the person an approval card; saved only when they tap Approve, as them.",
  schema: {
    type: "object", additionalProperties: false, required: ["stop_id"],
    properties: {
      stop_id: { type: "integer", minimum: 1, description: "The stop's id." },
      start: CLOCK, end: { ...CLOCK, description: "The end time HH:MM." }, end_day: { ...DAY, description: "The day it ended, when after the stop's day." },
      hours: { type: "number", minimum: 0.25, maximum: 24, description: "With no start: how long it stood, in hours; the clock times are taken off." },
      shift: { type: "string", enum: [...SHIFT_NAMES], description: "With hours: the shift it stood in." },
      reason_code: { type: "string", enum: DOWNTIME_REASONS.map((r) => r.code), description: "Why it stopped." },
      note: { type: "string", maxLength: 200, description: "A SHORT note (one line); an empty text clears it." },
      record_anyway: STOP_ANYWAY,
    },
  },
  async prepare(i) {
    const s = await stopOf(i.stop_id);
    if (!s) return `There is no stop #${i.stop_id}.`;
    if (i.hours !== undefined && (i.start || i.end)) return "Send either clock times or hours with a shift, not both.";
    const timed = i.start !== undefined || i.end !== undefined || (i.hours === undefined && !!s.row.startTime);
    if (i.hours !== undefined && !(i.shift ?? s.row.shift)) return "With hours, send the shift it stood in.";
    const after = {
      startTime: timed ? i.start ?? s.row.startTime : null, endTime: timed ? i.end ?? s.row.endTime : null,
      endDate: timed ? i.end_day ?? (s.row.endDate ? toISODate(s.row.endDate) : null) : null,
      hours: i.hours ?? s.row.hours, shift: timed ? null : i.shift ?? s.row.shift,
      reasonCode: i.reason_code ?? s.row.reasonCode, reason: i.note ?? s.row.reason,
    };
    const review = await reviewUpdateStop(fixForm(i, s.before, after)), ask = stopAsk(review, i.record_anyway);
    if (ask) return ask;
    const nowWhen = after.startTime ? `${after.startTime} -> ${after.endTime ?? "still stopped"}` : `${after.shift} shift, ${after.hours} h, no clock time`;
    return {
      title: `Fix the stop ${s.label}`,
      summary: "Saved as Records saves a stop's change, by the person; its machine and day stay.",
      changes: [
        { label: "When", before: s.label.split(" · ")[1], after: `${toISODate(s.row.date)} ${nowWhen}` },
        { label: "Reason", before: downtimeLabel(s.row.reasonCode, s.row.reason), after: downtimeLabel(after.reasonCode, after.reason) },
        ...((s.row.reason ?? "") !== (after.reason ?? "") ? [{ label: "Note", before: s.row.reason || "none", after: after.reason || "none" }] : []),
        ...repeatLine(review),
      ],
      risk: "low",
      snapshot: { before: s.before, after, anyway: review.repeats },
    };
  },
  async execute(i, by, snapshot) {
    const saved = await updateStop({ ...fixForm(i, snapshot.before, snapshot.after as StopAfter), ...agreed(snapshot) });
    return `Stop #${i.stop_id} fixed by ${by.name} (${saved.hours} h).`;
  },
};

interface StopDeleteIn { stop_id: number; why: string }

const stopDeleteCard: ActionDef<StopDeleteIn> = {
  name: "propose_stop_delete", title: "Delete a machine stop", access: "shifts.stops", screens: FIGURE_SCREENS,
  description: "PROPOSE deleting a recorded machine stop (get_machine_stops gives its id), as Records deletes one: a stop recorded twice or on the wrong machine / day (record it again right with propose_machine_stop). Its hours come back to the machine's day; Change history keeps it. It changes nothing by itself: it shows the person an approval card; saved only when they tap Approve, as them.",
  schema: {
    type: "object", additionalProperties: false, required: ["stop_id", "why"],
    properties: { stop_id: { type: "integer", minimum: 1, description: "The stop's id." }, why: { type: "string", minLength: 3, maxLength: 200, description: "Why it goes, short." } },
  },
  async prepare(i) {
    const s = await stopOf(i.stop_id);
    if (!s) return `There is no stop #${i.stop_id}.`;
    return { title: `Delete the stop ${s.label}`, summary: `Deleted as Records deletes a stop, by the person: ${i.why}.`, changes: [{ label: s.label, before: downtimeLabel(s.row.reasonCode, s.row.reason), after: "deleted" }], risk: "high", snapshot: {} };
  },
  async execute(i, by) {
    await deleteStop(i.stop_id);
    return `Stop #${i.stop_id} deleted by ${by.name} (${i.why}).`;
  },
};

// ---------------------------------------------------------------- closing log rows

interface ClosingIn { ids: number[]; closeout_mo?: string; status?: string; note?: string }

const closingCard: ActionDef<ClosingIn> = {
  name: "propose_closing_rows", title: "Update closing log rows", access: "closeout.write", screens: FIGURE_SCREENS,
  description: `PROPOSE changing closing log rows (get_closeout_open_rows gives their ids; a merged line's rows together), as the page does: type their ERP MO, move their status (${CLOSEOUT_STATUSES.join(", ")}; Done = closed on the ERP now; Cancelled needs a note) and/or add a note. Never say an MO is closed on the ERP unless the person said so. The person needs the closing log's key of the rows' lines. It changes nothing by itself: it shows the person an approval card; saved only when they tap Approve, as them.`,
  schema: {
    type: "object", additionalProperties: false, required: ["ids"],
    properties: {
      ids: { type: "array", minItems: 1, maxItems: 50, items: { type: "integer", minimum: 1 }, description: "The rows' ids." },
      closeout_mo: { type: "string", maxLength: 60, description: "The ERP MO to type on them." },
      status: { type: "string", enum: [...CLOSEOUT_STATUSES], description: "Their new status." },
      note: { type: "string", maxLength: 1000, description: "A note added to each row." },
    },
  },
  async prepare(i) {
    if (!i.closeout_mo && !i.status && !i.note) return "Say what to change: the ERP MO, the status or a note.";
    const ids = [...new Set(i.ids)];
    const rows = await prisma.closeoutEntry.findMany({ where: { id: { in: ids } }, select: { id: true, line: true, product: true, closeoutMo: true, status: true } });
    if (rows.length < ids.length) return `No closing log row ${ids.filter((id) => !rows.some((r) => r.id === id)).join(", ")} (get_closeout_open_rows).`;
    const forbidden = await refusalOf(() => guardRows(ids));
    if (forbidden) return forbidden;
    if (i.closeout_mo !== undefined && !normMo(i.closeout_mo)) return "Give the ERP MO number.";
    if (i.status && !i.note?.trim() && await cancelRefused(ids, i.status, rows.map((r) => r.status))) return CANCEL_NEEDS_NOTE;
    const what = (r: (typeof rows)[number]) => `#${r.id} ${r.line} ${r.product}`;
    return {
      title: `Closing log: ${rows.length} row(s)`,
      summary: "Changed as the closing log (Handover) changes them, by the person.",
      changes: rows.flatMap((r) => [
        ...(i.closeout_mo ? [{ label: `${what(r)} · ERP MO`, before: r.closeoutMo || "none", after: i.closeout_mo }] : []),
        ...(i.status ? [{ label: `${what(r)} · status`, before: r.status, after: i.status }] : []),
        ...(i.note ? [{ label: `${what(r)} · note`, after: i.note }] : []),
      ]),
      risk: i.status ? "high" : "low",
      snapshot: { ids },
    };
  },
  async execute(i, by, snapshot) {
    const ids = snapshot.ids as number[];
    await changeRows(ids, { mo: i.closeout_mo, status: i.status, note: i.note });
    return `${ids.length} closing log row(s) changed by ${by.name}.`;
  },
};

export const FLOOR_ACTION_TOOLS = [proposeTool(noProductionCard), proposeTool(delayNoteCard), proposeTool(machineStopCard), proposeTool(stopEndCard), proposeTool(stopFixCard), proposeTool(stopDeleteCard), proposeTool(closingCard)] as const;
