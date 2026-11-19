import "server-only";
import { AI_GUIDE_NAMES, AI_GUIDE_TOPICS, guideBlock, isGuideName, tableBlock, type AiGuideName } from "@/lib/domain/aiGuides";
import { aiClosedTables } from "@/lib/server/aiClosedTables";
import { GUIDES } from "../guides";
import { schemaDefinitions, schemaName } from "../schema";
import type { ReadTool } from "./types";

// What the assistant reads about the app itself, kept out of its system prompt
// until a question needs it: a part's guide (its detailed rules) and a table's
// whole definition (what its columns mean).

const MAX_TABLES = 12;

export const loadGuideTool: ReadTool<{ guides: AiGuideName[] }> = {
  kind: "read",
  name: "load_guide",
  title: "Reading the rules",
  loaded: true,
  cacheable: true,
  description: `Read the detailed rules of a part of the app before you work in it — one or more guides in one call, in the same turn as your first reads there. ${AI_GUIDE_NAMES.map((n) => `${n}: ${AI_GUIDE_TOPICS[n]}`).join(". ")}. A guide read once holds for the whole chat.`,
  schema: {
    type: "object",
    properties: {
      guides: {
        type: "array", minItems: 1, maxItems: AI_GUIDE_NAMES.length,
        items: { type: "string", enum: AI_GUIDE_NAMES },
        description: "The guides to read.",
      },
    },
    required: ["guides"],
    additionalProperties: false,
  },
  parse(raw) {
    const names = [...new Set(raw.guides as unknown[])];
    return names.every(isGuideName) ? { guides: names } : "guides: unknown guide.";
  },
  async run(i) {
    return { ok: true, text: i.guides.map((n) => guideBlock(n, GUIDES[n])).join("\n\n") };
  },
};

export const describeTablesTool: ReadTool<{ tables: string[] }> = {
  kind: "read",
  name: "describe_tables",
  title: "Reading the tables' definitions",
  loaded: true,
  cacheable: true,
  description: `The whole definition of database tables — every column with its type and the comments that say what it means and the plant's rules about it, and the enums its columns are of. Up to ${MAX_TABLES} tables in one call, by the names in the database index. Read it before you rely on a column whose name does not say plainly what it holds, and before you count, sum or filter on a status, a kind or a flag.`,
  schema: {
    type: "object",
    properties: {
      tables: {
        type: "array", minItems: 1, maxItems: MAX_TABLES,
        items: { type: "string", minLength: 1, maxLength: 80 },
        description: "Table names as the database index gives them (\"MasterOrder\", \"HandoverEntry\").",
      },
    },
    required: ["tables"],
    additionalProperties: false,
  },
  async run(i, ctx) {
    const closed = new Set(aiClosedTables(ctx.user, ctx.hidden));
    const found: string[] = [];
    const unknown: string[] = [];
    const shut: string[] = [];
    for (const t of i.tables) {
      const n = schemaName(t);
      if (!n) unknown.push(t);
      else if (closed.has(n)) shut.push(n);
      else if (!found.includes(n)) found.push(n);
    }
    const parts = schemaDefinitions(found).map((d) => tableBlock(d.name, d.text));
    if (shut.length) parts.push(`Not opened for this person (a screen or a right they do not have): ${shut.map((n) => `"${n}"`).join(", ")}.`);
    if (unknown.length) parts.push(`No table of that name: ${unknown.map((n) => `"${n}"`).join(", ")} — the database index lists every table there is.`);
    return { ok: found.length > 0, text: parts.join("\n\n") };
  },
};

export const GUIDE_TOOLS = [loadGuideTool, describeTablesTool] as const;
