import { USUAL } from "./machineDays";
import { WENT_LABEL } from "./rowPlaces";
import type { How } from "@/lib/domain/how";

// What the words of the pages mean (#1317): one line for a column that is worked out and for a state, read by the card
// that opens over it (components/pages/Explains.tsx). A word that says itself (Order, Machine, Shift) has none. The rule
// itself lives where the figure is worked out; this says it in words, once for every page.

/** A word's meaning. `tone` = a state's own colour. */
export interface Said extends Pick<How, "counts" | "rule" | "source"> { tone?: "danger" | "warning" | "success" | "info" | "unknown" }
type Words = Record<string, Said>;

/** A page as the words know it: its view, where one word means another thing there. */
export type SaidOn = "today" | "calls" | "now" | "asked" | "finished" | "station" | "order" | "plan" | "month" | "week" | "plans" | "machines" | "delays" | "trace" | "records" | "outside" | "handover" | "checks";

const PAPERS = "Shift papers", PLANS = "Plan files", BOTH = "Plan files, shift papers and the MTR", LOG = "Closing log";

/** Said the same on every page. */
const EVERYWHERE: Words = {
  "Due": { counts: "The day the order is asked for: a transformer's from the week plan, else the end of its plan month.", source: "Plan files and the weekly plan" },
  "Days late": { counts: "Days from the due day to the day on screen, or to the day it finished. The due day itself is not late.", source: "Plan files and the weekly plan" },
  "Why late": { counts: "The last reason picked for the order, from one fixed list.", rule: "Older notes stay in the Delay record.", source: "The notes typed here" },
  "Held at": { counts: "The station the order waits at: where the component that holds it stands.", source: BOTH },
  "Parts #": { counts: "The part's number on the parts map and on the paper.", source: "Parts maps" },
  "Expected finish": { counts: "The day its last unit is expected, at the floor's pace of the last recorded days.", rule: "Each station works at its pace of the last recorded days: orders moving now first, then those begun, then the rest. Too few papers at a station: no day.", source: "Plan files and shift papers" },
  "Man-hours": { counts: "Hours worked: people present by the shift's hours, with their overtime.", source: "Attendance papers" },
  "Urgent": { counts: "The plan marks it urgent. It is made before the others.", tone: "warning", source: PLANS },
  "On hold": { counts: "The plan holds it: nothing is asked of the floor until it is released.", tone: "unknown", source: PLANS },
  "Voided": { counts: "Kept to be seen, counted in no figure. It can be put back.", tone: "unknown" },
  "Extra": { counts: "Work beyond the orders or on no plan. It stays with its paper.", source: PAPERS },
  "No parts map": { counts: "The app does not know which parts its BoM is made of, so its papers cannot be checked part by part.", tone: "warning", source: "Parts maps" },
  "In time": { counts: "Expected on its due day or before it.", tone: "success" },
  "After its due day": { counts: "Expected later than its due day, at the floor's pace.", tone: "danger" },
};

const PLAN_WORDS: Words = {
  "Planned": { counts: "The units the plan asks for.", source: PLANS },
  "Made": { counts: "Whole units finished: every component through its last step here.", source: PAPERS },
};

const ON: Record<Exclude<SaidOn, "outside">, Words> = {
  today: {
    ...PLAN_WORDS,
    "Usual day": { counts: `Pieces on a normal day of the machine: the middle one of its last ${USUAL.days} worked days before this one, both shifts.`, rule: `Not said under ${USUAL.least} worked days.`, source: PAPERS },
    "Difference": { counts: "The day's pieces more or less than its usual day.", source: PAPERS },
    "Little": { counts: "Under half of its usual day.", tone: "danger", source: PAPERS },
    "Much": { counts: "Over double its usual day.", tone: "info", source: PAPERS },
    "Over the orders": { counts: "It made pieces no open order asks for. They count as made, and on no order.", tone: "warning", source: PAPERS },
    "Outside the orders": { counts: "What it made that day over the orders, again, or for no order.", source: PAPERS },
    "What held it": { counts: "What kept the day from whole units: the part an order waits for, or the paper that did not come.", source: PAPERS },
    "Coming": { counts: "Said here to be on its way. It stays asked until its rows are recorded.", tone: "unknown" },
    "Orders it is over": { counts: "How many full orders these pieces were made over.", source: BOTH },
    "Finished": { counts: "Whole units whose last missing piece was recorded that day.", source: PAPERS },
    "Target": { counts: "What management asked of the line for that day.", source: "Setup, Targets" },
    "Gap": { counts: "Finished less the target of that day." },
    "Whole units": { counts: "Units of the component complete at that stage, of what the order asks." },
  },
  calls: {
    "Left": { counts: "Whole units of the order still to finish, of what it asks.", source: BOTH },
    "Expected": { counts: "The day the order finishes at the pace of the stations it still needs.", rule: "Each station works at its pace of the last recorded days: orders moving now first, then those begun, then the rest. Too few papers at a station: no day.", source: PAPERS },
    "Components finished": { counts: "A bar a component, as high as its units finished here of the units ordered. The marked one is the first that What holds it names.", rule: "An empty bar is not begun; a line alone, the order has no such component. A unit bought outside counts as ready.", source: BOTH },
    "What holds it": { counts: "The component furthest behind, where it stands and the parts it waits for." },
  },
  now: {
    "Worked on it": { counts: "Pieces its papers of that day wrote, by machine, or by station where no machine is written.", rule: "A paper for several orders is parted by the units placed on each.", source: PAPERS },
    "Units finished": { counts: "Whole units of it finished that day: every component through its last step here.", source: PAPERS },
    "Left": { counts: "Whole units of the order still to finish, of what it asks.", source: BOTH },
    "Next station": { counts: "Where the component furthest behind stands, and what it waits for.", source: BOTH },
  },
  asked: {
    "Came since": { counts: "Units the station finished of it since it was asked, of the units asked.", rule: "It closes by itself at what was done then and what was asked. A voided paper opens it again.", source: BOTH },
    "Missed": { counts: "Its day is over, the department's papers since it was asked are in, and it is still short.", tone: "danger", source: PAPERS },
    "Waits for a paper": { counts: "Its day is over and it is short, and a paper of the department since it was asked is not in yet. Nobody is late until it is.", tone: "warning", source: PAPERS },
    "Past its day": { counts: "A sentence nobody closed by its day.", tone: "danger" },
    "Due today": { counts: "Needed by the end of today, the night shift included.", tone: "info" },
    "Not in the plan now": { counts: "The order or the component left the plan, so nothing can be counted. Cancel it, or ask again.", tone: "unknown", source: PLANS },
  },
  finished: {
    "All made on": { counts: "The first recorded day with every unit of it made.", source: PAPERS },
    "Which finished": { counts: "Made and still in our area, or handed to Area 2 in full by the MTR.", rule: "A panel or a meter box is on no MTR: it is finished once made.", source: BOTH },
    "Handed over on": { counts: "The first recorded day the MTR had every unit of it.", source: "The MTR sheet" },
    "Closing": { counts: "Where its closing stands: not logged, on the closing log, or closed on the ERP.", source: LOG },
  },
  plan: {
    "Needed": { counts: "Units the plan asks for.", source: PLANS },
    "Finished": { counts: "Whole units with every component through its last step here.", source: BOTH },
    "%": { counts: "Finished of what is needed." },
    "Fins": { counts: "Units whose fins are welded.", rule: "OSP = bought outside.", source: PAPERS },
    "Cut": { counts: "Units with every piece of the component cut.", source: BOTH },
    "Press": { counts: "Units with every piece of the component pressed.", source: BOTH },
    "Bend": { counts: "Units with every piece of the component bent.", source: BOTH },
    "Weld": { counts: "Units with the component welded.", source: BOTH },
    "Blast": { counts: "Units with the component shot blasted.", rule: "Painting closes it.", source: PAPERS },
    "Paint": { counts: "Units with the component painted.", source: BOTH },
    "Sent": { counts: "Units of the component handed over.", source: "The MTR sheet" },
    "Where it stands": { counts: "The stage the order waits at: the first one not full of its least finished component.", rule: "A BoM of several orders stands where the most units of its begun orders wait; what is not cut yet is said under it.", source: BOTH },
  },
  month: {
    "Planned": { counts: "Units the open orders of the type ask for.", source: PLANS },
    "Made": { counts: "Whole units of them finished: every component through its last step here.", source: PAPERS },
    "Left": { counts: "Units of them still to finish.", source: BOTH },
    "Where it stands": { counts: "Units of the plan by the station they wait at. A unit stands where its least finished part waits.", rule: "The full colour is made; the paler, the further from done.", source: BOTH },
    "Late": { counts: "Its orders past their due day and not finished.", rule: "A transformer order counts only while the weekly sheet asks for more of it.", tone: "danger", source: BOTH },
  },
  station: {
    "Still before it": { counts: "Units of the component the stations before have not finished yet, so they cannot be worked here.", source: BOTH },
  },
  order: { "Left": { counts: "Whole units of the order still to finish.", source: BOTH } },
  week: {
    "Fits": { counts: "Every station it still needs reaches it by the last working day of the week that is running.", rule: "What stands ready goes first, then the sheet's order.", tone: "success", source: "The weekly plan and shift papers" },
    "Does not fit": { counts: "One of its stations is full before its turn comes this week. Press the component's figure to see which.", tone: "warning", source: "The weekly plan and shift papers" },
    "Left": { counts: "Whole units of the order still to finish, as By order says.", source: BOTH },
    "Month": { counts: "Whole units the month's plan asks of the order.", source: PLANS },
    "Finished": { counts: "How much of what the week asked is finished.", source: "The weekly sheet, shift papers and the MTR" },
    "Req": { counts: "Pieces the week asks for on that day.", source: "The weekly sheet" },
  },
  plans: {
    ...PLAN_WORDS,
    "Left": { counts: "Units of the plan still to finish.", source: BOTH },
    "Late": { counts: "Its orders past their due day and not finished.", rule: "A transformer order counts only while the weekly sheet asks for more of it.", tone: "danger", source: BOTH },
    "Added since": { counts: "Orders that came into the plan here, by a file or typed. What the old sheet brought is not in it.", source: "Change history" },
    "Changed": { counts: "Orders changed after they came: their quantity, BoM, product or month.", source: "Change history" },
    "Cancelled": { counts: "Orders whose quantity was set to 0.", source: "Change history" },
    "Kept": { counts: "How many of the components the week asked for were finished, with what earlier weeks left.", rule: "A week that is over is read on its own last recorded day.", source: "The weekly sheet and shift papers" },
  },
  machines: {
    "Turn": { counts: "The job's place on its machine. ✓ = put there by hand.", rule: "The app's own order: urgent first, then the latest, then what is due first, what was begun, and the plan's order.", source: "The turn set here, plan files and the weekly plan" },
    "Left here": { counts: "What is ready at this machine now and not made on it: pieces where the parts are on the parts map, else whole units.", source: BOTH },
    "After": { counts: "What does not fit in the days shown, at the machine's usual day.", source: PAPERS },
    "Planned": { counts: "What the day was given when it was approved.", source: "The approval" },
    "Made": { counts: "What the papers of the day say the machine made of it.", source: PAPERS },
    "How it went": { counts: "Done = all that was planned was made on that machine that day.", rule: "What is left of it is planned again.", source: PAPERS },
  },
  delays: {
    "The plan": { counts: "How it recovers, in the words of the newest note that says it.", source: "The notes typed here" },
    "Notes": { counts: "Every note written on the order, the older ones too." },
  },
  trace: {
    "Runs": { counts: "How many times the cutting program ran: one sheet on the paper is one run.", rule: "Every program run once cuts one unit, so the program run least says the units.", source: PAPERS },
    "Left": { counts: "Whole units still to finish.", source: BOTH },
    "Finished": { counts: "Whole units with every component through its last step here.", source: BOTH },
    "Ordered": { counts: "The units its plan asks for.", source: PLANS },
    "What it needs": { counts: "What the component still lacks at each stage, the first stage first.", source: BOTH },
    "In a unit": { counts: "Pieces of the part one unit takes.", source: "Parts maps" },
    "For the next unit": { counts: "Pieces still short for one more whole unit.", rule: "The pieces past the last whole unit are counted first." },
    "Units": { counts: "Units its paper counted on the order, or that the closing log holds of it. Extra work counts none.", source: "Shift papers and the closing log" },
    "Planner's balance": { counts: "What the weekly sheet itself writes as still to make.", source: "The weekly sheet" },
  },
  records: {
    "Quantity": { counts: "The quantity as its paper writes it.", source: PAPERS },
    "Where it went": { counts: "The order the row was counted on, or why it was counted on none.", rule: "The order its paper names comes first, then the first open order of the queue that still needs the part." },
    "Where they went": { counts: "Where the app counted the row's pieces. The places add up to the paper." },
    "Why it asks": { counts: "Why the row waits for a person: hard to read, more than the plan needs, off its route, an unusual quantity or a part on no map." },
    "Its usual day": { counts: `The middle one of its last ${USUAL.days} worked days before this one, none under ${USUAL.least} days.`, source: PAPERS },
    "Hours": { counts: "How long it stood. A stop with no clock time on its paper has its hours only.", source: PAPERS },
    [WENT_LABEL.orders]: { counts: "Pieces counted on an order.", source: PAPERS },
    [WENT_LABEL.waiting]: { counts: "Counted on an order whose unit still lacks another part. They become units once it is made.", source: PAPERS },
    [WENT_LABEL.outside]: { counts: "Beyond what the orders need, and work on no plan.", source: PAPERS },
    [WENT_LABEL.nothing]: { counts: "The app knows no order or part for them. None should stay here.", tone: "danger", source: PAPERS },
    [WENT_LABEL.step]: { counts: "A step on the way: its part counts once the stage is done.", source: PAPERS },
    [WENT_LABEL.already]: { counts: "Counted by its cutting paper, or inside a count made on the floor. It is not added again.", source: PAPERS },
    "Off the week": { counts: "Counted on a transformer order that is not on the week plan in work.", tone: "unknown", source: "The weekly sheet" },
    "Still stopped": { counts: "Nobody has written that it runs again.", tone: "warning" },
  },
  handover: {
    "Late": { counts: "Days from the order's due day to the day on screen.", tone: "danger", source: "Plan files and the weekly plan" },
    "Painted, still in our area": { counts: "Pieces painted and not on the MTR yet. A core frame is not painted: it counts once blasted.", source: "Shift papers and the MTR" },
    "To log": { counts: "Finished and not on the closing log yet.", rule: "What is finished, less what the log holds.", source: "Shift papers, the MTR and the closing log" },
    "On the log": { counts: "What the closing log holds already of this order's component.", source: LOG },
    "ERP number": { counts: "The order's own number on the ERP, typed when it is closed there.", source: LOG },
    "A day": { counts: "The quantity closed over the days of the period.", source: LOG },
    "The days before": { counts: "The same number of days just before these.", source: LOG },
    "Change": { counts: "Closed in these days less the days before.", source: LOG },
    "MSN": { counts: "The code the MTR writes for the BoM.", source: "The MTR sheet" },
    "Gone from the sheet": { counts: "The row is on the MTR sheet no longer. It is kept here and not counted.", tone: "warning", source: "The MTR sheet" },
    "Needs its MO": { counts: "Its number on the ERP is not typed yet.", tone: "warning", source: LOG },
  },
  checks: {
    "How bad": { counts: "Critical changes a figure. Look at it may, and is worth a person's look." },
    "Findings": { counts: "How many findings of this kind stand together in the row." },
  },
};

/** Where Today's list of the work outside the plan says otherwise than its other views. */
const OUTSIDE: Words = {
  "Could go to": { counts: "The nearest BoM whose open orders still need this at the same stage.", rule: "Nearest by the parts of both parts maps and by the code. A suggestion: check the size before you put it there." },
  "Quantity": { counts: "What of the row is beyond the orders: the whole of it for work on no plan. The paper may write more.", source: BOTH },
};
const wordsOn = (on: SaidOn): Words => (on === "outside" ? { ...ON.records, ...OUTSIDE } : ON[on]);

/** The page an address shows, for its words; null = a page with none (the reports' own tables, Setup). */
export function saidOn(path: string, query: URLSearchParams): SaidOn | null {
  const [, page, sub] = path.split("/");
  if (page === "today" && query.get("view") === "outside") return "outside";
  if (page === "orders") return ({ now: "now", asked: "asked", finished: "finished", order: "order", station: "station", delays: "delays", handover: "handover" } as const)[query.get("view") ?? ""] ?? "calls";
  if (page === "plans") { const view = query.get("view"); return view === "all" ? "plans" : view === "week" ? "week" : view === "compare" ? null : view === "machines" ? "machines" : view === "month" ? "month" : "plan"; }
  if (page === "reports") return sub === "checks" ? "checks" : null;
  return page === "today" || page === "trace" || page === "records" || page === "handover" ? page : null;
}

/** What a word means on a page; null = it says itself. */
export function meaningOf(on: SaidOn | null, word: string): Said | null {
  if (!on) return null;
  const own = wordsOn(on);
  return Object.hasOwn(own, word) ? own[word] : Object.hasOwn(EVERYWHERE, word) ? EVERYWHERE[word] : null;
}

/** Every word with the page it is said on, for the test that finds one no page draws. */
export const allSaid = (): { on: SaidOn | null; word: string; said: Said }[] => [
  ...Object.entries(EVERYWHERE).map(([word, said]) => ({ on: null, word, said })),
  ...([...Object.keys(ON), "outside"] as SaidOn[]).flatMap((on) => Object.entries(wordsOn(on)).map(([word, said]) => ({ on, word, said }))),
];
