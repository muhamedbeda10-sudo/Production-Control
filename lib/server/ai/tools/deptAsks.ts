import "server-only";
import { ASK_DEPT, ASK_LIVE, ASK_STATIONS, askedWords, WORDS_MAX } from "@/lib/domain/deptAsks";
import { formatDayShort, formatFigure } from "@/lib/domain/format";
import { lineParam, PRODUCT_LINES, type ProductLine } from "@/lib/domain/lines";
import type { Station } from "@/lib/domain/stationList";
import { askUnitsSchema, askWordsSchema, endAskSchema } from "@/lib/schemas/deptAsks";
import { actorOf } from "@/lib/server/access";
import { askPart, askUnits, askWords, deptAsks, endAsk, reopenAsk, reviewAsk } from "@/lib/server/deptAsks";
import { refusalOf } from "@/lib/server/errors";
import { FIGURE_SCREENS } from "@/lib/server/refresh";
import { proposeTool } from "../actions";
import { guarded, json } from "./result";
import type { ActionDef, ReadTool } from "./types";

// What is asked of the departments (#1345, ADR 0146), as Orders › Asked for shows and makes it: the same read, the same
// review and the same write (lib/server/deptAsks.ts).

const DEPTS = ASK_STATIONS.map((s) => ASK_DEPT[s]);
const stationOf = (dept: string | undefined): Station | null => ASK_STATIONS.find((s) => ASK_DEPT[s] === dept) ?? null;
const LINE = { type: "string", enum: [...PRODUCT_LINES], description: "The product line." } as const;

const getAsks: ReadTool<{ line?: string; mo?: string; all?: boolean }> = {
  kind: "read", name: "get_asks", title: "Reading what was asked of the departments", access: "tracker.read",
  line: (i) => lineParam(i.line),
  description: "What was asked of the departments (Orders › Asked for): units of a component at a station of an order by a day, or a plain sentence, each with its id, the units that came since, what is short, how it stands (open, today, paper = its day is over and that day's papers are not in, missed, past, done, cancelled, again, gone = not in the plan now), why, and `message`, the words to pass on. Those that wait for somebody unless all is true.",
  schema: { type: "object", additionalProperties: false, properties: { line: LINE, mo: { type: "string", maxLength: 80, description: "One order." }, all: { type: "boolean", description: "true = the finished and cancelled too." } } },
  run: guarded(async (i, ctx) => {
    const got = await deptAsks({ line: lineParam(i.line), mo: i.mo ?? null }, ctx.now), rows = i.all ? got.rows : got.rows.filter((r) => ASK_LIVE.has(r.state));
    return json({ today: got.today, papersTo: got.papersTo, waiting: got.live, missed: got.missed, found: rows.length, asks: rows.slice(0, 100) }, [{ label: "Asked for", href: "/orders?view=asked" }]);
  }, "read what was asked of the departments"),
};

interface AskIn { line: ProductLine; mo?: string; month?: string; component?: string; department?: string; qty?: number; words?: string; by: string; again_of?: number }
/** The card's words as the screen's form would send them. */
const units = (i: AskIn, part: string) => ({ line: i.line, mo: i.mo, month: i.month, part, station: stationOf(i.department), qty: i.qty, words: i.words, due: i.by, again: i.again_of });
const sentence = (i: AskIn) => ({ line: i.line, mo: i.mo, station: stationOf(i.department), words: i.words, due: i.by });
const unitsOf = (i: AskIn, part: string) => askUnitsSchema.safeParse(units(i, part));
const wordsOf = (i: AskIn) => askWordsSchema.safeParse(sentence(i));

const askCard: ActionDef<AskIn> = {
  name: "propose_ask", title: "Ask a department", access: "orders.ask", screens: FIGURE_SCREENS, line: (i) => i.line,
  description: "PROPOSE asking a department for units of a component of an order by a day (qty, mo, component, department), followed by the recorded papers: it closes by itself when they cover it, and shows as missed when its day is over, that day's papers are in and it is short. With no qty it is a plain sentence (words) about an order or for a department, closed by hand. again_of = the id of a waiting request this one takes the place of. The app sends nothing: the person passes the words on. It changes nothing by itself: it shows the person an approval card; saved only when they tap Approve.",
  schema: { type: "object", additionalProperties: false, required: ["line", "by"], properties: {
    line: LINE, mo: { type: "string", maxLength: 80, description: "The order as the plans write it; for a plain sentence a BoM with one order will do." }, month: { type: "string", maxLength: 20, description: "Its plan month, only for an order that stands in two." },
    component: { type: "string", maxLength: 40, description: "The component as Orders names it (Tank, Top cover, Main doors, Fins)." },
    department: { type: "string", enum: DEPTS, description: "Who is asked." },
    qty: { type: "integer", minimum: 1, description: "Units needed; left out = a plain sentence." },
    words: { type: "string", maxLength: WORDS_MAX, description: "What is needed in words, or a note beside the units." },
    by: { type: "string", format: "date", description: "The day it is needed by, YYYY-MM-DD." },
    again_of: { type: "integer", minimum: 1, description: "A waiting request to ask again (get_asks)." },
  } },
  parse(raw) {
    const i = raw as unknown as AskIn, r = i.qty === undefined ? wordsOf(i) : unitsOf(i, i.component?.trim() ?? "");
    return r.success ? i : r.error.issues[0]?.message ?? "Check the request.";
  },
  async prepare(i, ctx) {
    if (i.qty === undefined) {
      const w = wordsOf(i);
      if (!w.success) return w.error.issues[0]?.message ?? "Check the request.";
      return { title: `Ask ${i.department ?? "for"}: ${w.data.words}`.slice(0, 120), summary: `Kept in Orders › Asked for until it is closed by hand. By ${formatDayShort(i.by)}.`, changes: [{ label: i.mo || i.department || "Request", after: w.data.words }], risk: "low", snapshot: {} };
    }
    const { key, names } = await askPart(i.line, i.component ?? "", ctx.now);
    if (!key) return `No component is named ${i.component}: ${names.join(", ")}.`;
    const u = unitsOf(i, key);
    if (!u.success) return u.error.issues[0]?.message ?? "Check the request.";
    let v: Awaited<ReturnType<typeof reviewAsk>> | null = null;
    const refused = await refusalOf(async () => { v = await reviewAsk(u.data, ctx.now); });
    if (refused || !v) return refused ?? "Check the request.";
    const { row, part, standing, closesAt, again } = v as Awaited<ReturnType<typeof reviewAsk>>;
    return {
      title: `Ask ${i.department}: ${askedWords({ qty: u.data.qty, part, words: "" })} of ${[row.bom, u.data.mo].filter(Boolean).join(", ")}`,
      summary: `By ${formatDayShort(i.by)}. Done now ${formatFigure(standing.done)} of ${formatFigure(standing.need)}; it closes at ${formatFigure(closesAt)}.${again ? ` It takes the place of ${again.what} by ${formatDayShort(again.due)}.` : ""}`,
      changes: [{ label: `${u.data.mo} · ${part} · ${i.department}`, before: formatFigure(standing.done), after: formatFigure(closesAt) }], risk: "low", snapshot: { part: key },
    };
  },
  async execute(i, by, snapshot) {
    const actor = actorOf(by);
    const { id, message } = i.qty === undefined ? await askWords(askWordsSchema.parse(sentence(i)), actor) : await askUnits(askUnitsSchema.parse(units(i, String(snapshot.part))), actor);
    return `Asked (request ${id}), by ${by.name} through the API. To pass on:\n${message}`;
  },
};

const HOW = ["done", "cancelled", "open"] as const;
const endCard: ActionDef<{ id: number; as: (typeof HOW)[number]; reason?: string }> = {
  name: "propose_ask_end", title: "End a department's request", access: "orders.ask", screens: FIGURE_SCREENS,
  description: "PROPOSE ending a request of Orders › Asked for by its id (get_asks): cancelled = not needed any more, done = a plain sentence that was answered (units close by themselves), open = take an end back. It changes nothing by itself: it shows the person an approval card; saved only when they tap Approve.",
  schema: { type: "object", additionalProperties: false, required: ["id", "as"], properties: {
    id: { type: "integer", minimum: 1, description: "The request's id." }, as: { type: "string", enum: [...HOW], description: "How it ends, or open to follow it again." }, reason: { type: "string", maxLength: 200, description: "Why, in one short line." },
  } },
  async prepare(i, ctx) {
    const row = (await deptAsks({}, ctx.now)).rows.find((r) => r.id === i.id);
    if (!row) return "There is no such request: read get_asks again.";
    if (i.as === "done" && row.qty !== null) return "Units close by themselves once their papers are in. Cancel it if they are not needed.";
    const ended = row.state === "cancelled" || row.state === "again" || (row.qty === null && row.state === "done");
    if ((i.as === "open") !== ended || row.state === "again") return `That request is ${row.says.toLowerCase()}.`;
    return { title: `${i.as === "open" ? "Follow again" : i.as === "done" ? "Done" : "Cancel"}: ${row.what}`.slice(0, 120), summary: `${[row.mo, row.to].filter(Boolean).join(", ")}, by ${formatDayShort(row.due)}. Kept in Change history.`, changes: [{ label: "Request", before: row.says, after: i.as === "open" ? "followed again" : i.as }], risk: "low", snapshot: {} };
  },
  async execute(i, by) {
    if (i.as === "open") await reopenAsk(i.id);
    else await endAsk(endAskSchema.parse({ id: i.id, as: i.as, reason: i.reason }), actorOf(by));
    return `Request ${i.id} ${i.as === "open" ? "is followed again" : `ended (${i.as})`}, by ${by.name} through the API.`;
  },
};

export const DEPT_ASK_TOOLS = [getAsks, proposeTool(askCard), proposeTool(endCard)] as const;
