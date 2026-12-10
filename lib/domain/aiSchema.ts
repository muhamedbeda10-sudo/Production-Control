import { AI_PRIVATE_TABLES, AI_TABLE_VIEWS, AI_USER_COLUMNS } from "./ai";

// The database as the assistant is told about it: prisma/schema.prisma with
// its comments — they say what every table and column MEANS on the floor —
// less what it cannot read: the private tables go (with the comment above
// each), a table read through a view is named as its view, the accounts keep
// only who they are, and the generator and datasource blocks are not about the
// data at all.

const PRIVATE = new Set<string>(AI_PRIVATE_TABLES);
const USER_COLS = new Set<string>(AI_USER_COLUMNS);
/** A field typed as a table read through its view (a relation such as `rows TrackRow[]`): named as the view too. */
const VIEWED_TYPE = new RegExp(`(?<=^\\s*\\w+\\s+)(${Object.keys(AI_TABLE_VIEWS).join("|")})(?=[[?\\s]|$)`);

/** The old app's tables (Beda 09-12: the app is the system, its numbers the tracking engine's): still readable, but
 *  no longer where orders, production or attendance live — each is told so first, the line its index entry shows. */
const RETIRED_NOTE = "RETIRED (09 Dec 2026): the old app's table, kept for history — not the source any more.";
const PRODUCTION = 'Production is recorded with Read papers into the engine ("TrackRow"): read it with get_production_report.';
const WORKLISTS = "The worklists left the app with the Floor pages (D213).";
const ATTENDANCE = "Attendance is the engine's count (Read papers, or typed on Shifts): read it with get_shift_day.";
export const AI_RETIRED_TABLES: Readonly<Record<string, string>> = {
  MasterOrder: "The orders are the tracking engine's plans (get_orders, get_tracker_summary).",
  HandoverEntry: PRODUCTION, PartRecord: PRODUCTION, ProductionLogLine: PRODUCTION,
  ReturnEntry: "The Floor's returns left the app with the Floor pages (D213).",
  QueueNote: WORKLISTS, WorklistPush: WORKLISTS, WorklistLineHide: WORKLISTS, WorklistDateOverride: WORKLISTS, WorklistMachine: WORKLISTS, RunOrderEntry: WORKLISTS,
  FloorReminder: "The Floor's reminders left the app with the Floor pages (D213).",
  FloorLayout: "The 3D Floor left the app (D213).",
  DeptDayHours: ATTENDANCE, ShiftEntry: ATTENDANCE,
};

export function aiSchemaText(src: string): string {
  const lines = src.replace(/\r\n/g, "\n").split("\n");
  const out: string[] = [];
  let block: { name: string; drop: boolean; user: boolean } | null = null;
  for (const line of lines) {
    if (block) {
      const end = /^\s*}\s*$/.test(line);
      if (!block.drop) {
        if (end || !block.user) out.push(line.replace(VIEWED_TYPE, (_, t: string) => AI_TABLE_VIEWS[t].view));
        else {
          // the accounts: only their id, name and active — no relations, no
          // password, no permissions
          const field = /^\s*(\w+)\s/.exec(line)?.[1];
          if (field && USER_COLS.has(field)) out.push(line.replace(/\s*\/\/.*$/, ""));
        }
      }
      if (end) block = null;
      continue;
    }
    const open = /^(model|enum|generator|datasource)\s+(\w+)\s*{/.exec(line);
    if (open) {
      const drop = open[1] === "generator" || open[1] === "datasource" || PRIVATE.has(open[2]);
      // the comment that introduces a dropped block goes with it
      if (drop) while (out.length > 0 && /^\s*\/\//.test(out[out.length - 1])) out.pop();
      const retired = open[1] === "model" ? AI_RETIRED_TABLES[open[2]] : undefined;
      const viewed = open[1] === "model" ? AI_TABLE_VIEWS[open[2]] : undefined;
      const note = viewed?.note ?? (retired ? `${RETIRED_NOTE} ${retired}` : undefined);
      if (!drop && note) {
        // above the table's own comment, so it is the first thing read of it (and the table's summary in the index)
        let at = out.length;
        while (at > 0 && /^\s*\/\//.test(out[at - 1])) at--;
        out.splice(at, 0, `// ${note}`);
      }
      if (viewed) out.push(line.replace(open[2], viewed.view));
      else if (!drop) out.push(line);
      block = { name: open[2], drop, user: open[1] === "model" && open[2] === "User" };
      continue;
    }
    out.push(line);
  }
  return out.join("\n").replace(/\n{3,}/g, "\n\n").trim() + "\n";
}

/** One table (or enum) of the assistant's schema: its definition with every
 *  comment between it and the block before — what its columns mean and the
 *  plant's rules about them. */
export interface AiSchemaBlock {
  kind: "model" | "enum";
  name: string;
  text: string;
  /** The first line of the comment right above it — the table in a few words. */
  summary: string;
  /** Its columns and their types (no relation fields); an enum's values. */
  columns: string[];
  /** The enums its columns are of. */
  enums: string[];
}

const SCALARS = new Set(["String", "Int", "Float", "Boolean", "DateTime", "Json", "Decimal", "BigInt", "Bytes"]);

/** The assistant's schema (aiSchemaText's) split into its tables and enums. */
export function aiSchemaBlocks(text: string): AiSchemaBlock[] {
  const raw: { kind: "model" | "enum"; name: string; lead: string[]; body: string[] }[] = [];
  let lead: string[] = [];
  let cur: (typeof raw)[number] | null = null;
  for (const line of text.split("\n")) {
    if (cur) {
      cur.body.push(line);
      if (/^\s*}\s*$/.test(line)) cur = null;
      continue;
    }
    const open = /^(model|enum)\s+(\w+)\s*{/.exec(line);
    if (open) {
      cur = { kind: open[1] as "model" | "enum", name: open[2], lead, body: [line] };
      raw.push(cur);
      lead = [];
      continue;
    }
    lead.push(line);
  }
  const enumNames = new Set(raw.filter((b) => b.kind === "enum").map((b) => b.name));
  return raw.map((b) => {
    const comments = b.lead.join("\n").trim();
    // the comment right above the block, with no blank line between — not a
    // section header, nor a comment left above it for something else
    const attached = /^\s*\/\//.test(b.lead[b.lead.length - 1] ?? "");
    const own = attached ? (comments.split(/\n\s*\n/).pop() ?? "") : "";
    const summary = (own.split("\n").map((l) => l.replace(/^\s*\/\/+\s*/, "").trim()).find((l) => l && !/^-{2,}/.test(l)) ?? "");
    const fields = b.body.slice(1, -1).map((l) => l.replace(/\/\/.*$/, "").trim()).filter((l) => l && !l.startsWith("@@"));
    const columns: string[] = [];
    const enums: string[] = [];
    for (const f of fields) {
      const [name, type] = f.split(/\s+/);
      if (b.kind === "enum") { columns.push(name); continue; }
      if (!type) continue;
      const base = type.replace(/[?[\]]/g, "");
      if (SCALARS.has(base)) columns.push(`${name} ${type}`);
      else if (enumNames.has(base)) {
        columns.push(`${name} ${type}`);
        if (!enums.includes(base)) enums.push(base);
      }
    }
    return { kind: b.kind, name: b.name, text: `${comments ? `${comments}\n` : ""}${b.body.join("\n")}`, summary, columns, enums };
  });
}

/** The index of the tables the system prompt carries: each table's name, what
 *  it is in a few words and its columns with their types — enough to write a
 *  query; the comments that say what the columns mean come with the table's
 *  definition (aiSchemaBlocks). */
export function aiSchemaIndex(blocks: readonly AiSchemaBlock[]): string {
  return blocks
    .map((b) => {
      const about = b.summary ? ` — ${b.summary.length > 140 ? `${b.summary.slice(0, 139)}…` : b.summary}` : "";
      return b.kind === "enum" ? `enum ${b.name}: ${b.columns.join(" | ")}` : `${b.name}${about}\n  ${b.columns.join(", ")}`;
    })
    .join("\n");
}
