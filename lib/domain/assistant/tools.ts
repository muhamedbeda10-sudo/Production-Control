// The assistant's tools as the model is given them (ADR 0142). What each does is lib/server/assistant/tools.ts.

import type { JsonSchema, ObjectSchema } from "@/lib/domain/aiInput";
import { ASK_HOWS, ASK_OPS, ROWS_MOST } from "./ask";
import { LOOK_LONG } from "./lookUp";
import { chartSchema, mapSchema } from "./chart";
import { madeBookSchema } from "./madeBook";
import { ASK_SETS } from "./sets";
import { APP_TOOLS } from "./appTools";
import { CHANGES } from "./changes";
import { KEPT_IS, KEPT_KINDS, KEPT_NAME, KEPT_WORDS } from "./kept";
import { DRAWING_COLORS, DRAWING_MOST } from "./drawing";
import { PLACES } from "./places";
import { WORK_HOWS } from "./workOut";

export interface ToolDef { name: string; description: string; input_schema: ObjectSchema }
const obj = (properties: Record<string, JsonSchema>, required: string[] = []): ObjectSchema => ({ type: "object", additionalProperties: false, properties, required });
const str = (description: string): JsonSchema => ({ type: "string", description });
const list = (items: JsonSchema, description: string): JsonSchema => ({ type: "array", items, description });

const [ASK_ROWS]: readonly ToolDef[] = [
  {
    name: "ask_rows",
    description: `Reads one set: its rows, or counts and totals of them. Without measures the first ${ROWS_MOST} rows come back at most, with how many there are; count and add with measures, never by hand. A set read for a day takes day (the last recorded one when left out), one read for a period takes from and to: "since" a day is from that day with to left out (on a page of an older day, to is the page's day), one day alone is that day in both.`,
    input_schema: obj({
      set: { type: "string", enum: ASK_SETS.map((s) => s.id) },
      day: str("year-month-day"), from: str("year-month-day"), to: str("year-month-day; the last recorded day when left out"),
      shift: { type: "string", enum: ["full", "day", "night"] }, month: str("a plan month as the set writes it"),
      where: list(obj({ column: { type: "string" }, op: { type: "string", enum: Object.keys(ASK_OPS) }, values: list({ type: "string" }, "a symbol, a word or a number; with several, any of them fits") }, ["column", "op"]), "all of them hold"),
      by: list({ type: "string" }, "the columns the rows are put together by"),
      measures: list(obj({ how: { type: "string", enum: [...ASK_HOWS] }, column: { type: "string" } }, ["how"]), "count counts rows; the first is m1, the second m2"),
      show: list({ type: "string" }, "the columns to give back when there are no measures"),
      sort: str("a column that comes back, or m1"), down: { type: "boolean", description: "the largest first (true when left out)" },
      limit: { type: "integer", minimum: 1, maximum: ROWS_MOST },
    }, ["set"]),
  },
];

export const TOOLS: readonly ToolDef[] = [
  ASK_ROWS,
  {
    name: "make_excel",
    description: "Makes an Excel file in the shape the person describes and puts it under your answer: any sheets, tables, key figures, charts, colours, drop-down lists, formulas and links, side by side or one under the other. You name the rows (sql or ask) and never see or type them. To change a file you made, call it again with the whole file as it should be now.",
    input_schema: madeBookSchema(ASK_ROWS.input_schema),
  },
  {
    name: "chart",
    description: "Draws a chart under your answer with the app's own charts, in its colours, to be taken as a picture. You name the rows (sql or ask) and the columns, and never type a figure. For any comparison, trend, share, spread or flow the person wants to see.",
    input_schema: chartSchema(ASK_ROWS.input_schema, LOOK_LONG),
  },
  {
    name: "station_map",
    description: "Draws the map of the factory under your answer: each line's stations in the order of the work, a pile at each as high as the days of work that wait there.",
    input_schema: mapSchema,
  },
  {
    name: "draw",
    description: `Draws in the chat, under your answer, whatever shape says it best: a plan of the floor, a flow, a timeline, a comparison, a card in the person's colours. html = plain HTML and inline SVG with style, no script. Every figure in its words is a symbol such as [[a7]]; a length follows a figure by its variable, such as width: calc(var(--a7) / max(var(--a7), var(--a9)) * 100%), also x, y, width and height in the style of an SVG rect. Colours of the page, right in light and dark: ${Object.keys(DRAWING_COLORS).map((k) => `var(--${k})`).join(", ")}. It is as wide as the chat, about 380 to 700 px: let it wrap, never a fixed width.`,
    input_schema: obj({ title: str("what it shows, in a few words without a figure"), html: { type: "string", maxLength: DRAWING_MOST } }, ["title", "html"]),
  },
  {
    name: "read_file",
    description: "Reads an Excel file the person sent: its sheets, heads, colours, formulas and rows, to make a file in its shape or to compare what is in it with the records.",
    input_schema: obj({ file: str("its symbol, such as P1"), sheet: str("the first one when left out"), from_row: { type: "integer", minimum: 1, maximum: 100_000, description: "to read on" } }, ["file"]),
  },
  {
    name: "look_up",
    description: "Any question about production that no set answers: one PostgreSQL SELECT over the tables of production listed in your instructions, worked out by the database. It finds, compares, ranks and counts over any days. Name each column; one with an order, a project, a model or a customer keeps its name (mo, soi, bom, customer: max(mo) AS mo); no number of your own among the columns but 0, round's second value, or times 100; a text and a name plainly between their marks, no comments.",
    input_schema: obj({ what: str("what it works out and over which days, in a few words of the question's language without a number; it stands under the answer as the source"), sql: { type: "string", maxLength: LOOK_LONG, description: "one SELECT, or WITH and a SELECT" } }, ["what", "sql"]),
  },
  {
    name: "look_at_order",
    description: "One order whole: its state, what is left at each stage of each component, when each component will be finished at the pace of the floor, and its delay notes.",
    input_schema: obj({ order: str("its symbol, such as O1") }, ["order"]),
  },
  {
    name: "work_out",
    description: "A sum, a difference (the first less the second; of two days, the days between them), a share (the first of the second) or a division of figures you were given.",
    input_schema: obj({ how: { type: "string", enum: [...WORK_HOWS] }, of: list({ type: "string" }, "their symbols"), what: str("what the result is, in a few words without a number") }, ["how", "of", "what"]),
  },
  {
    name: "find",
    description: "Looks up something the person typed that is not known by that name: a part of an order number, a project, a model, a customer, a machine or a component.",
    input_schema: obj({ words: str("the symbol X1, or the words") }, ["words"]),
  },
  {
    name: "explain",
    description: "What the app says of itself: what a word, a rule or a figure means and how it is worked out, what a page is for and where a thing is found, what a report or a printed paper holds, what a table of Setup keeps.",
    input_schema: obj({ words: str("two to five words of the app, in English") }, ["words"]),
  },
  {
    name: "paper_guide",
    description: "How a printed paper of a line is read and recorded: the factory's reading rules, its stages, machines, departments and components as the app writes them, and the line's paper forms with what each code on them stands for. Read it once before prepare_records.",
    input_schema: obj({ line: { type: "string", enum: ["TR", "LV", "MB"] } }, ["line"]),
  },
  {
    name: "missing_papers",
    description: "Which papers of a day have not come in: each department by its day and night shift, and the machines that work most days and wrote nothing, with the papers that wait here for the person's press counted apart. The app draws it under your answer.",
    input_schema: obj({ day: str("year-month-day, or the symbol of a day; the last recorded day when left out") }),
  },
  {
    name: "open_page",
    description: "A button that opens a page of the app. It gives a symbol such as n1 for a line of its own in your answer.",
    input_schema: obj({
      page: { type: "string", enum: Object.keys(PLACES) }, label: str("what the button says, two to four words in the language of the answer, with symbols for names"),
      order: str("a symbol"), bom: str("a symbol"), line: { type: "string", enum: ["TR", "LV", "MB"] }, day: str("year-month-day, or the symbol of a day"), shift: { type: "string", enum: ["full", "day", "night"] }, search: str("a symbol or words"),
    }, ["page", "label"]),
  },
  {
    name: "remember",
    description: "Keeps one thing of the person for every later talk, at once and without a press, or forgets one (forget = true). The app says it in a line under your answer, with an undo. The same name puts the new words in the place of the old; for one kept under another name, old is that name.",
    input_schema: obj({
      kind: { type: "string", enum: [...KEPT_KINDS], description: KEPT_KINDS.map((k) => `${k} = ${KEPT_IS[k]}`).join("; ") },
      name: { type: "string", maxLength: KEPT_NAME, description: "a few words it is known by; for a word, the word itself" },
      words: { type: "string", maxLength: KEPT_WORDS, description: "what to keep, whole and short, in the language of the person; left out to forget" },
      old: { type: "string", maxLength: KEPT_NAME, description: "the name, as it is kept, of what this takes the place of" }, forget: { type: "boolean" },
    }, ["kind", "name"]),
  },
  {
    name: "hand_over",
    description: "Puts a thing of the app itself under your answer, in the chat: papers = the kept photos of the daily papers (of a day, a shift, a machine, a stage or a line, or those an order was written on); order_picture = a clean picture of one order or model to send on; report = the Excel file of a report. You do not see what is in it. It answers what was found and what was not kept.",
    input_schema: obj({
      what: { type: "string", enum: ["papers", "order_picture", "report", "kept"] },
      day: str("year-month-day, or the symbol of a day; the last recorded day when left out"), shift: { type: "string", enum: ["full", "day", "night"] }, line: { type: "string", enum: ["TR", "LV", "MB"] },
      machine: str("papers: the machine as the app writes it"), stage: str("papers: the stage"), order: str("papers or order_picture: the symbol of an order or a model"),
      report: str("report: its name; leave it out to be told the names"), from: str("report over a period: year-month-day"), to: str("year-month-day"),
    }, ["what"]),
  },
  {
    name: "card_pieces",
    description: "What the card that opens over each kind of thing holds now, and every piece it can hold: read it before prepare_card_pieces.",
    input_schema: obj({}),
  },
  ...APP_TOOLS,
  ...CHANGES.map(({ name, description, input_schema }) => ({ name, description, input_schema })),
];
