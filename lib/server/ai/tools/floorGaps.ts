import "server-only";
import { TRACKER_LV_TAB } from "@/lib/domain/tabs";
import type { MachineDowntime } from "@prisma/client";
import { prisma } from "@/lib/db";
import { hasPerm } from "@/lib/server/auth";
import { readWorklistPush } from "@/lib/server/rowSnapshots";
import { addOutsidePlanWork, removeWorklistPush } from "@/app/worklist/actions";
import { updateDowntime } from "@/app/shifts/downtimeActions";
import { setMeterBoxKind } from "@/app/lv/actions";
import { DEPTS, ITEMS, applicableItems, ospOf, type Dept, type Item } from "@/lib/domain/constants";
import { deptPermKey, linePermKey, shiftPermKey } from "@/lib/domain/permissions";
import { holdRefusal, isOnHold } from "@/lib/domain/hold";
import { DOWNTIME_REASONS, downtimeLabel, isDowntimeCode, stopDurationLabel, stopHours, MAX_STOP_HOURS, type DowntimeCode } from "@/lib/domain/downtime";
import { stopPeriodBounds } from "@/lib/domain/downtimePeriods";
import { isRosterDept } from "@/lib/domain/shifts";
import { factoryWallClockMs, toISODate } from "@/lib/domain/dates";
import { addDaysISO } from "@/lib/domain/dateSlicer";
import { LV_PART_ITEMS, MB_KIND_LABEL, MB_PART_ITEM, isMbKindOverride, mbKindOf, mbKindOfProduct, partsOf, type MbKindOverride } from "@/lib/domain/meterBox";
import { cell, type AiChange } from "@/lib/domain/aiActions";
import { formOf, type ToolCtx, type WriteTool } from "./types";

// The everyday floor actions the assistant had no tool for: Fabrication's
// "Outside the weekly plan" ＋ Add work and an admin taking a pushed line off a
// worklist, correcting a machine stop and how an LV order is made (part by
// part or one piece). Each runs the
// screen's own action as the person; an undo puts the row back through the
// same action, or through the restore the Plan Tracker's push already has
// (restore_worklist_push).
//
// A group row's output (recordGroupOutput) has no tool of its own: the
// rows it would spread are recorded MO by MO with record_output, and a BOM's
// rows without an MO are spread with spread_bom_output (dailyLog.ts).

const MO = { type: "string", minLength: 1, maxLength: 60, description: "The MO number exactly as on the Plan Tracker (e.g. PF01/MO/12345)." } as const;
const ITEM = { type: "string", enum: ITEMS, description: "The component: CF core frame, TC top cover, TN tank, CB cable box, AR arrester, MB monobloc box." } as const;
const TAB_OF: Record<Dept, string> = { Cut: "worklist.cut", Welding: "worklist.welding", ShotBlast: "worklist.shotblast", Painting: "worklist.painting" };
const NOT_OPEN = "That worklist is not opened for you, so the assistant cannot work on it for you.";
/** The key the Plan Tracker's push (and its restore) asks for. */
const PUSH_PERM = "tracker.push";

/** The pieces a pushed line still has open: its quantity less the output
 *  recorded since it was made (baseDone). */
const openOf = (p: { qty: number; baseDone: number }, done: number) => Math.max(0, p.qty - Math.max(0, done - p.baseDone));

async function doneOf(dept: string, mo: string, item: string): Promise<number> {
  const a = await prisma.handoverEntry.aggregate({ where: { mo, item, dept }, _sum: { qty: true } });
  return a._sum.qty ?? 0;
}

// ------------------------------------------------- outside the weekly plan

interface OutsideInput {
  mo: string;
  item: Item;
  qty: number;
}

interface OutsidePlan {
  bom: string;
  remaining: number;
  open: number;
  done: number;
}

/** What Fabrication's ＋ Add work would do, by the action's own rules — or
 *  what it would refuse. */
async function planOutside(i: OutsideInput): Promise<OutsidePlan | { error: string }> {
  const order = await prisma.masterOrder.findUnique({ where: { mo: i.mo } });
  if (!order) return { error: `${i.mo} is not on the Plan Tracker.` };
  if (order.line === "LV") return { error: `${i.mo} is an LV panel order — panels are recorded on the LV worklists.` };
  if (order.status !== "open") return { error: `${i.mo} is closed.` };
  if (isOnHold(order)) return { error: holdRefusal(i.mo) };
  if (!applicableItems(order).includes(i.item)) return { error: `${i.mo} does not need ${i.item}.` };
  const newest = await prisma.plan.findFirst({ where: { planNo: { gt: 0 } }, orderBy: { planNo: "desc" }, select: { planNo: true } });
  const onTheWeek = newest ? await prisma.planSchedule.findFirst({ where: { planNo: newest.planNo, mo: i.mo, item: i.item, qty: { gt: 0 } }, select: { id: true } }) : null;
  if (newest && onTheWeek) return { error: `${i.item} of ${i.mo} is on this week's plan (plan ${newest.planNo}) — record it on the weekly plan of the fabrication worklist.` };
  const done = await doneOf("Cut", i.mo, i.item);
  const remaining = Math.max(0, order.planQty - ospOf(order, i.item) - done);
  const existing = await prisma.worklistPush.findUnique({ where: { dept_mo_item: { dept: "Cut", mo: i.mo, item: i.item } } });
  const open = existing ? openOf(existing, done) : 0;
  if (open + i.qty > remaining) {
    return { error: open > 0 ? `Only ${remaining} ${i.item} of ${i.mo} are still to cut, and ${open} are already on the list.` : `Only ${remaining} ${i.item} of ${i.mo} are still to cut.` };
  }
  return { bom: order.bom, remaining, open, done };
}

export const addOutsidePlanWorkTool: WriteTool<OutsideInput> = {
  kind: "write",
  name: "add_outside_plan_work",
  title: "Add work outside the weekly plan",
  description:
    "Fabrication's \"Outside the weekly plan\" ＋ Add work: put pieces of an order's component on the fabrication worklist that this week's plan does not ask for — what the supervisor will cut anyway. Only an open, not held transformer order on the Plan Tracker, a component it needs, and no more than it still owes Fabrication (what is already on the list counts); a line on this week's plan is recorded on the weekly plan instead. Adding to a line already on the list adds to what it still has open. Needs the fabrication worklist's key.",
  area: "tracker",
  risk: "high",
  tabs: ["worklist.cut"],
  schema: {
    type: "object",
    properties: { mo: MO, item: ITEM, qty: { type: "integer", minimum: 1, maximum: 100000, description: "Whole pieces to add." } },
    required: ["mo", "item", "qty"],
    additionalProperties: false,
  },
  parse: (r) => ({ mo: String(r.mo).trim().toUpperCase(), item: String(r.item).toUpperCase() as Item, qty: Number(r.qty) }),
  async describe(i, ctx) {
    if (!hasPerm(ctx.user, deptPermKey("Cut"))) return { error: "Adding work to the fabrication worklist needs its key (Fabrication) — the owner ticks it on Users & Permissions." };
    const p = await planOutside(i);
    if ("error" in p) return p;
    return {
      title: `Add ${i.qty} ${i.item} of ${i.mo} outside the weekly plan`,
      summary: `Put ${i.qty} × ${i.item} of ${i.mo} on Fabrication's work outside the weekly plan — ${p.remaining} still to cut${p.open ? `, ${p.open} already on the list` : ""}.`,
      changes: [{ label: `${i.mo} ${i.item} — outside the weekly plan`, before: p.open ? `${p.open} open on the list` : "—", after: `${p.open + i.qty} open on the list (of ${p.remaining} still to cut)` }],
      snapshot: { mo: i.mo, item: i.item, ...p },
    };
  },
  async execute(i, ctx) {
    // the rows as they stand, for the undo: quantity and the output already
    // counted against them (baseDone)
    const before = await readWorklistPush("Cut", i.mo);
    const r = await addOutsidePlanWork(formOf({ mo: i.mo, item: i.item, qty: i.qty }));
    if (!r.ok) return { ok: false, error: r.error ?? "The worklist refused it." };
    const message = `${i.qty} × ${i.item} of ${i.mo} is on Fabrication's work outside the weekly plan.`;
    // taking it back off is the Plan Tracker's push (or an admin's ✕) — the
    // undo only for someone who holds that key
    if (!hasPerm(ctx.user, PUSH_PERM)) return { ok: true, message: `${message} Taking it back off is the Plan Tracker's push, or an admin's.` };
    return { ok: true, message, undo: { tool: "restore_worklist_push", input: { mo: i.mo, dept: "Cut", rows: JSON.stringify(before) } } };
  },
};

// ------------------------------------------------- a pushed line taken off

interface RemoveInput {
  dept: Dept;
  mo: string;
  item: Item;
}

export const removeWorklistLineTool: WriteTool<RemoveInput> = {
  kind: "write",
  name: "remove_worklist_line",
  title: "Take a pushed line off a worklist",
  description:
    "An admin's ✕ on a line the Plan Tracker pushed (or Fabrication added outside the weekly plan) to a department's worklist: the push is taken off — the order, the plans and the Daily log are untouched. Only an admin. For a line of the plan itself use hide_worklist_line.",
  area: "tracker",
  risk: "destructive",
  schema: {
    type: "object",
    properties: { dept: { type: "string", enum: DEPTS, description: "The worklist: Cut (Fabrication), Welding, ShotBlast, Painting." }, mo: MO, item: ITEM },
    required: ["dept", "mo", "item"],
    additionalProperties: false,
  },
  parse: (r) => ({ dept: r.dept as Dept, mo: String(r.mo).trim().toUpperCase(), item: String(r.item).toUpperCase() as Item }),
  async describe(i, ctx) {
    if (ctx.hidden.has(TAB_OF[i.dept])) return { error: NOT_OPEN };
    if (!ctx.user.isAdmin) return { error: "Only an admin takes a pushed line off a worklist." };
    const push = await prisma.worklistPush.findUnique({ where: { dept_mo_item: { dept: i.dept, mo: i.mo, item: i.item } } });
    if (!push) return { error: `${i.item} of ${i.mo} is not pushed to the ${i.dept} worklist.` };
    const open = openOf(push, await doneOf(i.dept, i.mo, i.item));
    return {
      title: `Take ${i.mo} ${i.item} off the ${i.dept} worklist`,
      summary: `Take the pushed line ${i.mo} ${i.item} off the ${i.dept} worklist (${push.qty} pushed, ${open} still open) — the order, the plans and the Daily log stay as they are.`,
      changes: [{ label: `${i.mo} ${i.item} on ${i.dept}`, before: `${push.qty} pushed, ${open} open`, after: "taken off" }],
      snapshot: await readWorklistPush(i.dept, i.mo),
    };
  },
  async execute(i, ctx) {
    const before = await readWorklistPush(i.dept, i.mo);
    const r = await removeWorklistPush(formOf({ dept: i.dept, mo: i.mo, item: i.item }));
    if (!r.ok) return { ok: false, error: r.error ?? "The worklist refused it." };
    const message = `${i.mo} ${i.item} is off the ${i.dept} worklist.`;
    // put back exactly, quantity and the output already counted against it —
    // under the push key the restore asks for
    if (!hasPerm(ctx.user, PUSH_PERM)) return { ok: true, message };
    return { ok: true, message, undo: { tool: "restore_worklist_push", input: { mo: i.mo, dept: i.dept, rows: JSON.stringify(before) } } };
  },
};

// ------------------------------------------------- a machine stop corrected

interface StopEditInput {
  id: number;
  reason?: DowntimeCode;
  note?: string | null;
  startTime?: string;
  /** null: the stop is still open. */
  endTime?: string | null;
  endDate?: string;
  hours?: number;
}

/** A stop's timing and reason, as the Shifts tab's form holds them. */
interface StopState {
  startTime: string | null;
  endTime: string | null;
  endDate: string | null;
  isOpen: boolean;
  hours: number;
  reasonCode: string | null;
  reason: string | null;
}

/** The row as the action's concurrency check reads it — what the Shifts tab
 *  sends as `before` when a stop is edited. */
export function stopBefore(row: MachineDowntime) {
  return {
    hours: row.hours, isOpen: row.isOpen ?? false, endDate: row.endDate ? toISODate(row.endDate) : null, reasonCode: row.reasonCode, reason: row.reason,
    startTime: row.startTime ?? null, endTime: row.endTime ?? null, endsNextDay: row.endsNextDay ?? false,
  };
}

/** A closed stop's end date: the one kept, else the start day (+1 for a next-day end). */
const endDateOf = (row: MachineDowntime, dateISO: string) => (row.endDate ? toISODate(row.endDate) : addDaysISO(dateISO, row.endsNextDay ? 1 : 0));

function stateOf(row: MachineDowntime): StopState {
  const dateISO = toISODate(row.date);
  return {
    startTime: row.startTime, endTime: row.isOpen ? null : row.endTime, endDate: row.startTime && !row.isOpen && row.endTime ? endDateOf(row, dateISO) : null,
    isOpen: row.isOpen, hours: row.hours, reasonCode: row.reasonCode, reason: row.reason,
  };
}

/** The stop as it will read after the edit, and the fields the Shifts tab's
 *  form posts for it — or what the action would refuse. */
export function planStopEdit(row: MachineDowntime, i: StopEditInput, now: Date): { next: StopState; fields: Record<string, string | number> } | { error: string } {
  const dateISO = toISODate(row.date);
  const reasonCode = i.reason ?? row.reasonCode;
  if (!reasonCode || !isDowntimeCode(reasonCode)) return { error: "This stop has no reason code yet — give one of the plant's reasons." };
  const reason = i.note === undefined ? row.reason : i.note?.trim().slice(0, 200) || null;
  const timed = row.startTime !== null || i.startTime !== undefined || i.endTime !== undefined || i.endDate !== undefined;
  if (!timed) {
    // a stop from before the clock times: its hours alone
    const hours = i.hours === undefined ? row.hours : stopHours(i.hours);
    if (!Number.isFinite(hours) || hours <= 0 || hours > MAX_STOP_HOURS) return { error: `Give the hours it stood — a quarter of an hour up to ${MAX_STOP_HOURS}.` };
    return { next: { startTime: null, endTime: null, endDate: null, isOpen: false, hours, reasonCode, reason }, fields: { hours, reasonCode, reason: reason ?? "" } };
  }
  if (i.hours !== undefined) return { error: "This stop has clock times — correct its start and end, not its hours." };
  const start = i.startTime ?? row.startTime;
  if (!start) return { error: "Give the time the stop started." };
  const end = i.endTime === undefined ? (row.isOpen ? null : row.endTime) : i.endTime;
  const nowWall = factoryWallClockMs(now);
  if (!end) {
    if (i.endDate) return { error: "A stop still open has no end date — give its end time too." };
    const bounds = stopPeriodBounds({ date: dateISO, hours: 0, startTime: start, isOpen: true });
    if (!bounds || bounds.start > nowWall) return { error: "Give a start time that has already happened." };
    return {
      next: { startTime: start, endTime: null, endDate: null, isOpen: true, hours: 0, reasonCode, reason },
      fields: { startTime: start, endTime: "", endDate: "", endsNextDay: "false", isOpen: "true", reasonCode, reason: reason ?? "" },
    };
  }
  // the end date: the one given, else the row's while its end is not
  // touched, else the start day (the next day for an end before the start)
  const endDate = i.endDate ?? (i.endTime === undefined && row.endTime && !row.isOpen ? endDateOf(row, dateISO) : addDaysISO(dateISO, end < start ? 1 : 0));
  const bounds = stopPeriodBounds({ date: dateISO, hours: 0, startTime: start, endTime: end, endDate });
  if (!bounds) return { error: "The end has to come after the start." };
  if (bounds.end > nowWall) return { error: "The end has not come yet — leave the stop open (endTime null) until it is repaired." };
  const hours = (bounds.end - bounds.start) / 3600000;
  return {
    next: { startTime: start, endTime: end, endDate, isOpen: false, hours, reasonCode, reason },
    fields: { startTime: start, endTime: end, endDate, endsNextDay: String(endDate > dateISO), isOpen: "false", reasonCode, reason: reason ?? "" },
  };
}

function timeText(s: StopState, dateISO: string): string {
  if (!s.startTime) return "duration only";
  if (s.isOpen || !s.endTime) return `${s.startTime} → still open`;
  return `${s.startTime} → ${s.endTime}${s.endDate && s.endDate !== dateISO ? ` (${s.endDate})` : ""}`;
}
const durationText = (s: StopState) => (s.isOpen ? "open" : stopDurationLabel(s.hours));

function stopChanges(label: string, was: StopState, next: StopState, dateISO: string): AiChange[] {
  const rows: [string, string, string][] = [
    ["Time", timeText(was, dateISO), timeText(next, dateISO)],
    ["Duration", durationText(was), durationText(next)],
    ["Reason", downtimeLabel(was.reasonCode, was.reasonCode ? null : was.reason), downtimeLabel(next.reasonCode)],
    ["Note", cell(was.reasonCode ? was.reason : null), cell(next.reason)],
  ];
  return rows.filter(([, b, a]) => b !== a).map(([what, before, after]) => ({ label: `${label} — ${what}`, before, after }));
}

async function stopRow(id: number) {
  return prisma.machineDowntime.findUnique({ where: { id }, include: { machine: true } });
}

const stopLabel = (row: MachineDowntime & { machine: { code: string } | null }) => `${row.machine?.code ?? row.customName ?? "Unlisted equipment"} ${toISODate(row.date)}`;

function stopDenied(row: MachineDowntime & { machine: { dept: string } | null }, ctx: ToolCtx): string | null {
  const dept = row.machine?.dept ?? row.customDept ?? "";
  if (!isRosterDept(dept) || !hasPerm(ctx.user, shiftPermKey(dept))) return "Correcting this stop needs the shift-log permission of its department.";
  if (toISODate(row.date) > ctx.todayISO) return "That day has not come yet.";
  return null;
}

export const editMachineStopTool: WriteTool<StopEditInput> = {
  kind: "write",
  name: "edit_machine_stop",
  title: "Correct a machine stop",
  description:
    "Correct one recorded machine stop by its id (read the stops with query_database on MachineDowntime), as the Shifts tab's pencil does: its start and end times (endTime null keeps it open; an end time on an open stop resolves it — endDate for a repair that ended on a later day), the reason code, the note, or a stop from before the clock times its hours. Only the fields given change; the machine and the day stay. No end that has not come yet — never invent a resolution. Undo puts the stop back as it was.",
  area: "data",
  risk: "low",
  tabs: ["shifts"],
  schema: {
    type: "object",
    properties: {
      id: { type: "integer", minimum: 1, description: "The stop (MachineDowntime id)." },
      reason: { type: "string", enum: DOWNTIME_REASONS.map((r) => r.code), description: DOWNTIME_REASONS.map((r) => `${r.code} = ${r.label}`).join("; ") },
      note: { type: ["string", "null"], maxLength: 200, description: "The supervisor's own words; null clears them." },
      startTime: { type: "string", format: "time" },
      endTime: { type: ["string", "null"], format: "time", description: "null: still open." },
      endDate: { type: "string", format: "date", description: "The day the repair ended, when not the start day (or the next day for an overnight end)." },
      hours: { type: "number", minimum: 0.25, maximum: MAX_STOP_HOURS, description: "Only for a stop recorded without clock times." },
    },
    required: ["id"],
    additionalProperties: false,
  },
  parse(r) {
    const i = r as unknown as StopEditInput;
    if (["reason", "note", "startTime", "endTime", "endDate", "hours"].every((k) => (i as unknown as Record<string, unknown>)[k] === undefined)) return "Say what changes on the stop.";
    return i;
  },
  async describe(i, ctx) {
    const row = await stopRow(i.id);
    if (!row) return { error: `There is no machine stop ${i.id}.` };
    const denied = stopDenied(row, ctx);
    if (denied) return { error: denied };
    const plan = planStopEdit(row, i, ctx.now);
    if ("error" in plan) return plan;
    const dateISO = toISODate(row.date);
    const changes = stopChanges(stopLabel(row), stateOf(row), plan.next, dateISO);
    if (changes.length === 0) return { error: `${stopLabel(row)}'s stop reads so already.` };
    return {
      title: `Correct the stop of ${stopLabel(row)}`,
      summary: `Correct ${stopLabel(row)}'s stop: ${changes.map((c) => `${c.label.split(" — ")[1]} ${c.before} → ${c.after}`).join("; ")}.`,
      changes,
      snapshot: { id: row.id, ...stopBefore(row) },
    };
  },
  async execute(i, ctx) {
    const row = await stopRow(i.id);
    if (!row) return { ok: false, error: `There is no machine stop ${i.id}.` };
    const plan = planStopEdit(row, i, ctx.now);
    if ("error" in plan) return { ok: false, error: plan.error };
    const r = await updateDowntime(formOf({ id: row.id, before: JSON.stringify(stopBefore(row)), ...plan.fields }));
    if (!r.ok) return { ok: false, error: r.error ?? "The stop was not saved." };
    const was = stateOf(row);
    const message = `${stopLabel(row)}'s stop is corrected${r.isOpen ? " — still open" : ` — ${stopDurationLabel(r.hours ?? plan.next.hours)}`}.`;
    // back as it was: possible unless the row had no reason code (the form
    // asks for one) or lost its clock times' absence (the action keeps them)
    if (!was.reasonCode || !isDowntimeCode(was.reasonCode) || (!was.startTime && plan.next.startTime)) return { ok: true, message };
    const back: Record<string, unknown> = { id: row.id, reason: was.reasonCode, note: was.reason };
    if (was.startTime) Object.assign(back, { startTime: was.startTime, endTime: was.endTime, ...(was.endDate ? { endDate: was.endDate } : {}) });
    else back.hours = was.hours;
    return { ok: true, message, undo: { tool: "edit_machine_stop", input: back } };
  },
};

// ------------------------------------------------- an LV order's make-up

type KindInput = { mo: string; kind: MbKindOverride | "" };

function kindText(k: string | null, auto: ReturnType<typeof mbKindOfProduct>): string {
  if (k === "N") return "one piece";
  if (k === "D" || k === "S" || k === "U") return `${MB_KIND_LABEL[k]}, part by part`;
  return `as the product says (${auto ? `${MB_KIND_LABEL[auto]}, part by part` : "one piece"})`;
}

export const setMeterBoxKindTool: WriteTool<KindInput> = {
  kind: "write",
  name: "set_meter_box_kind",
  title: "Set how an LV order is made",
  description:
    "How an LV order is made — the Plan Tracker's (LV Panels) right-click \"Made of\": D a double meter box part by part (eight DM parts), S a single meter box part by part, U a USS panel's skid and case part by part, N one piece (recorded whole), or \"\" back to what its product says. Only a meter box (D, S) or a USS panel (U); refused when records already on its parts would stop counting — those are corrected on the Daily log first. Needs the LV status key.",
  area: "tracker",
  risk: "high",
  // the panels' Plan Tracker — a screen of its own
  tabs: [TRACKER_LV_TAB],
  schema: {
    type: "object",
    properties: {
      mo: MO,
      kind: { type: "string", enum: ["D", "S", "U", "N", ""], description: "D double meter box, S single meter box, U USS panel (skid + case), N one piece, \"\" as the product says." },
    },
    required: ["mo", "kind"],
    additionalProperties: false,
  },
  parse(r) {
    const kind = String(r.kind).trim().toUpperCase();
    if (kind !== "" && !isMbKindOverride(kind)) return "Pick D, S, U, N or \"\".";
    return { mo: String(r.mo).trim().toUpperCase(), kind: kind as MbKindOverride | "" };
  },
  async describe(i, ctx) {
    if (!hasPerm(ctx.user, linePermKey("LV", "status"))) return { error: "Choosing how an LV order is made needs the LV status key — the owner ticks it on Users & Permissions." };
    const o = await prisma.masterOrder.findUnique({ where: { mo: i.mo }, select: { line: true, family: true, product: true, mbKind: true } });
    if (!o || o.line !== "LV") return { error: `${i.mo} is not an LV order on the Plan Tracker.` };
    const next = i.kind === "" ? null : i.kind;
    if ((o.mbKind ?? null) === next) return { error: `${i.mo} is made so already.` };
    const auto = mbKindOf({ family: o.family, product: o.product });
    // offered, as on the tracker, for a meter box, a USS panel and an order already set
    if (o.family !== "MB" && mbKindOfProduct(o.product) !== "U" && !o.mbKind) return { error: `${i.mo} is a panel made whole — it has no parts to choose.` };
    if ((next === "D" || next === "S") && o.family !== "MB") return { error: `${i.mo} is a panel, not a meter box.` };
    if (next === "U" && o.family === "MB") return { error: `${i.mo} is a meter box, not a USS panel.` };
    const kind = mbKindOf({ ...o, mbKind: next });
    const keeps = kind ? partsOf(kind).map((p) => MB_PART_ITEM[p]) : [];
    const partRows = await prisma.handoverEntry.count({ where: { mo: i.mo, item: { in: LV_PART_ITEMS.filter((x) => !keeps.includes(x)) } } });
    if (partRows > 0) return { error: `${i.mo} has ${partRows} record(s) on parts it would no longer be made of — correct those on the Daily log first.` };
    return {
      title: `${i.mo}: ${kindText(next, auto)}`,
      summary: `Make ${i.mo} ${kindText(next, auto)} — its figures on the Plan Tracker and the LV worklists follow.`,
      changes: [{ label: `${i.mo} — made of`, before: kindText(o.mbKind, auto), after: kindText(next, auto) }],
      snapshot: { mo: i.mo, mbKind: o.mbKind ?? null },
    };
  },
  async execute(i) {
    const o = await prisma.masterOrder.findUnique({ where: { mo: i.mo }, select: { mbKind: true } });
    const r = await setMeterBoxKind(formOf({ mo: i.mo, kind: i.kind }));
    if (!r.ok) return { ok: false, error: r.error ?? "The order was not changed." };
    return { ok: true, message: `${i.mo} is ${i.kind === "" ? "made as its product says" : `made ${kindText(i.kind, null)}`}.`, undo: { tool: "set_meter_box_kind", input: { mo: i.mo, kind: o?.mbKind ?? "" } } };
  },
};

export const FLOOR_GAP_TOOLS = [addOutsidePlanWorkTool, removeWorklistLineTool, editMachineStopTool, setMeterBoxKindTool] as const;
