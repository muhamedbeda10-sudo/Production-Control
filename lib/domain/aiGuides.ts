// The assistant's guides: the detailed rules of each part of the app, kept
// apart from its system prompt (lib/server/ai/guides/). The system prompt
// holds what every question needs; a guide comes into the chat when a question
// works in its part — the model asks for it (load_guide), or it comes back
// with the first result of that part's tools — and stays for the whole chat.
//
// The same split holds for the database: the system prompt carries an index
// of the tables and their columns; a table's full definition, with the
// comments that carry the plant's rules, comes with describe_tables or with
// the first query that reads it.

/** The parts of the app the assistant's tools are grouped in. "core" tools
 *  are always at hand and have no guide of their own. */
export const AI_DOMAINS = ["core", "planning", "planner", "floor", "records"] as const;
export type AiDomain = (typeof AI_DOMAINS)[number];

/** The parts that have a guide, and what each guide covers — the words the
 *  system prompt and load_guide's schema give the model to pick one. */
export const AI_GUIDE_TOPICS: Readonly<Record<Exclude<AiDomain, "core">, string>> = {
  planning:
    "plant capacity (each stage's day, the bottleneck, loading orders and what-if orders over days), the monthly Plan Tracker's summary, orders, KPIs, the planning method (dispatch rules, load, input/output, the constraint, release, exceptions), the start-, end-of-day and weekly reviews",
  planner:
    "the cutting planner: its plan methods and its one way to nest, comparing the plan methods on the week's demand and picking the best, a week plan and one day of it, what-ifs (urgent order, machine down, material shortage), built plans, their capacity, nesting and actual cuts, the backlog",
  floor:
    "production (what was made per day, shift, machine and department, done against the plans, the delayed MOs), where each stage is recorded (Record papers), machine stops, shifts and attendance, workers, the Closing page (what waits to be closed on the ERP, kept by hand)",
  records:
    "changing the app's data for the person: recording production and attendance they type, fixing, voiding or putting back recorded rows (the Log), a BoM's parts (its cut parts read off drawings, a PDF or a workbook sent with the question and saved on one card; the parts maps, seeded from the library or line by line) and the Planning library's tables (cut parts, models, gaps, cut times, laser parameters, fin rates)",
};

export type AiGuideName = keyof typeof AI_GUIDE_TOPICS;
export const AI_GUIDE_NAMES = Object.keys(AI_GUIDE_TOPICS) as AiGuideName[];

export function isGuideName(v: unknown): v is AiGuideName {
  return typeof v === "string" && (AI_GUIDE_NAMES as string[]).includes(v);
}

/** A guide as it goes into the chat — the tag is how the chat's later
 *  requests know it is already there. */
export function guideBlock(name: AiGuideName, text: string): string {
  return `<guide name="${name}">\n${text.trim()}\n</guide>`;
}

/** A table's definition as it goes into the chat, tagged the same way. */
export function tableBlock(name: string, text: string): string {
  return `<table_definition name="${name}">\n${text.trim()}\n</table_definition>`;
}

/** The guides already in these texts (what the app sent back to the model). */
export function guidesIn(texts: readonly string[]): Set<AiGuideName> {
  const out = new Set<AiGuideName>();
  for (const t of texts) for (const m of t.matchAll(/<guide name="(\w+)">/g)) if (isGuideName(m[1])) out.add(m[1]);
  return out;
}

/** The tables whose definitions are already in these texts. */
export function tablesIn(texts: readonly string[]): Set<string> {
  const out = new Set<string>();
  for (const t of texts) for (const m of t.matchAll(/<table_definition name="(\w+)">/g)) out.add(m[1]);
  return out;
}

/** The known tables a query names — always double-quoted, as the rules ask —
 *  in the order it names them, once each. */
export function tablesInSql(sql: string, known: ReadonlySet<string>): string[] {
  const out: string[] = [];
  for (const m of sql.matchAll(/"(\w+)"/g)) if (known.has(m[1]) && !out.includes(m[1])) out.push(m[1]);
  return out;
}
