import "server-only";
import { getPaintingQueue, getShotBlastQueue, getWeldingQueue } from "@/lib/server/execution";
import { getLvWorklist } from "@/lib/server/lvWorklist";
import { getQueueNotes } from "@/lib/server/queueNotes";
import { getReturnsFor } from "@/lib/server/returns";
import { getRunOrderLines, getWorklistExtras } from "@/lib/server/worklistExtras";
import { getPlanCapacity } from "@/lib/server/planCapacity";
import { getCurrentPlanNo, getPlanNos } from "@/lib/server/data";
import { getShiftHistory } from "@/lib/server/shifts";
import { getShiftProductivity } from "@/lib/server/productivity";
import { LV_PRESS, LV_STAGES, isLvFloorStage, lvStepOf, type LvStage } from "@/lib/domain/lv";
import { getFloorList, getLvFloorList } from "@/lib/server/floorList";
import type { FloorLine } from "@/lib/domain/floorList";
import { parseRosterFilter, rosterDepts } from "@/lib/domain/roster";
import type { WeldQueueRow } from "@/lib/domain/execution";
import type { LvWorklistRow } from "@/lib/server/lvWorklist";
import { partPerBox } from "@/lib/domain/meterBox";
import { factoryToday } from "@/lib/domain/dates";
import { addDaysISO } from "@/lib/domain/dateSlicer";
import { withLine } from "@/lib/server/line";
import { getFloorToday } from "@/lib/server/floorMachines";
import { floorBottleneck, floorQueues } from "@/lib/domain/floorQueue";
import { FLOOR_REPLAY_DAYS } from "@/lib/domain/floorAsOf";
import { MACHINE_STATES, MACHINE_STATE_HINT, MACHINE_STATE_LABEL } from "@/lib/domain/floorMachines";
import { capped, lineName } from "./worklists";
import { prisma } from "@/lib/db";
import { getOpenCloseoutRows, type CloseoutOpenRow } from "@/lib/server/closeout";
import { getFloor } from "@/lib/server/floor3d";
import { FLOOR_STOP_LABEL, FLOOR_ZONES, FLOOR_ZONE_HOLDS, FLOOR_ZONE_LABEL, lotFinishWords, lotMatches, zoneSummaries, type FloorZone } from "@/lib/domain/floor3d";
import type { ReadTool } from "./types";

// The Floor's screens the assistant reads as the screens read them — the
// same loaders, so its figures are the page's: the Welding, Shot Blast and
// Painting worklists (the transformers'), the panels' stage worklists, the
// weekly plan's capacity check, the shift log's history and productivity,
// and the Close-out log's open rows. Reading alone; what each screen records has its
// own write tools.

// ----------------------------------------------- the transformers' worklists

type QueueDept = "Welding" | "ShotBlast" | "Painting";
const QUEUE_DEPTS: readonly QueueDept[] = ["Welding", "ShotBlast", "Painting"];
const TAB_OF: Record<QueueDept, string> = { Welding: "worklist.welding", ShotBlast: "worklist.shotblast", Painting: "worklist.painting" };
const QUEUE_OF: Record<QueueDept, (day: Date) => Promise<WeldQueueRow[]>> = { Welding: getWeldingQueue, ShotBlast: getShotBlastQueue, Painting: getPaintingQueue };

const queueRowOf = (r: WeldQueueRow, notes: Record<string, { status: string }[]>) => {
  const open = (notes[`${r.bom}|${r.mo}|${r.item}`] ?? []).filter((n) => n.status === "open").length;
  return {
    line: lineName(r), bom: r.bom, mo: r.mo, item: r.item, description: r.description,
    waiting: r.available, done: r.weldedToDate, doneToday: r.weldedToday, fromUpstream: r.cutToDate,
    orderQty: r.orderQty ?? null, delivery: r.deliveryISO, due: r.dueISO, dueQty: r.dueQty, dueTotal: r.dueTotal,
    waitingSince: r.waitingSinceISO, ageDays: r.ageDays,
    ...(open ? { openNotes: open } : {}),
  };
};

/** A Floor page's line as the page shows it — the longest wait first. */
const floorLineOf = (l: FloorLine) => ({
  bom: l.bom, item: l.item, name: l.itemLabel, description: l.description, mos: l.rows.map((r) => r.mo),
  fromUpstream: l.received, done: l.done, waiting: l.waiting, doneToday: l.today,
  waitingSince: l.sinceISO, waitedDays: l.ageDays,
  ...(l.urgent ? { urgent: true } : {}), ...(l.held ? { ordersOnHold: l.held } : {}), ...(l.finished ? { finished: true } : {}),
});

export const getDeptWorklistTool: ReadTool<{ dept: QueueDept }> = {
  kind: "read",
  name: "get_dept_worklist",
  title: "Reading the department's worklist",
  cacheable: true,
  description:
    "A transformer department's worklist as its screen shows it today — Welding, ShotBlast or Painting (the fabrication worklist is get_cut_worklist; the panels' stages are get_lv_worklist). These are the lines the department RECORDS on its Floor page (Floor → Welding …): what the department before handed over and it has not done yet — the Plan Tracker types the Fab column only. `lines` is that page as it reads: a BOM's component over its open orders (mos), what was handed over, done, waiting and recorded today, and how long its oldest piece still waiting has stood there (waitedDays, waitingSince — read off the dated records of the department before, so every line has it, in a weekly plan or not), the longest wait first; the page shows no due day, and its bar narrows the lines by rating, wait, urgent, on hold and recorded today, and under the bar a card per component (what waits on its lines, how many they are, the longest wait among them) is that component's filter. Answer what has been stuck longest at a department from lines. The queue: every line the department upstream has produced and this one has not consumed yet (waiting = pieces ready for it, done, done today, the next promised delivery and the day this department must finish for it, how long the oldest piece has waited), oldest due first; then the lines pushed from the tracker, the ⭐ priority lines, the approved run order, the open returns sent back to it (Welding, ShotBlast), the ⏸ held orders, the lines an admin took off, and — while tanks are tracked — the tanks waiting for repair (Welding) or ready to paint (Painting). A line's open notes are counted on it.",
  schema: { type: "object", properties: { dept: { type: "string", enum: QUEUE_DEPTS, description: "Welding, ShotBlast or Painting." } }, required: ["dept"], additionalProperties: false },
  // the three worklists are one tab each: hidden ones are refused in run
  tabs: [],
  status: (i) => `Reading the ${i.dept} worklist`,
  async run(i, ctx) {
    if (ctx.hidden.has(TAB_OF[i.dept])) return { ok: false, text: "That worklist is not opened for this person." };
    const today = factoryToday(ctx.now);
    // the transformers' queues and orders, whatever line the chat is on
    const [floor, queue, notes, extras, runOrder, returns] = await withLine("TR", () => Promise.all([
      getFloorList(i.dept, ctx.todayISO, { preview: false }),
      QUEUE_OF[i.dept](today),
      getQueueNotes(),
      getWorklistExtras(i.dept),
      getRunOrderLines(i.dept),
      i.dept === "Painting" ? [] : getReturnsFor(i.dept),
    ]));
    const sorted = [...queue].sort((a, b) => (a.dueISO ?? "9999").localeCompare(b.dueISO ?? "9999") || b.available - a.available);
    return {
      ok: true,
      text: JSON.stringify({
        dept: i.dept, today: ctx.todayISO,
        lines: capped(floor.lines, floorLineOf),
        queue: capped(sorted, (r) => queueRowOf(r, notes)),
        totals: { lines: queue.length, waiting: queue.reduce((n, r) => n + r.available, 0), overdue: queue.filter((r) => r.dueISO && r.dueISO < ctx.todayISO && r.available > 0).length },
        pushed: capped(extras.pushed, (p) => ({ line: lineName(p), bom: p.bom, mo: p.mo, item: p.item, pushed: p.qty, done: p.done, orderQty: p.orderQty })),
        priority: capped(extras.priority, (p) => ({ line: lineName(p), bom: p.bom, mo: p.mo, item: p.item, remaining: p.remaining })),
        runOrder: capped(runOrder, (r) => ({ rank: r.rank, line: lineName(r), remaining: r.remaining, ...(r.batchQty !== null ? { batch: `${r.batchNo} × ${r.batchQty}` } : {}) })),
        returns: capped(returns, (r) => ({ date: r.dateISO, from: r.fromDept, line: lineName(r), qty: r.qty, reason: r.reason })),
        held: extras.held.map((h) => ({ mo: h.mo, bom: h.bom })),
        hidden: extras.hidden.map((h) => ({ line: lineName(h), bom: h.bom, mo: h.mo, item: h.item })),
      }),
      links: [{ label: `${i.dept === "ShotBlast" ? "Shot Blast" : i.dept} worklist`, href: `/worklist/${i.dept.toLowerCase()}` }],
    };
  },
};

// ----------------------------------------------------- the panels' stages

const LV_TAB_OF: Record<LvStage, string> = { Punching: "worklist.punching", Bending: "worklist.bending", Painting: "worklist.lv-painting" };
const lvRowOf = (r: LvWorklistRow) => ({
  key: r.key, mo: r.mo, bom: r.bom, soi: r.soi, product: r.product, customer: r.customer, urgent: r.urgent,
  // a part's figures are its own pieces: a meter box takes 3 hinge covers and 2 door glass holders
  ...(r.part ? { part: r.partName ?? r.part, item: r.item, perBox: partPerBox(r.part) } : {}),
  // a pressed part's second row on Punching: its press, which takes what is punched
  ...(r.step === LV_PRESS ? { step: LV_PRESS } : {}),
  required: r.rowState.required, waiting: r.waiting, done: r.done,
  stages: { punched: lvStepOf(r.rowState, "Punching"), ...(r.rowState.punched === undefined ? {} : { pressed: r.rowState.punch }), bent: r.rowState.bend, painted: r.rowState.paint, delivered: r.rowState.delivered },
  months: r.months,
});

export const getLvWorklistTool: ReadTool<{ stage: LvStage }> = {
  kind: "read",
  name: "get_lv_worklist",
  title: "Reading the panels' worklist",
  cacheable: true,
  description:
    "An LV panels stage's worklist as its screen shows it — Punching, Bending or Painting: every open panel or meter-box part the stage before has fed and this stage has not finished (waiting = what it still owes, done at this stage, each stage's count, urgent first, then the plan's order); on Bending and Painting, `lines` is the stage's Floor page as it reads — each order or part with what was handed over, done, waiting, recorded today and how long its oldest piece has stood there (waitedDays, waitingSince), the longest wait first; the orders waiting on the stage before (upstream); the ones finished at this stage and still open; the unplanned ones; and the ⏸ held orders. A meter box made part by part lands once per part, its figures in that part's own pieces (required = the order × perBox: 3 Hinge covers and 2 Door glass holders a box, one of every other part); on Punching its Box assy and Bottom cover assy — pressed after their punch — land twice: the punch (waiting = still to punch) and the press (step Pressing, waiting = punched and not pressed yet, summed apart as totals.waitingPress; recorded with record_lv_totals stage Pressing, never on a machine card). The transformers' worklists are get_cut_worklist and get_dept_worklist.",
  schema: { type: "object", properties: { stage: { type: "string", enum: LV_STAGES } }, required: ["stage"], additionalProperties: false },
  // one tab per stage: a hidden one is refused in run
  tabs: [],
  status: (i) => `Reading the panels' ${i.stage} worklist`,
  async run(i, ctx) {
    if (ctx.hidden.has(LV_TAB_OF[i.stage])) return { ok: false, text: "That worklist is not opened for this person." };
    const [w, floor] = await withLine("LV", () => Promise.all([getLvWorklist(i.stage), isLvFloorStage(i.stage) ? getLvFloorList(i.stage, ctx.todayISO) : null]));
    return {
      ok: true,
      text: JSON.stringify({
        stage: w.stage,
        // a pressed part's press is its own figure — never added to what the stage itself still owes
        totals: { rows: w.rows.length, waiting: w.rows.reduce((n, r) => n + (r.step === LV_PRESS ? 0 : r.waiting), 0), ...(w.rows.some((r) => r.step === LV_PRESS) ? { waitingPress: w.rows.reduce((n, r) => n + (r.step === LV_PRESS ? r.waiting : 0), 0) } : {}), upstream: w.upstream.length, finished: w.finished.length, unplanned: w.unplanned.length, held: w.held.length },
        ...(floor ? { lines: capped(floor.lines, floorLineOf) } : {}),
        rows: capped(w.rows, lvRowOf),
        upstream: capped(w.upstream, lvRowOf),
        finished: capped(w.finished, (r) => ({ key: r.key, mo: r.mo, bom: r.bom, done: r.done, required: r.rowState.required })),
        unplanned: capped(w.unplanned, (r) => ({ key: r.key, mo: r.mo, bom: r.bom, product: r.product })),
        held: w.held.map((r) => ({ mo: r.mo, bom: r.bom })),
      }),
      links: [{ label: `LV ${i.stage} worklist`, href: `/worklist/${i.stage.toLowerCase()}?line=LV` }],
    };
  },
};

// ------------------------------------------------- what stands on the floor

export const getFloorPiecesTool: ReadTool<{ bay?: FloorZone; order?: string; day?: string }> = {
  kind: "read",
  name: "get_floor_pieces",
  title: "Reading what stands on the floor",
  cacheable: true,
  description:
    `The 3D Floor's figures (/floor), both lines: the finished pieces standing in each bay now — a piece stands at the last department that recorded it until the next one records it or it is delivered, so this is where an order's pieces ARE, not what a worklist still owes. Bays: ${FLOOR_ZONES.map((z) => `${z} (${FLOOR_ZONE_LABEL[z]} — ${FLOOR_ZONE_HOLDS[z].toLowerCase()})`).join("; ")}. deliveredPieces is what the open orders have already delivered, a line (the trailers at the delivery door), and deliveredToday what they delivered today (pieces and orders, a line). Each lot says how long its oldest piece has stood in its bay — waitedDays, standingSince, from the day the bay recorded it (absent where no dated record tells) — and piecesAWeekAndMore, how many of its pieces have stood a week and more (late); today is the factory's day these are reckoned on. Each lot says where its pieces go next (the bay of their next stage, or Delivery once finished — the lane a forklift runs on the 3D Floor), its finish (cut sheet, raw steel, shot blasted, painted) and the RAL paint its order's plan names. Open orders only; an order on hold keeps its pieces where they stand (onHold). waitingFor is the work waiting FOR each bay on the whole floor, whatever bay or order was asked for: the pieces finished before it and bound for it, the standard hours they are worth at it, and days — those hours against the bay's man-hours a day (a panel is counted, not priced); bottleneck names the bay with the most days waiting. Give bay for one bay's lots, order (letters of an MO, a BOM or an SOI) for where that order's pieces stand; with neither, every bay's totals and the lots. Give day (YYYY-MM-DD, an earlier day up to ${FLOOR_REPLAY_DAYS} days back) for the floor as the open orders' records had it at the END of that day — asOf then names it, today is that day, and deliveredToday that day's; an order closed since is not in it, and a record carries its day, not its hour. Read it for "where is MO … now?", "what is waiting after welding?", "what is painted and not delivered?", "what stood at welding on Tuesday?".`,
  schema: {
    type: "object",
    properties: {
      bay: { type: "string", enum: FLOOR_ZONES, description: "One bay's lots only." },
      order: { type: "string", description: "Letters of an MO, a BOM or an SOI: only the lots of the orders that hold them." },
      day: { type: "string", pattern: "^\\d{4}-\\d{2}-\\d{2}$", description: "An earlier day (YYYY-MM-DD): the floor as it stood at the end of it. Leave out for the floor now." },
    },
    additionalProperties: false,
  },
  tabs: ["floor3d"],
  status: (i) => (i.order ? `Finding where ${i.order} stands on the floor` : "Reading what stands on the floor"),
  async run(i) {
    const floor = await getFloor({ day: i.day });
    // a day the floor cannot show (today, a later one, one too far back) is not answered with today's floor as if it were that day's
    if (i.day && !floor.asOfISO) return { ok: false, text: `The floor can be shown as it stood on an earlier day, up to ${FLOOR_REPLAY_DAYS} days back — ${i.day} is not one. Leave day out for the floor now.` };
    const lots = floor.lots.filter((l) => (!i.bay || l.zone === i.bay) && lotMatches(l, i.order ?? ""));
    const queues = floorQueues(floor.lots, floor.capacity);
    const bottleneck = floorBottleneck(queues);
    return {
      ok: true,
      text: JSON.stringify({
        // of every open order, whatever the bay or order asked for
        deliveredPieces: { transformers: floor.delivered.TR, lvPanels: floor.delivered.LV },
        today: floor.todayISO,
        ...(floor.asOfISO ? { asOf: `the end of ${floor.asOfISO}` } : {}),
        deliveredToday: { transformers: floor.deliveredToday.TR, lvPanels: floor.deliveredToday.LV },
        // of the whole floor, whatever the bay or order asked for: the work waiting for each bay, and the bay held up the most
        ...(bottleneck ? { bottleneck } : {}),
        waitingFor: Object.fromEntries(FLOOR_ZONES.flatMap((z) => {
          const q = queues[z];
          return q.pieces > 0 ? [[z, { pieces: q.pieces, ...(q.hours > 0 ? { standardHours: Math.round(q.hours * 10) / 10 } : {}), ...(q.days !== null ? { days: Math.round(q.days * 10) / 10 } : {}) }]] : [];
        })),
        bays: zoneSummaries(lots).filter((z) => !i.bay || z.zone === i.bay).map((z) => ({ bay: z.zone, name: FLOOR_ZONE_LABEL[z.zone], pieces: z.pieces, orders: z.orders, parts: z.parts })),
        lots: capped(lots, (l) => {
          const { finish, paint } = lotFinishWords(l);
          return { bay: l.zone, line: l.line, mo: l.mo, bom: l.bom, soi: l.soi, spec: l.spec, part: l.part, pieces: l.qty, finish, ...(paint ? { paint } : {}), next: FLOOR_STOP_LABEL[l.next], ...(l.ageDays !== null ? { waitedDays: l.ageDays, standingSince: l.sinceISO, ...(l.late > 0 ? { piecesAWeekAndMore: l.late } : {}) } : {}), ...(l.urgent ? { urgent: true } : {}), ...(l.onHold ? { onHold: true } : {}) };
        }),
      }),
      // an earlier day's answer opens that day's floor
      links: [{ label: "3D Floor", href: floor.asOfISO ? `/floor?day=${floor.asOfISO}` : "/floor" }],
    };
  },
};

/** The 3D Floor's machines and people: what each machine is doing now, and who is in. */
export const getFloorMachinesTool: ReadTool<{ bay?: FloorZone }> = {
  kind: "read",
  name: "get_floor_machines",
  title: "Reading what the machines are doing",
  cacheable: true,
  description:
    `The 3D Floor's machines (/floor), as the plant's records have them NOW — no sensor: a machine is ${MACHINE_STATES.map((s) => `${s} (${MACHINE_STATE_LABEL[s]} — ${MACHINE_STATE_HINT[s].toLowerCase()})`).join("; ")}. planned says whether machine planning is on: with it off only the stops are known and a state is absent. Each machine gives its bay, the jobs marked running on it that are still open (an order's MO, or a sheet job's name), the pieces recorded done on it today, a paint line's RAL paint now, and — for a person who sees Shifts — the stop open on it (hours so far, why) and the people the shift log put on it today; peopleInToday is then each bay's people present today (absent for a bay whose roster is not saved yet). Give bay for one bay's machines. Read it for "which machines are stopped now?", "what is laser B4-09 on?", "who has no job?", "how many people are in welding today?". For a machine's whole queue and load use the machine board's tools instead.`,
  schema: {
    type: "object",
    properties: { bay: { type: "string", enum: FLOOR_ZONES, description: "One bay's machines only." } },
    additionalProperties: false,
  },
  tabs: ["floor3d", "worklist.machines"],
  status: () => "Reading what the machines are doing",
  async run(i, ctx) {
    // the stops, the crews and the people are the shift log's: for a person who sees Shifts (getFloorToday)
    const { machines: all, planned, crew } = await getFloorToday(ctx.hidden);
    const machines = (all ?? []).filter((m) => !i.bay || m.zone === i.bay);
    const people = crew ? Object.fromEntries(FLOOR_ZONES.flatMap((z) => (crew[z] !== null && (!i.bay || z === i.bay) ? [[z, crew[z]]] : []))) : null;
    return {
      ok: true,
      text: JSON.stringify({
        planned,
        ...(people ? { peopleInToday: people } : {}),
        machines: capped(machines, (m) => ({
          code: m.code, name: m.name, ...(m.zone ? { bay: m.zone } : {}), ...(m.state ? { state: m.state } : {}),
          ...(m.stop ? { stoppedHours: Math.round(m.stop.hours * 100) / 100, ...(m.stop.reason ? { why: m.stop.reason } : {}) } : {}),
          ...(m.running.length ? { running: m.running.map((r) => r.label) } : {}),
          ...(m.ral ? { paint: `RAL ${m.ral}` } : {}), ...(m.doneToday > 0 ? { doneToday: m.doneToday } : {}), ...(m.crew ? { crew: m.crew } : {}),
        })),
      }),
      links: [{ label: "3D Floor", href: "/floor" }],
    };
  },
};

// ------------------------------------------------------ the capacity check

export const getPlanCapacityTool: ReadTool<{ plan?: number }> = {
  kind: "read",
  name: "get_plan_capacity",
  title: "Reading the weekly plan's capacity check",
  cacheable: true,
  tabs: ["tracker"],
  description:
    "The weekly plan's capacity check, as the card on the weekly Plan Tracker shows it (this week's plan by default — the plan of the week today falls in): the standard hours the plan's promises need per stage (Cut, Welding, ShotBlast, Painting) against the stage's available man-hours over the plan's own working days (Admin → Standard times sets both), the load of each (required ÷ available; over 1 = more than the stage can do), the pieces no standard time covers, and — mid-plan — where the week closes if the run-rate so far holds (projected coverage, the worst stage). Read it for \"can we make this week's plan?\" and before promising overtime; get_load_profile reads the weeks ahead the same way.",
  schema: { type: "object", properties: { plan: { type: "integer", minimum: 1, description: "A weekly plan's number; this week's when left out." } }, additionalProperties: false },
  status: (i) => `Reading the capacity check of ${i.plan ? `plan ${i.plan}` : "this week's plan"}`,
  async run(i) {
    const [planNos, current] = await Promise.all([getPlanNos(), getCurrentPlanNo()]);
    if (planNos.length === 0) return { ok: false, text: "There is no weekly plan yet." };
    if (i.plan && !planNos.includes(i.plan)) return { ok: false, text: `There is no weekly plan ${i.plan}. The plans: ${planNos.join(", ")}.` };
    // the transformers' plan and orders, whatever line the chat is on
    const check = await withLine("TR", () => getPlanCapacity(i.plan ?? current));
    if (!check) return { ok: false, text: "That plan has no scheduled lines, so there is nothing to check." };
    // the card's own verdicts (components/PlanCapacityCard.tsx): no figure; 0 h with hours owed; over 100 %; over 90 % tight
    const verdict = (load: number | null) => (load === null ? "no capacity figure set" : !Number.isFinite(load) ? "no hours — over capacity" : load > 1 ? "over capacity" : load > 0.9 ? "tight" : "within capacity");
    return {
      ok: true,
      text: JSON.stringify({
        plan: check.planNo, workingDays: check.workingDays, totalPcs: check.totalPcs, uncoveredPcs: check.uncoveredPcs,
        stages: check.stages.map((s) => ({ dept: s.dept, requiredH: Math.round(s.required * 10) / 10, availableH: s.available === null ? null : Math.round(s.available * 10) / 10, load: s.load === null || !Number.isFinite(s.load) ? null : Math.round(s.load * 100) / 100, verdict: verdict(s.load) })),
        pace: check.pace ? { elapsedWorkingDays: check.pace.elapsedWd, projectedCoverage: Math.round(check.pace.projectedCoverage * 100) / 100, worstStage: check.pace.worstStage } : null,
        formulas: { load: "required std-hours ÷ available man-hours over the plan's working days", projectedCoverage: "earned so far ÷ required, carried to the plan's end at the same rate" },
      }),
    };
  },
};

// ------------------------------------------------- the shift log's history

const SECTION = { type: "string", maxLength: 40, description: "line:TR, line:LV or a roster section, as the Shifts screen's filter; everyone when left out." } as const;

export const getShiftHistoryTool: ReadTool<{ section?: string; days?: number }> = {
  kind: "read",
  name: "get_shift_history",
  title: "Reading the shift log's history",
  cacheable: true,
  tabs: ["shifts"],
  description:
    "The shift log's recorded days, as the History strip of the Shifts screen lists them — per day: man-hours, people present (day and night shift), attendance rows and machine stops — newest first, over the last so many days; and the Productivity table for the day: per department, the day on screen (man-hours, people, pieces, man-hours a piece, earned standard hours, efficiency) and the last recorded days' window. Read it to see which days were not recorded, how attendance moved, or which department's man-hours a piece are drifting; the day's own roster is get_shift_day, the stops machine_stops / get_delay_pareto.",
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
    if (i.section && !filter) return { ok: false, text: `${i.section} is not a section of the Shifts screen.` };
    const depts = rosterDepts(filter);
    const [history, productivity] = await Promise.all([getShiftHistory(depts), getShiftProductivity(ctx.todayISO, depts)]);
    const since = addDaysISO(ctx.todayISO, -(i.days ?? 30));
    const recent = history.filter((h) => h.dateISO >= since).sort((a, b) => b.dateISO.localeCompare(a.dateISO));
    const stat = (s: { days: number; manHours: number; people: number; pieces: number; mhPerPiece: number | null; earned: number | null; efficiency: number | null } | null) =>
      s && { days: s.days, manHours: Math.round(s.manHours * 10) / 10, people: Math.round(s.people * 10) / 10, pieces: s.pieces, mhPerPiece: s.mhPerPiece === null ? null : Math.round(s.mhPerPiece * 100) / 100, earnedH: s.earned === null ? null : Math.round(s.earned * 10) / 10, efficiencyPct: s.efficiency === null ? null : Math.round(s.efficiency * 100) };
    return {
      ok: true,
      text: JSON.stringify({
        departments: depts, since, today: ctx.todayISO,
        recordedDays: recent.length,
        history: recent.map((h) => ({ date: h.dateISO, manHours: Math.round(h.hours * 10) / 10, people: h.people, dayShift: h.day, nightShift: h.night, rows: h.entries ?? 0, stops: h.stops ?? 0, ...(h.legacyHours ? { totalsOnly: h.legacyHours } : {}) })),
        productivity: { window: productivity.windowDates, rows: productivity.rows.map((r) => ({ dept: r.dept, today: stat(r.day), window: stat(r.window) })) },
      }),
    };
  },
};

// ---------------------------------------------------- the Close-out log's open rows

const OPEN_KINDS = ["toClose", "needsMo", "both"] as const;

export const getCloseoutOpenRowsTool: ReadTool<{ kind?: (typeof OPEN_KINDS)[number] }> = {
  kind: "read",
  name: "get_closeout_open_rows",
  title: "Reading the Close-out log's open rows",
  cacheable: true,
  tabs: ["closeout"],
  description:
    "The Close-out log's rows still open, both lines, oldest first — the log is kept by hand and the app does not read the ERP: the rows that NEED AN MO (born from a painting or core shot-blast closing with no ERP MO typed yet — set_closeout_mo types the one the person gives) and the rows TO CLOSE (they have their MO and are not Done, Blocked or Cancelled yet — the office closes the MO on the ERP, then set_closeout_status Done ticks the row). Each row: its id, line, day, SOI, BOM, product, ERP MO, qty, status, where it came from (painting / shotblast; manual or import on old rows) and its notes' count with the latest note. Asked what waits on the log, read this; never say an MO is closed on the ERP — only the person knows.",
  schema: { type: "object", properties: { kind: { type: "string", enum: OPEN_KINDS, description: "Which list — both by default." } }, additionalProperties: false },
  status: () => "Reading the Close-out log's open rows",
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
      links: [{ label: "Close-out log", href: "/closeout?day=all" }],
    };
  },
};

export const FLOOR_READ_TOOLS = [getDeptWorklistTool, getLvWorklistTool, getFloorPiecesTool, getFloorMachinesTool, getPlanCapacityTool, getShiftHistoryTool, getCloseoutOpenRowsTool] as const;
