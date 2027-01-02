// What the assistant may ask, and what of it may leave the app (ADR 0142): report sources (lib/domain/reports/sources.ts),
// each with the columns it is shown and those of them that may be added up. A column that is not listed here never goes
// out: not the notes and names typed on the floor, not a new column until somebody puts it in. An order's number, a
// project, a BoM, a customer and a person go out as symbols (HIDDEN).

import { sourceOf, type SourceColumn, type SourceId } from "@/lib/domain/reports/sources";
import type { NameLetter } from "./ledger";

export interface AskSet {
  id: SourceId;
  /** Its columns, in the order they are read. */
  show: readonly string[];
  /** Those that a question may add up or average: figures that belong to their row alone. */
  adds: readonly string[];
  /** One unit has a row for each of these: a sum takes one value of each, or stands apart by them. */
  needs: readonly string[];
  /** What the model has to know to count it right. */
  say?: string;
  /** What an empty cell of a column says where it is not "not known": no, or nothing to say. */
  none?: Readonly<Record<string, string>>;
}

/** The columns that hold a name, wherever they stand. */
export const HIDDEN: Readonly<Record<string, NameLetter>> = {
  mo: "O", blockerMo: "O", so: "S", soi: "S", bom: "B", fg: "B", fgBom: "B", design: "B", msn: "B", model: "B", goesTo: "B", customer: "C",
};

/** An order's model, in every set that has an order: put on its rows by lib/server/assistant/models.ts, also where the source has none. */
const MODEL: SourceColumn = { id: "bom", label: "BoM", format: "text" };
/** A column of a set, as its source describes it. */
export const columnOfSet = (set: AskSet, id: string): SourceColumn | undefined => (!set.show.includes(id) ? undefined : id === MODEL.id ? MODEL : sourceOf(set.id)!.columns.find((c) => c.id === id));

const s = (id: SourceId, show: string, adds: string, say?: string, needs = "", none?: AskSet["none"]): AskSet => ({ id, show: show.split(" "), adds: adds ? adds.split(" ") : [], needs: needs ? needs.split(" ") : [], ...(say ? { say } : {}), ...(none ? { none } : {}) });

export const ASK_SETS: readonly AskSet[] = [
  s("lines", "line mos open planned done remaining complete achievement delayed inProgress finished madeOnDay madeDay madeNight suppliedOnDay target outputVsTarget diff waitingStage waitingMos missingMos", "mos open planned done remaining delayed inProgress finished", "finished = the orders closed whole, a transformer only once it is handed over. For the orders with every unit made ask finishedOrders."),
  s("unitsByDay", "day line state made target diff", "made target diff", "Whole units finished on a day. For the output of a period, of a line, and against its target."),
  s("orders", "line sub bom mo soi product status planned dayShift nightShift madeOnDay done suppliedOnDay suppliedToDate remaining achievement shortage due daysLate expected expectedHow waitingOn reason", "planned dayShift nightShift madeOnDay done suppliedOnDay suppliedToDate remaining", "A row an order. status Delayed = the late ones; Completed and Cancelled are closed. waitingOn = the station it waits at. For the most late one sort by daysLate here, over every order. For how many are late, count its rows."),
  s("workedOrders", "line mo type pieces made left daysLate next holds planned due urgent soi bom", "pieces made planned left", "For what is being worked on: a row for each order that a paper of the last recorded day was placed on. pieces are of parts and made is whole units, never added together. For the machines of each ask orderWork.", "", { urgent: "no", daysLate: "not late", holds: "nothing" }),
  s("orderWork", "line bom mo stage machine pieces noOrder", "pieces", "Which machine or station worked on which order on the day: a row for each machine of an order, so count orders with different mo. A row with no order is work on no one order, and noOrder says why. The pieces of all its rows together are the pieces of the order that day, as workedOrders gives them.", "", { mo: "no order", stage: "not one stage", machine: "none written", noOrder: "it is on an order" }),
  s("finishedOrders", "line mo units kind here madeOn madeOrBefore handedOn handedOrBefore closing type months due soi bom", "units here", "For what finished and when: a row for each order with all its units made, the newest first. kind says which finished it is, so say it: made, or handed over. For a period filter madeOn, or handedOn for what was handed over; where madeOrBefore or handedOrBefore is yes the true day is that one or before it, so say so and never count it as made or handed over on that day. here = units still to hand over: for what is finished and not handed over sum it or count its rows, and never work it out from suppliedToDate of orders. closing is the ERP's own closing, another thing.", "", { handedOn: "no day: not handed over yet, or a panel or a box, that have no MTR", madeOrBefore: "no", handedOrBefore: "no" }),
  s("orderFollow", "line mo worked pieces stages finished stopped lastPaper left due daysLate willBeLate lateOn next holds soi bom", "pieces left", "For following the orders: what moved or is new since a day, what stands still, what will be late, without an order's name. A row for each order still open at the end of the period finished or worked on in it: from = the day to follow from and to = the last recorded day, both always given; with no day said, the two days that stand with the question. Count worked = yes, finished = yes, stopped = yes (started, and no paper on it on its line's last recorded days), willBeLate = yes; name the late and the stopped ones first. An order all made and still late waits to be handed over. pieces are of parts, no units: the whole units of a day are in workedOrders, and what each stage made in the period in factStages with the same days.", "", { worked: "no", finished: "no", stopped: "no", willBeLate: "no", lateOn: "it is late already, or is not expected to be", daysLate: "not late", stages: "none in the period", lastPaper: "no paper yet", next: "finished", holds: "nothing" }),
  s("bomTree", "line bom ordered component holds unitsLeft partsNo part perUnit needed made stage short check", "", "For what a BoM is made of, how many of each part, how far each part is, and whether its parts map is right: a row a part. Always name the bom. check filled = the map may be wrong there: say what it says; it is mended on the tree, by a person.", "", { check: "no", short: "no" }),
  s("dayTree", "line bom component stage pieces units noOrder waitsFor", "pieces units", "For what the day's papers came to by BoM, and what is still missing for the next whole unit. units empty = a step inside another stage, or its units stand under another stage or order. Pieces of two stages are the same pieces again: never add them.", "component stage"),
  s("looseParts", "day shift line bom component stage pieces whole goesTo goesNeed why", "pieces", "For the pieces made that no order takes, and where they could go. goesTo is a suggestion by the parts map and the code, never certain: tell the person to check the size.", "component stage", { whole: "no", goesTo: "no open order takes it" }),
  s("monthPlans", "line month planned made left state pace needs end ends workDays inWork late orders added changed cancelled came later", "orders planned made left late added changed cancelled", "For how a plan stands and whether it finishes: filter inWork = yes for the month in work; a line with no row for it has no plan. pace, needs, end and state are of that month alone. added counts the orders that came through the app, the first file's own too; changed counts each corrected, moved or cancelled order once; cancelled the orders at quantity 0. later = orders that came after the last recorded day.", "", { inWork: "no", state: "said of the month in work alone", pace: "said of the month in work alone, after enough recorded days", end: "said of the month in work alone, after enough recorded days", needs: "said of the month in work alone, while a working day is left", workDays: "said of the month in work alone", came: "the day was not kept" }),
  s("planGrid", "line month bom mo type component stage needed done left required made state daysLate waits notCut due", "", "For how far a month plan, a BoM or an order has got at each stage of each component: a row for each stage an order needs, in whole units; filter line and month, and bom or mo when one is named. required, made and state are the whole order's, the same on each of its rows: never add them, and count orders with different mo. waits = yes is the one stage the order waits at: filter it for where each order stands. An order not cut at all has notCut = yes, late ones too, and no stage it waits at.", "component stage", { waits: "no", notCut: "no", daysLate: "not late" }),
  s("machinePlan", "machine centre turn day state line bom mo component stage parts planned unit left daysLate due crewDay crewNight stopped", "planned", "For what a machine is to work on in the next working days, and in which turn: a row for each job on each day; filter machine, or day. Say whether the day is approved or only proposed. Add planned only within one unit: pieces and units are never added. left is the whole job's, never added. What a machine DID is in machineLog.", "component stage", { day: "after the days of the plan, or its speed is not known" }),
  s("planStations", "line month station units bom mo type", "units", "For where a plan stands now, by station, or which orders of it wait at a station: units not made yet, a row for each order at a station; filter month. Together with made of monthPlans they are the plan. Still to cut = not cut yet."),
  s("cutPrograms", "line fg since units said no program runs needed lacking machine sheet minutes", "", "For a panel project that is cut by programs: whole units cut, which programs the next unit waits for, and on which machine. A row a program; units is the project's, the same on each of its rows, never added. A unit is every program run once. A project with no row has no list of programs: its units are in moStages.", "", { lacking: "no", said: "no message wrote whole units" }),
  s("planChanges", "day line month change bom mo units was fields from", "", "For which orders were added, corrected or cancelled, and when, up to the last recorded day: say that a later change is not here (monthPlans later has how many came after it). An order corrected twice has two rows: how many orders is in monthPlans.", "", { was: "the quantity did not change", fields: "none" }),
  s("weekPlan", "day carried passed mo component asked finished left likely fits why week soi bom", "asked finished left fits", "The transformers' plan of the week in work, a row for each delivery day, order and component, in pieces of components: count orders with different mo. finished = made, not sent out. Late in the week, with left over 0: carried = yes is left from earlier weeks, passed = yes is of a day of this week that is over; say the two apart. For what will not make it by the end of the week: likely = the day the component is expected finished, the same calculation as every page, not the day it is sent out and not a promise; fits = how many of left its stations reach by the end of the week, so fits under left is what will not make it. The panels and meter boxes have no plan of the week.", "", { day: "from earlier weeks", carried: "no", passed: "no", likely: "finished, or no day to say: why gives the reason", fits: "finished, or not known: why gives the reason", why: "nothing to explain" }),
  s("delivery", "line onTime onTimeQty qtyDue overdueQty overdueMos oldestDue atRiskQty atRiskMos kits kitsReady kitsNeed blocker blockerMo asOf riskTo", "onTimeQty qtyDue overdueQty overdueMos atRiskQty atRiskMos"),
  s("atRisk", "line bom mo product planned done remaining due projected daysAfterDue", "planned done remaining"),
  s("componentFinish", "line bom mo component planned left holdStage queue pace workdays finish due lateBy late basis", "left", "When each component of an open order will be finished at the pace of the floor.", "component", { late: "no" }),
  s("missingParts", "line bom mo soi status due component waitsAt stage kind unitsPlan unitsDone unitsLeft partsShort partsNo part perUnit needed piecesDone piecesLeft next holds", "unitsLeft piecesLeft next", "Always filter kind: stage = what each stage still owes, part = the parts still to make.", "kind component stage", { holds: "no" }),
  s("moStages", "line month mo soi bom status component stage plan done left progress missing madeDay madeNight today", "madeDay madeNight today left", "The units of an order that are left are in orders, not here.", "component stage"),
  s("factStages", "day line month mo bom status component stage plan done left progress madeDay madeNight made", "made madeDay madeNight", "One row for each day: for what a stage made in a period add made. done and left are as of their day.", "component stage"),
  s("dayThings", "rank kind line to bom mo figure unit title says", "", "For what to look at first, what matters today, or how the day starts: at most three rows, tell them in the order of rank. A row with no rank could not be read: say so, never that all is well."),
  s("monthCompare", "kind line name unit before now change percent compared days daysBefore daysNow nowFrom nowTo beforeFrom beforeTo", "before now change", "For better or worse than before, this month beside the last, or how a department does: both sides have the same number of working days (days); name the days compared. compared = no has too few days with papers (daysBefore, daysNow): say so and give no rise or fall. For kind = handed over, less may only mean that fewer were ordered.", "name", { compared: "yes" }),
  s("bottlenecks", "line component from stage waiting mos pace daysToClear queue paperDays lastMoved stalledSince worst", "waiting", "Where work waits between two departments. worst = yes is the slowest step of a component. daysToClear is empty where paperDays (of the last 10 recorded days) is under 4: say that its papers are too few.", "component stage", { worst: "no" }),
  s("mtrWeek", "week mo soi bom due supplied gap status dueIn", "due supplied gap", "The transformers' plan of the week against what was SENT OUT, order by order. For what was made of it ask weekPlan. The panels and meter boxes have no plan of the week."),
  s("stuckWork", "line mo bom required complete remaining lastPaper waitsAt onHold", "remaining", undefined, "", { onHold: "no" }),
  s("wipAging", "line mo bom required complete remaining firstPaper ageDays", "remaining"),
  s("assembly", "line mo bom planned kits transferred free due blockComponent blockStage releases", "kits transferred free releases"),
  s("kitComponents", "line mo bom planned kits due component ready missing holds waitsAt", "", undefined, "", { holds: "no" }),
  s("departments", "line dept stage component label units pieces target counted achieved", "units pieces", "What each department made on the day, as the Daily Report has it.", "dept stage component"),
  s("fastAction", "row section centre centreName work target actual asked made share kva note production action material maintenance quality typed", "", "The daily Fast Action Meeting sheet as it goes out: the rows in its order, each figure of its own station, so never add them. Its targets are the sheet's own.", "", { typed: "nothing" }),
  s("deptAttendance", "area dept total present absent vacation rental overtime leadman", "total present absent vacation rental overtime leadman", "Heads on the day. area LV holds the panels and the meter boxes together."),
  s("machineLog", "stage machine line bom mo component item day night total", "day night total", "Pieces of each machine on the day. A row with no machine is work whose paper names none: it is no machine, so never count it as one or give it a target. Leave it out of a list of machines (machine not_empty) and say how many pieces that is.", "", { machine: "none written" }),
  s("machineOutput", "shop machine stage part extra pieces rows days perDay target vsTarget", "pieces rows", "Which parts each machine made over a period, work on no plan too: filter extra = no for the production of the plan, as machineLog has it, and say it when both are in.", "", { extra: "no" }),
  s("papers", "day shift line stage machine bom mo part qty", "qty", "The rows as recorded, in pieces of a part and never in units."),
  s("factPapers", "day shift line stage machine bom mo part qty counted units", "units", "Where each recorded row went: mo is the order it was placed on, empty when on none; a row on several orders stands once for each, so its qty is never added.", ""),
  s("extraWork", "day shift line kind stage machine bom part qty mo", "qty", "Work outside the plan, in no figure of production."),
  s("stops", "day dept machine cause planned hours", "hours", "Machine stops, in hours."),
  s("attendance", "day shift dept present absent overtime", "present absent overtime", "The attendance papers of a period."),
  s("mtr", "day soi msn product qty status mo", "qty", "What was sent out of the area, in pieces."),
  s("delays", "line noted bom mo soi product reason expected revision before latest state status due finished lateDue lateExpected", "", "The delay notes. Filter latest = yes for one row an order.", "", { latest: "no" }),
  s("targets", "line stage component machine perDay from to state", ""),
  s("checks", "level source count what", "count", "What is missing or wrong in the records of the day, such as papers that did not come."),
  s("quality", "severity source line mo stage qty unit day what fix", "", "Findings in the records, now."),
  s("kpis", "period line kpi how value", ""),
  s("forecastChecks", "line mo component horizon finished madeOn forecast deviation absDeviation within1", ""),
];

export const askSet = (id: string): AskSet | null => ASK_SETS.find((x) => x.id === id) ?? null;

/** The sets as the model reads them, once, before every talk. */
export const setsGuide = (): string => ASK_SETS.map((x) => {
  const src = sourceOf(x.id)!;
  const reads = src.grain === "now" ? "now, whatever day is asked" : src.grain === "day" ? (src.days ? "a day, or a period added up" : "a day") : "a period";
  const cols = x.show.map((id) => {
    const c = columnOfSet(x, id)!;
    const marks = [HIDDEN[id] ? `symbol ${HIDDEN[id]}` : c.format === "text" || c.format === "line" ? "" : c.format, x.adds.includes(id) ? "adds" : ""].filter(Boolean).join(", ");
    const about = c.about && c.about.length <= 90 ? `: ${c.about}` : "";
    return `${id}${c.label.toLowerCase() === id.toLowerCase() ? "" : ` = ${c.label}`}${marks ? ` (${marks})` : ""}${about}`;
  });
  return `## ${x.id}\n${src.title}. Read for ${reads}${src.takes.includes("shift") ? "; takes shift" : ""}${src.takes.includes("planMonth") ? "; takes month" : ""}.${x.say ? ` ${x.say}` : ""}${x.needs.length ? ` A sum needs one ${x.needs.join(" and one ")}, or each in by.` : ""}\n${cols.join("; ")}`;
}).join("\n\n");
