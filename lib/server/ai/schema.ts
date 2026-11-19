import "server-only";
import { aiSchemaBlocks, aiSchemaIndex, type AiSchemaBlock } from "@/lib/domain/aiSchema";
import { AI_SCHEMA_TEXT } from "./schemaText.generated";

// The database as the assistant gets it: the index of the tables in its system
// prompt, each table's whole definition when it needs one (describe_tables,
// or with the first query that reads it — lib/server/ai/agent.ts).

const BLOCKS: readonly AiSchemaBlock[] = aiSchemaBlocks(AI_SCHEMA_TEXT);
const BY_NAME = new Map(BLOCKS.map((b) => [b.name, b]));
const BY_LOWER = new Map(BLOCKS.map((b) => [b.name.toLowerCase(), b]));

/** Every table and enum, with what each is and its columns. */
export const AI_SCHEMA_INDEX = aiSchemaIndex(BLOCKS);

/** The tables the assistant may read, by their exact names. */
export const AI_TABLE_NAMES: ReadonlySet<string> = new Set(BLOCKS.filter((b) => b.kind === "model").map((b) => b.name));

/** The exact name of a table or enum, matched without regard to case or quotes. */
export function schemaName(name: string): string | null {
  const n = name.trim().replace(/^"|"$/g, "");
  return (BY_NAME.get(n) ?? BY_LOWER.get(n.toLowerCase()))?.name ?? null;
}

/** The definitions of these tables (exact names), with the enums their
 *  columns are of after them, once each. */
export function schemaDefinitions(names: readonly string[]): { name: string; text: string }[] {
  const out: { name: string; text: string }[] = [];
  const seen = new Set<string>();
  const add = (n: string) => {
    const b = BY_NAME.get(n);
    if (!b || seen.has(n)) return;
    seen.add(n);
    out.push({ name: n, text: b.text });
  };
  for (const n of names) add(n);
  for (const n of names) for (const e of BY_NAME.get(n)?.enums ?? []) add(e);
  return out;
}
