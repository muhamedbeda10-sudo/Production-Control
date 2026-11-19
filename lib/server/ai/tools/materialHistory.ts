import "server-only";
import { getMaterialImports, getMaterialRevisions } from "@/lib/server/materialHistory";
import { MATERIAL_LINE, hrefWithLine } from "@/lib/domain/lines";
import { hasPerm } from "@/lib/server/auth";
import { MATERIAL_HISTORY_PERM } from "@/lib/domain/permissions";
import type { ReadTool } from "./types";

// MATERIAL's history for the assistant: the uploads of the sheet (who, when,
// what each did) and the line-by-line changes — the same loaders as the tab's
// History, so "who changed this MO's rate, and what did it read before?"
// gets the answer the screen shows.

interface Input {
  q?: string;
  importId?: number;
  limit?: number;
}

export const getMaterialHistoryTool: ReadTool<Input> = {
  kind: "read",
  name: "get_material_history",
  title: "Reading the material history",
  description:
    "MATERIAL's history (Material → History) — the transformers' only; the LV panels consume as their BOM says and keep no material sheet: every upload of the material sheet — when, who uploaded it, the file name, how many lines it added, changed and removed — and the changes themselves, newest first: per line (MO · BOM · part · material · thickness · size) the action (add | update | remove), who, when, and for a change each field's value before → after. " +
    "Only for someone who holds \"Material — history & earlier sheets\". Use it for who changed a figure on the material sheet, what a line read before an upload, or what an upload changed. q searches the line (MO, BOM, part, material) and who; importId narrows to one upload. History starts with the first upload after it was added — earlier changes were not kept.",
  schema: {
    type: "object",
    additionalProperties: false,
    properties: {
      q: { type: "string", minLength: 1, maxLength: 80, description: "Search the changes: an MO, BOM, part code, material, or a person's name." },
      importId: { type: "integer", minimum: 1, description: "Only the changes of this upload (its id from uploads)." },
      limit: { type: "integer", minimum: 1, maximum: 200, description: "How many changes at most (default 50)." },
    },
  },
  tabs: ["material"],
  cacheable: true,
  parse: (raw) => raw as Input,
  status: (i) => `Reading the material history${i?.q ? ` for ${i.q}` : ""}`,
  async run(i, ctx) {
    // the History is a right of its own, ticked per person — the screen's rule
    if (!hasPerm(ctx.user, MATERIAL_HISTORY_PERM)) {
      return { ok: false, text: "This person does not hold \"Material — history & earlier sheets\" — the material history is closed to them. An admin ticks it on Users & Permissions." };
    }
    const line = MATERIAL_LINE;
    const [uploads, changes] = await Promise.all([
      getMaterialImports(line, 20),
      getMaterialRevisions(line, { q: i.q, importId: i.importId, take: i.limit ?? 50 }),
    ]);
    return {
      ok: true,
      text: JSON.stringify({
        line,
        uploads: uploads.map((u) => ({ id: u.id, at: u.at, by: u.by, file: u.fileName, added: u.added, changed: u.updated, unchanged: u.unchanged, removed: u.prune ? u.removed : "not asked to remove", linesInHistory: u.changes })),
        changes: changes.rows.map((r) => ({
          at: r.at, by: r.by, uploadId: r.importId, action: r.action, line: r.label,
          ...(r.changes.length ? { fields: r.changes.map((c) => `${c.label}: ${c.from} → ${c.to}`) } : {}),
          ...(r.figures.length ? { figures: r.figures.map((f) => `${f.label}: ${f.value}`) } : {}),
        })),
        more: changes.more,
        note: "Times are UTC ISO. Each upload's sheet can be downloaded from Material → History.",
      }),
      links: [{ label: "Material", href: hrefWithLine("/material", line) }],
    };
  },
};

export const MATERIAL_HISTORY_TOOLS = [getMaterialHistoryTool] as const;
