import "server-only";
import { prisma } from "@/lib/db";
import { normMo } from "@/lib/domain/mo";
import { toISODate } from "@/lib/domain/dates";
import { CANCEL_NEEDS_NOTE, CLOSEOUT_STATUSES } from "@/lib/domain/closeout";
import { DOWNTIME_REASONS, downtimeLabel } from "@/lib/domain/downtime";
import { ROSTER_DEPTS, WORK_CENTRES } from "@/lib/domain/shifts";
import { addStop, addStopRefusal, updateStop, type AddStopForm } from "@/lib/server/downtimeWrites";
import { changeRows, guardRows } from "@/lib/server/closeoutWrites";
import { cancelRefused } from "@/lib/server/closeoutNotes";
import { DELAY_REASONS } from "@/lib/domain/delayNotes";
import { delayNoteSchema } from "@/lib/schemas/managementReport";
import { noProductionSchema } from "@/lib/schemas/shifts";
import { actorOf } from "@/lib/server/access";
import { refusalOf, UserError } from "@/lib/server/errors";
import { saveDelayNote } from "@/lib/server/managementReport";
import { reportFor } from "@/lib/server/tracking";
import { assertMayTickNoProduction, noProductionOf, saveNoProduction } from "@/lib/server/zeroPapers";
import { SHIFT_NAMES, type ShiftName } from "@/lib/tracking/intake";
import { proposeTool } from "../actions";
import type { ActionDef } from "./types";

// The floor's other records through the API (#633, phase 1 of #628): what the Shifts page and the Management report
// write by hand, on a card each, made and saved by the screen's own write (ADR 0061) with Change history. The person's
// own rights decide, as on the screen.

const DAY = { type: "string", format: "date", description: "The day, YYYY-MM-DD." } as const;
const SHIFT = { type: "string", enum: [...SHIFT_NAMES], description: "The shift." } as const;

// ---------------------------------------------------------------- No production on Shifts

interface NoProdIn { day: string; shift: ShiftName; dept: string; on: boolean }

const noProductionCard: ActionDef<NoProdIn> = {
  name: "propose_no_production", title: "Mark a shift with no production", access: "shifts.noProduction", screens: ["/shifts", "/tracker", "/"],
  description: "PROPOSE ticking (on: true) or unticking (on: false) \"No production\" for a department's shift, as the Shifts page does: a department shift that made nothing (its paper says so, or it did not work), so its missing paper is not a gap. A department with production rows on that shift is refused; untick voids the mark (kept in Change history). The person must type that department's attendance (its shift key). It changes nothing by itself: it shows the person an approval card; saved only when they tap Approve, as them.",
  schema: {
    type: "object", additionalProperties: false, required: ["day", "shift", "dept", "on"],
    properties: { day: DAY, shift: SHIFT, dept: { type: "string", maxLength: 120, description: "The department as Shifts names it (get_shift_day)." }, on: { type: "boolean", description: "true = no production; false = take the mark off." } },
  },
  parse(raw) {
    const i = raw as unknown as NoProdIn;
    const t = noProductionSchema.safeParse({ date: i.day, shift: i.shift, dept: i.dept, on: i.on });
    return t.success ? { ...i, dept: t.data.dept } : t.error.issues[0]?.message ?? "Check the day, shift and department.";
  },
  async prepare(i, ctx) {
    const refused = await refusalOf(() => assertMayTickNoProduction(ctx.user, { date: i.day, shift: i.shift, dept: i.dept }, ctx.now));
    if (refused) return refused;
    const view = await noProductionOf(i.day, i.shift);
    if (!view) return "The tracking data is not loaded yet: try again in a minute.";
    const row = view.rows.find((r) => r.dept.toLowerCase() === i.dept.toLowerCase());
    if (!row) return `${i.dept} sends no paper on ${i.day} ${i.shift} (Shifts lists ${view.rows.map((r) => r.dept).join(", ") || "none"}).`;
    if (row.ticked === i.on) return `${row.dept} on ${i.day} ${i.shift} is already ${i.on ? "marked no production" : "not marked"}.`;
    if (i.on && row.rows > 0) return `${row.dept} has ${row.rows} production rows on ${i.day} ${i.shift}: it made something, so it cannot be marked no production.`;
    return {
      title: `${i.on ? "Mark" : "Unmark"} ${row.dept}, ${i.day} ${i.shift}: no production`,
      summary: `As the Shifts page's "No production" tick, by the person through the API: ${i.on ? "the shift's missing paper stops being a gap" : "the mark is voided (kept in Change history), the paper is expected again"}.`,
      changes: [{ label: `No production · ${row.dept} · ${i.day} ${i.shift}`, before: row.ticked ? "ticked" : "not ticked", after: i.on ? "ticked" : "not ticked" }],
      risk: "low",
      snapshot: { dept: row.dept },
    };
  },
  async execute(i, by, snapshot) {
    assertMayTickNoProduction(by, { date: i.day, shift: i.shift, dept: i.dept }, new Date());
    const res = await saveNoProduction({ date: i.day, shift: i.shift, dept: snapshot.dept as string, on: i.on }, actorOf(by));
    if ("error" in res) throw new UserError(res.error, "stale");
    return `${snapshot.dept} ${i.day} ${i.shift}: ${i.on ? "no production" : "mark taken off"}, by ${by.name} through the API.`;
  },
};

// ---------------------------------------------------------------- a delayed MO's note (Management report)

interface DelayIn { day: string; mo: string; reason: string; action?: string; expected?: string }

const delayNoteCard: ActionDef<DelayIn> = {
  name: "propose_delay_note", title: "Note why an MO is delayed", access: "report.delays", screens: ["/reports"],
  description: `PROPOSE keeping a delayed MO's note on the Dashboard's orders table (was the Management report), as its row does: the delay reason (one of ${DELAY_REASONS.join(", ")}), the recovery plan in words and the expected completion day, for a report day on which the MO is Delayed (every line). A note is never changed: a new one is kept after it (the newest shows). It changes nothing by itself: it shows the person an approval card; kept only when they tap Approve, as them.`,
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
    if (hits.filter((x) => x.status === "Delayed").length > 1) return `${i.mo} is Delayed on more than one plan row: note it on the Dashboard's orders table (Reports).`;
    const n = delayNoteSchema.safeParse({ day: i.day, moKey: o.moKey, reason: i.reason, action: i.action ?? "", expected: i.expected ?? null });
    if (!n.success) return n.error.issues[0]?.message ?? "Check the note.";
    if (o.status !== "Delayed") return `Only a delayed MO takes a delay note: ${o.mo} is ${o.status || "not planned"} on ${i.day}.`;
    return {
      title: `Delay note for ${o.mo}`,
      summary: `Kept as the Dashboard's orders table keeps a note (a new MO Follow-up row), by the person through the API; it shows on the Dashboard report and its Excel from ${i.day}.`,
      changes: [
        { label: "Delay reason", before: String(o.delayReason || "none"), after: n.data.reason },
        { label: "Recovery plan", before: String(o.recoveryAction || "none"), after: n.data.action || "none" },
        { label: "Expected completion", before: String(o.expectedTyped || "none"), after: n.data.expected ?? "none" },
      ],
      risk: "low",
      snapshot: { note: n.data },
    };
  },
  async execute(_i, by, snapshot) {
    const res = await saveDelayNote(snapshot.note as Parameters<typeof saveDelayNote>[0], actorOf(by));
    if ("error" in res) throw new UserError(res.error, "stale");
    return `Delay note kept by ${by.name} through the API.`;
  },
};

// ---------------------------------------------------------------- a machine stop on Shifts

interface StopIn { day: string; machine: string; dept?: string; centre?: string; start: string; end?: string; end_day?: string; reason_code: string; note?: string; paper?: number }

const CLOCK = { type: "string", pattern: "^([01]\\d|2[0-3]):[0-5]\\d$", description: "Clock time HH:MM, factory time." } as const;

const machineStopCard: ActionDef<StopIn> = {
  name: "propose_machine_stop", title: "Record a machine stop", access: "shifts.stops", screens: ["/shifts", "/"],
  description: `PROPOSE recording a machine stop on Shifts, as the page's stops do: the machine by its name as papers write it (get_machine_stops lists them; Factory settings › Machines, ADR 0114) or, for equipment not on the list (a paint line, a welding station, a compressor), its name with its department (and work centre for Cut), the day, the start time, the end time (leave it out while the machine is still stopped: an open stop, ended later with propose_stop_end), the end day when it ended on a later day, the reason code (${DOWNTIME_REASONS.map((r) => `${r.code} = ${r.label}`).join(", ")}) and a note. The stop's rules decide (no overlap with another stop of the machine, an open stop holds it, no more than a day); the person needs the department's shift key. It changes nothing by itself: it shows the person an approval card; saved only when they tap Approve, as them.`,
  schema: {
    type: "object", additionalProperties: false, required: ["day", "machine", "start", "reason_code"],
    properties: {
      day: DAY, machine: { type: "string", maxLength: 120, description: "The machine's name as Shifts lists it (or its asset code); any name when dept is sent." },
      dept: { type: "string", enum: [...ROSTER_DEPTS], description: "Only for equipment not on the list: its department." },
      centre: { type: "string", enum: [...WORK_CENTRES], description: "Only for equipment not on the list, in Cut: its work centre." },
      start: CLOCK, end: { ...CLOCK, description: "The end time HH:MM; leave it out while still stopped." },
      end_day: { ...DAY, description: "The day it ended, when after the start day." },
      reason_code: { type: "string", enum: DOWNTIME_REASONS.map((r) => r.code), description: "Why it stopped." },
      note: { type: "string", maxLength: 200, description: "A note on the stop." },
      paper: { type: "integer", minimum: 1, description: "The recording of the paper the stop was read from (propose_record_papers' result, get_day_papers' recording): the Log shows the stop with that paper. Leave it out when no paper wrote it." },
    },
  },
  async prepare(i) {
    const name = i.machine.trim();
    const listed = await prisma.machine.findFirst({ where: { OR: [{ name: { equals: name, mode: "insensitive" } }, { code: { equals: name, mode: "insensitive" } }] }, select: { id: true, name: true, dept: true } });
    if (!listed && !i.dept) return `No machine ${i.machine} on the list (get_machine_stops lists them): for equipment not on it, send its name with dept.`;
    const m = listed ?? { id: null, name, dept: i.dept! };
    const form = stopForm(i, m.id);
    const refused = await addStopRefusal(form);
    if (refused) return refused;
    return {
      title: `Stop on ${m.name}, ${i.day} from ${i.start}`,
      summary: `Recorded as Shifts records a stop, by the person through the API${i.end ? "" : "; open until it is ended (propose_stop_end)"}.`,
      changes: [
        { label: "Machine", after: `${m.name} (${m.dept})${listed ? "" : ", not on the list"}` },
        { label: "From", after: `${i.day} ${i.start}` },
        { label: "To", after: i.end ? `${i.end_day ?? i.day} ${i.end}` : "still stopped" },
        { label: "Reason", after: `${downtimeLabel(i.reason_code, i.note ?? null)}` },
        ...(i.paper ? [{ label: "From the paper", after: `recording #${i.paper}` }] : []),
      ],
      risk: "low",
      snapshot: { machineId: m.id, name: m.name },
    };
  },
  async execute(i, by, snapshot) {
    const saved = await addStop(stopForm(i, snapshot.machineId as number | null));
    return `Stop #${saved.id} on ${String(snapshot.name)} recorded by ${by.name} through the API${saved.isOpen ? " (open)" : `, ${saved.hours} h`}.`;
  },
};

/** The Shifts form a card's stop stands for (the page's fields, as sent). */
function stopForm(i: StopIn, machineId: number | null): AddStopForm {
  return {
    date: i.day,
    // a listed machine by its id, else the equipment typed by name with its department (the page's "unlisted" stop)
    ...(machineId !== null ? { machineId: String(machineId), customName: null, customDept: null, customCentre: null } : { machineId: "custom", customName: i.machine.trim(), customDept: i.dept ?? "", customCentre: i.centre ?? "" }),
    startTime: i.start, endTime: i.end ?? null, isOpen: i.end ? "false" : "true", endDate: i.end ? i.end_day ?? null : null, endsNextDay: null, hours: null,
    reasonCode: i.reason_code, reason: i.note ?? null, paper: i.paper ? String(i.paper) : null,
  };
}

interface StopEndIn { stop_id: number; end: string; end_day?: string }

const stopEndCard: ActionDef<StopEndIn> = {
  name: "propose_stop_end", title: "End an open machine stop", access: "shifts.stops", screens: ["/shifts", "/"],
  description: "PROPOSE ending an open machine stop (get_machine_stops gives its id): the time it ran again and the day, when after the stop's day. Its machine, day, start and reason stay. It changes nothing by itself: it shows the person an approval card; saved only when they tap Approve, as them.",
  schema: {
    type: "object", additionalProperties: false, required: ["stop_id", "end"],
    properties: { stop_id: { type: "integer", minimum: 1, description: "The open stop's id." }, end: { ...CLOCK, description: "When it ran again, HH:MM." }, end_day: { ...DAY, description: "The day it ran again, when after the stop's day." } },
  },
  async prepare(i) {
    const row = await prisma.machineDowntime.findUnique({ where: { id: i.stop_id }, include: { machine: { select: { code: true } } } });
    if (!row) return `There is no stop #${i.stop_id}.`;
    if (!row.isOpen || !row.startTime) return `Stop #${i.stop_id} is not open: change it on Shifts.`;
    const label = row.machine?.code ?? row.customName ?? "equipment";
    const before = { hours: row.hours, isOpen: true, endDate: row.endDate ? toISODate(row.endDate) : null, reasonCode: row.reasonCode, reason: row.reason, startTime: row.startTime, endTime: row.endTime ?? null, endsNextDay: row.endsNextDay ?? false };
    return {
      title: `End the stop on ${label} at ${i.end_day ?? toISODate(row.date)} ${i.end}`,
      summary: "Ended as Shifts ends an open stop, by the person through the API.",
      changes: [{ label: `${label} · from ${toISODate(row.date)} ${row.startTime}`, before: "still stopped", after: `ran again ${i.end_day ?? toISODate(row.date)} ${i.end}` }],
      risk: "low",
      snapshot: { before, label },
    };
  },
  async execute(i, by, snapshot) {
    const b = snapshot.before as { hours: number; startTime: string; reasonCode: string | null; reason: string | null };
    const saved = await updateStop({
      id: i.stop_id, before: JSON.stringify(snapshot.before), startTime: b.startTime, endTime: i.end, isOpen: "false", endDate: i.end_day ?? null,
      endsNextDay: null, hours: String(b.hours), reasonCode: b.reasonCode, reason: b.reason,
    });
    return `The stop on ${String(snapshot.label)} ended (${saved.hours} h), by ${by.name} through the API.`;
  },
};

// ---------------------------------------------------------------- Closing rows

interface ClosingIn { ids: number[]; closeout_mo?: string; status?: string; note?: string }

const closingCard: ActionDef<ClosingIn> = {
  name: "propose_closing_rows", title: "Update Closing rows", access: "closeout.write", screens: ["/closeout", "/tracker"],
  description: `PROPOSE changing Closing rows (get_closeout_open_rows gives their ids; a merged line's rows together), as the page does: type their ERP MO, move their status (${CLOSEOUT_STATUSES.join(", ")}; Done = closed on the ERP now; Cancelled needs a note) and/or add a note. Never say an MO is closed on the ERP unless the person said so. The person needs the Closing key of the rows' lines. It changes nothing by itself: it shows the person an approval card; saved only when they tap Approve, as them.`,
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
    if (rows.length < ids.length) return `No Closing row ${ids.filter((id) => !rows.some((r) => r.id === id)).join(", ")} (get_closeout_open_rows).`;
    const forbidden = await refusalOf(() => guardRows(ids));
    if (forbidden) return forbidden;
    if (i.closeout_mo !== undefined && !normMo(i.closeout_mo)) return "Give the ERP MO number.";
    if (i.status && !i.note?.trim() && await cancelRefused(ids, i.status, rows.map((r) => r.status))) return CANCEL_NEEDS_NOTE;
    const what = (r: (typeof rows)[number]) => `#${r.id} ${r.line} ${r.product}`;
    return {
      title: `Closing: ${rows.length} row(s)`,
      summary: "Changed as the Closing page changes them, by the person through the API.",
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
    return `${ids.length} Closing row(s) changed by ${by.name} through the API.`;
  },
};

export const FLOOR_ACTION_TOOLS = [proposeTool(noProductionCard), proposeTool(delayNoteCard), proposeTool(machineStopCard), proposeTool(stopEndCard), proposeTool(closingCard)] as const;
