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
export const AI_DOMAINS = ["core", "planning", "floor", "material", "reports", "automation", "admin"] as const;
export type AiDomain = (typeof AI_DOMAINS)[number];

/** The parts that have a guide, and what each guide covers — the words the
 *  system prompt and load_guide's schema give the model to pick one. */
export const AI_GUIDE_TOPICS: Readonly<Record<Exclude<AiDomain, "core">, string>> = {
  planning:
    "the monthly Plan Tracker's summary, orders, KPIs and efficiency, the planning method (dispatch rules, load, input/output, the constraint, release, exceptions), the start-, end-of-day and weekly reviews, the what-ifs and the run order",
  floor:
    "the Floor's worklists and where each stage is recorded, the Daily log, machine stops, the data guard, machines, machine rules and putting lines on them, Fabrication's sheet jobs, shifts and workers",
  material:
    "steel and the nesting (MATERIAL) sheet, its history, an MO's material, the close-out log (kept by hand), physical stock, consumables",
  reports:
    "Excel files, PDFs and printing, report packs, saved reports and formats, filling a form of the person's own, big attached sheets, imports, dashboards' layout, background jobs",
  automation: "automations, automation ideas, tasks, messages and chat groups, the assistant's own tables (stores)",
  admin: "users and permissions, password resets, standard times and plant settings, the holidays calendar, the assistant's own settings and quality checks, the playbook",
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
