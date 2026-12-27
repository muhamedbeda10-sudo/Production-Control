// What the assistant may ask, and what of it may leave the app (ADR 0142): report sources (lib/domain/reports/sources.ts),
// each with the columns it is shown and those of them that may be added up. A column that is not listed here never goes
// out: not the notes and names typed on the floor, not a new column until somebody puts it in. An order's number, a
// project, a BoM, a customer and a person go out as symbols (HIDDEN).

import { sourceOf, type SourceId } from "@/lib/domain/reports/sources";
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
}

/** The columns that hold a name, wherever they stand. */
export const HIDDEN: Readonly<Record<string, NameLetter>> = {
  mo: "O", blockerMo: "O", so: "S", soi: "S", bom: "B", fg: "B", fgBom: "B", design: "B", msn: "B", model: "B", customer: "C",
};

const s = (id: SourceId, show: string, adds: string, say?: string, needs = ""): AskSet => ({ id, show: show.split(" "), adds: adds ? adds.split(" ") : [], needs: needs ? needs.split(" ") : [], ...(say ? { say } : {}) });

export const ASK_SETS: readonly AskSet[] = [
  s("lines", "line mos open planned done remaining complete achievement delayed inProgress finished madeOnDay madeDay madeNight suppliedOnDay target outputVsTarget diff waitingStage waitingMos missingMos", "mos open planned done remaining delayed inProgress finished"),
  s("unitsByDay", "day line state made target diff", "made target diff", "Whole units finished on a day. For the output of a period, of a line, and against its target."),
  s("orders", "line sub mo soi product fg status planned dayShift nightShift madeOnDay done suppliedOnDay suppliedToDate remaining achievement shortage due daysLate expected expectedHow waitingOn reason", "planned dayShift nightShift madeOnDay done suppliedOnDay suppliedToDate remaining", "A row an order. status Delayed = the late ones. For how many are late, count its rows."),
  s("workedOrders", "line mo soi bom type pieces made planned left due daysLate urgent next holds", "pieces made planned left", "For what is being worked on: the orders that a paper of the last recorded day was placed on. pieces are of parts and made is whole units, never added together. For the machines of each ask orderWork."),
  s("orderWork", "line mo stage machine pieces noOrder", "pieces", "Which machine or station worked on which order on the day. A row with no mo is work on no one order, and noOrder says why. For a list of orders filter noOrder is empty."),
  s("finishedOrders", "line mo soi bom type months units due kind here madeOn handedOn orBefore closing", "units here", "For what finished and when: every order with all its units made, the newest first. For a period filter madeOn, and leave out the rows whose orBefore is yes: their true day is not known. kind says which finished it is, so say it: made, or handed over. closing is the ERP's own closing, another thing."),
  s("monthPlans", "line month inWork orders planned made left late state pace needs workDays end came added changed cancelled later", "orders planned made left late added changed cancelled", "For how a plan stands and whether it finishes: filter inWork = yes for the month in work. pace, needs, end and state are of that month alone."),
  s("planChanges", "line month day mo change units what from", "", "For what was added to a plan, corrected or cancelled, and when. Count the rows for how many."),
  s("weekPlan", "week day carried passed mo soi bom component asked finished left", "asked finished left", "The transformers' plan of the week in work, by delivery day and component, in pieces of components: made, not sent out. Late in the week = passed is yes and left is over 0. The panels and meter boxes have no plan of the week."),
  s("delivery", "line onTime onTimeQty qtyDue overdueQty overdueMos oldestDue atRiskQty atRiskMos kits kitsReady kitsNeed blocker blockerMo asOf riskTo", "onTimeQty qtyDue overdueQty overdueMos atRiskQty atRiskMos"),
  s("atRisk", "line mo product planned done remaining due projected daysAfterDue", "planned done remaining"),
  s("componentFinish", "line mo component planned left holdStage queue pace workdays finish due lateBy late basis", "left", "When each component of an open order will be finished at the pace of the floor.", "component"),
  s("missingParts", "line mo soi fgBom status due component waitsAt stage kind unitsPlan unitsDone unitsLeft partsShort partsNo part perUnit needed piecesDone piecesLeft next holds", "unitsLeft piecesLeft next", "Always filter kind: stage = what each stage still owes, part = the parts still to make.", "kind component stage"),
  s("moStages", "line month mo soi fg bom status component stage plan done left progress missing madeDay madeNight today", "madeDay madeNight today left", "The units of an order that are left are in orders, not here.", "component stage"),
  s("factStages", "day line month mo fg bom status component stage plan done left progress madeDay madeNight made", "made madeDay madeNight", "One row for each day: for what a stage made in a period add made. done and left are as of their day.", "component stage"),
  s("bottlenecks", "line component from stage waiting mos pace daysToClear lastMoved stalledSince worst", "waiting", "Where work waits between two departments. worst = yes is the slowest step of a component.", "component stage"),
  s("mtrWeek", "week mo soi bom due supplied gap status dueIn", "due supplied gap", "The transformers' plan of the week against what was SENT OUT, order by order. For what was made of it ask weekPlan. The panels and meter boxes have no plan of the week."),
  s("stuckWork", "line mo bom required complete remaining lastPaper waitsAt onHold", "remaining"),
  s("wipAging", "line mo bom required complete remaining firstPaper ageDays", "remaining"),
  s("notSupplied", "line mo product planned done supplied waiting", "waiting", "Finished and not sent out yet, transformers alone: for the other two lines say that it is not recorded here."),
  s("assembly", "line mo bom planned kits transferred free due blockComponent blockStage releases", "kits transferred free releases"),
  s("kitComponents", "line mo bom planned kits due component ready missing holds waitsAt", ""),
  s("departments", "line dept stage component label units pieces target counted achieved", "units pieces", "What each department made on the day, as the Daily Report has it.", "dept stage component"),
  s("deptAttendance", "area dept total present absent vacation rental overtime leadman", "total present absent vacation rental overtime leadman", "Heads on the day. area LV holds the panels and the meter boxes together."),
  s("machineLog", "stage machine line fgBom mo component item day night total", "day night total", "Pieces of each machine on the day."),
  s("machineOutput", "shop machine stage part pieces rows days perDay target vsTarget", "pieces rows", "Pieces of each machine over a period."),
  s("papers", "day shift line stage machine fg bom mo part qty", "qty", "The rows as recorded, in pieces of a part and never in units."),
  s("factPapers", "day shift line stage machine fg bom mo part qty counted units", "units", "Where each recorded row went: mo is the order it was placed on, empty when on none; a row on several orders stands once for each, so its qty is never added.", ""),
  s("extraWork", "day shift line kind stage machine fg part qty mo", "qty", "Work outside the plan, in no figure of production."),
  s("stops", "day dept machine cause planned hours", "hours", "Machine stops, in hours."),
  s("attendance", "day shift dept present absent overtime", "present absent overtime", "The attendance papers of a period."),
  s("mtr", "day soi msn product qty status mo", "qty", "What was sent out of the area, in pieces."),
  s("delays", "line noted mo soi fg product reason expected revision before latest state status due finished lateDue lateExpected", "", "The delay notes. Filter latest = yes for one row an order."),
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
    const c = src.columns.find((y) => y.id === id)!;
    const marks = [HIDDEN[id] ? `symbol ${HIDDEN[id]}` : c.format === "text" || c.format === "line" ? "" : c.format, x.adds.includes(id) ? "adds" : ""].filter(Boolean).join(", ");
    const about = c.about && c.about.length <= 90 ? `: ${c.about}` : "";
    return `${id}${c.label.toLowerCase() === id.toLowerCase() ? "" : ` = ${c.label}`}${marks ? ` (${marks})` : ""}${about}`;
  });
  return `## ${x.id}\n${src.title}. Read for ${reads}${src.takes.includes("shift") ? "; takes shift" : ""}${src.takes.includes("planMonth") ? "; takes month" : ""}.${x.say ? ` ${x.say}` : ""}${x.needs.length ? ` A sum needs one ${x.needs.join(" and one ")}, or each in by.` : ""}\n${cols.join("; ")}`;
}).join("\n\n");
