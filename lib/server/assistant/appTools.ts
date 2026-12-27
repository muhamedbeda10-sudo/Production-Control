import "server-only";
import { APP_CHANGES, APP_READS, inputOf, readSaid } from "@/lib/domain/assistant/appTools";
import { Refused } from "@/lib/domain/assistant/ask";
import { AI_TOOLS, checkToolInput } from "@/lib/server/ai/tools";
import { asWhoAsked, filed, NOT_ALLOWED } from "./cards";
import type { Desk } from "./tools";

// The app's own reads and changes in the assistant's hands (#1384): the ones that lib/domain/assistant/appTools.ts
// names, run as the person who asks and with that person's rights. A change is a card that waits for the press.

const toolOf = (name: string) => AI_TOOLS.find((t) => t.name === name)!;
/** Answers in a shape that is sent back as it came: a macro's steps, a table's look. */
const AS_IT_IS: ReadonlySet<string> = new Set(["get_macros", "get_table_looks"]);

/** How each is filled in, as the API says it. */
export function howTo({ names }: { names: string[] }): string {
  return [...new Set(names)].map((n) => { const t = toolOf(n); return `# ${n}\n${t.description}\nInput: ${JSON.stringify(t.schema)}`; }).join("\n\n");
}

export async function readApp(d: Desk, { read, input }: { read: string; input?: string }): Promise<string> {
  const tool = toolOf(read), checked = checkToolInput(tool, inputOf(input, tool.schema, d.ledger));
  if (!checked.ok) throw new Refused(`${checked.error} how_to says how ${read} is filled in.`);
  if (tool.kind !== "read") throw new Refused(`${read} is a change. Use prepare_change.`);
  const no = "This account may not read this. Say so.", got = await asWhoAsked(d, tool, checked.input as Record<string, unknown>, no);
  if (!got) throw new Refused(no);
  if (!got.ok) throw new Refused(got.text);
  return AS_IT_IS.has(read) ? d.names.hidden(got.text, d.ledger, true).slice(0, 24_000) : readSaid(got.text, APP_READS[read], d.ledger, d.names);
}

export async function prepareChange(d: Desk, { change, input }: { change: string; input: string }): Promise<string> {
  if (!Object.hasOwn(APP_CHANGES, change)) throw new Refused(NOT_ALLOWED);
  const tool = toolOf(change), real = inputOf(input, tool.schema, d.ledger), checked = checkToolInput(tool, real);
  if (!checked.ok) throw new Refused(`${checked.error} how_to says how ${change} is filled in.`);
  return filed(d, tool, checked.input as Record<string, unknown>, `${change} ${JSON.stringify(real)}`);
}
