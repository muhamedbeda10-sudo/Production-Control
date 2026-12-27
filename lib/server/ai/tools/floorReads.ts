import "server-only";
import { getShiftHistory } from "@/lib/server/shifts";
import { parseRosterFilter, rosterDepts } from "@/lib/domain/roster";
import { addDaysISO } from "@/lib/domain/dateSlicer";
import { prisma } from "@/lib/db";
import { getOpenCloseoutRows, type CloseoutOpenRow } from "@/lib/server/closeout";
import { getDowntimeDay } from "@/lib/server/downtime";
import { downtimeLabel } from "@/lib/domain/downtime";
import { capped } from "./result";
import type { ReadTool } from "./types";

// Two of the screens the assistant reads as the screens read them — the same
// loaders, so its figures are the page's: the shift log's history (Records) and the
// closing log's open rows. Reading alone. (The Floor's worklists and the 3D Floor
// left the app with their screens, D210 / D213: production is the engine's,
// get_production_report.)

// ------------------------------------------------- the shift log's history

const SECTION = { type: "string", maxLength: 40, description: "line:TR, line:LV or a roster section, as the Records page's filter; everyone when left out." } as const;

export const getShiftHistoryTool: ReadTool<{ section?: string; days?: number }> = {
  kind: "read",
  name: "get_shift_history",
  title: "Reading the shift log's history",
  cacheable: true,
  access: "shifts.read",
  description:
    "The shift log's recorded days, as the History strip of the Records page lists them — per day: man-hours, people present (day and night shift), attendance rows and machine stops — newest first, over the last so many days. A day whose departments were not recorded worker by worker but uploaded with the daily report (the Orders page's Daily sheet) carries fromDailyReport (its man-hours: present × the day shift + overtime) and absentOnDailyReport. Read it to see which days were not recorded or how attendance moved; the day's own roster is get_shift_day, the stops machine_stops / get_delay_pareto.",
  schema: {
    type: "object",
    properties: {
      section: SECTION,
      days: { type: "integer", minimum: 1, maximum: 180, description: "How many days back the history lists (default 30)." },
    },
    additionalProperties: false,
  },
  status: () => "Reading the shift log's history",
  async run(i, ctx) {
    const filter = parseRosterFilter(i.section);
    if (i.section && !filter) return { ok: false, text: `${i.section} is not a section of the Records page.` };
    const depts = rosterDepts(filter);
    const history = await getShiftHistory(depts);
    const since = addDaysISO(ctx.todayISO, -(i.days ?? 30));
    const recent = history.filter((h) => h.dateISO >= since).sort((a, b) => b.dateISO.localeCompare(a.dateISO));
    return {
      ok: true,
      text: JSON.stringify({
        departments: depts, since, today: ctx.todayISO,
        recordedDays: recent.length,
        history: recent.map((h) => ({ date: h.dateISO, manHours: Math.round(h.hours * 10) / 10, people: h.people, dayShift: h.day, nightShift: h.night, rows: h.entries ?? 0, stops: h.stops ?? 0, ...(h.legacyHours ? { totalsOnly: h.legacyHours } : {}), ...(h.sheetHours ? { fromDailyReport: h.sheetHours, absentOnDailyReport: h.sheetAbsent ?? 0 } : {}) })),
      }),
    };
  },
};

// ---------------------------------------------------- the Close-out log's open rows

const OPEN_KINDS = ["toClose", "needsMo", "both"] as const;

export const getCloseoutOpenRowsTool: ReadTool<{ kind?: (typeof OPEN_KINDS)[number] }> = {
  kind: "read",
  name: "get_closeout_open_rows",
  title: "Reading the closing log's open rows",
  cacheable: true,
  access: "closeout.read",
  description:
    "The closing log's rows still open, both lines, oldest first — the log is kept by hand and the app does not read the ERP: the rows that NEED AN MO (born from a painting or core shot-blast closing with no ERP MO typed yet — the person types it on the log) and the rows TO CLOSE (they have their MO and are not Done, Blocked or Cancelled yet — the office closes the MO on the ERP, then the person marks the row Done on the page, and it moves to the Daily log under Closed (Odoo)). Each row: its id, line, day, SOI, BOM, product, ERP MO, qty, status, where it came from (painting / shotblast; manual or import on old rows) and its notes' count with the latest note. Asked what waits on the log, read this; never say an MO is closed on the ERP — only the person knows.",
  schema: { type: "object", properties: { kind: { type: "string", enum: OPEN_KINDS, description: "Which list — both by default." } }, additionalProperties: false },
  status: () => "Reading the closing log's open rows",
  async run(i) {
    const kind = i.kind ?? "both";
    const [toClose, needsMo] = await Promise.all([kind === "needsMo" ? [] : getOpenCloseoutRows("toClose"), kind === "toClose" ? [] : getOpenCloseoutRows("needsMo")]);
    const all = [...toClose, ...needsMo];
    const notes = all.length ? await prisma.closeoutNote.findMany({ where: { entryId: { in: all.map((r) => r.id) } }, orderBy: [{ at: "desc" }, { id: "desc" }], select: { entryId: true, text: true } }) : [];
    const row = (r: CloseoutOpenRow) => {
      const mine = notes.filter((x) => x.entryId === r.id);
      return {
        id: r.id, line: r.line, date: r.dateISO, soi: r.soi, bom: r.bom || null, product: r.product, closeoutMo: r.closeoutMo || null, qty: r.qty, status: r.status, source: r.source,
        ...(mine.length ? { notes: mine.length, lastNote: mine[0].text.slice(0, 300) } : {}),
      };
    };
    return {
      ok: true,
      text: JSON.stringify({
        ...(kind !== "needsMo" ? { toClose: { count: toClose.length, ...capped(toClose, row) } } : {}),
        ...(kind !== "toClose" ? { needsMo: { count: needsMo.length, ...capped(needsMo, row) } } : {}),
      }),
      links: [{ label: "Handover", href: "/orders?view=handover&step=logged" }],
    };
  },
};

// ---------------------------------------------------- a day's machine stops (#633)

export const getMachineStopsTool: ReadTool<{ day: string }> = {
  kind: "read",
  name: "get_machine_stops",
  title: "Reading the day's machine stops",
  access: "shifts.read",
  description: "A day's machine stops as Records lists them (every stop that touches the day, the open ones first): id, machine, department, start / end (none: a stop the paper gave no clock time, with its shift), still open, hours that day, reason; and the active machines a stop can be recorded on (name as papers write it, department). Read it before propose_machine_stop (the machine's name) or propose_stop_end (the open stop's id).",
  schema: { type: "object", additionalProperties: false, required: ["day"], properties: { day: { type: "string", format: "date", description: "The day, YYYY-MM-DD." } } },
  status: () => "Reading the day's machine stops",
  async run({ day }) {
    const d = await getDowntimeDay(day);
    return {
      ok: true,
      text: JSON.stringify({
        day,
        stops: d.rows.map((r) => ({ id: r.id, machine: r.machineName, dept: r.dept, from: `${r.dateISO} ${r.startTime ?? ""}`.trim(), to: r.isOpen ? null : r.endTime ? `${r.endDateISO ?? r.dateISO} ${r.endTime}` : null, open: !!r.isOpen, hoursThatDay: r.dayHours, ...(r.startTime ? {} : { shift: r.shift ?? null }), reason: downtimeLabel(r.reasonCode, r.reason) })),
        machines: d.machines.map((m) => `${m.name} (${m.dept})`),
      }),
      links: [{ label: "Records", href: `/records?view=attendance&day=${day}` }],
    };
  },
};

export const FLOOR_READ_TOOLS = [getShiftHistoryTool, getCloseoutOpenRowsTool, getMachineStopsTool] as const;
