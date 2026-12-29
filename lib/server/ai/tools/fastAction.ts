import "server-only";
import { FAST_FIELD_IDS, FAST_FIELDS, FAST_ROWS, type FastField } from "@/lib/domain/fastAction";
import { formatDate } from "@/lib/domain/format";
import { fastCellsSchema } from "@/lib/schemas/fastAction";
import { refusalOf } from "@/lib/server/errors";
import { reviewFastAction, saveFastAction, type FastChange } from "@/lib/server/fastAction";
import { proposeTool } from "../actions";
import type { ActionDef } from "./types";

// Typing on the Fast Action Meeting sheet (#1443): the same review and the same write as the report's own form. The sheet
// itself is read as the report source fastAction.

interface FastIn { day: string; cells: { row: string; field: FastField; value: string | null }[] }
const said = (v: string) => v || "(empty)";

const fastCard: ActionDef<FastIn> = {
  name: "propose_fast_action", title: "Type on the Fast Action Meeting sheet", access: "report.fastAction", screens: ["/reports"],
  description: "PROPOSE typing cells of the daily Fast Action Meeting sheet of a recorded day (read it first: run_report or the source fastAction, its column row is the row's id): a figure the app does not count (the transformers' cutting, row tx-laser) or one to put right, its note, a target of the sheet, or a remark (production / plan, action, material shortage, maintenance, quality). actual, kva and note are of that day only; target and the remarks stay for the days after until they are changed or emptied (\"\"). value null = back to what the app has. It changes nothing by itself: it shows the person an approval card with each cell before and after.",
  schema: { type: "object", additionalProperties: false, required: ["day", "cells"], properties: {
    day: { type: "string", format: "date", description: "The day of the sheet, YYYY-MM-DD." },
    cells: { type: "array", minItems: 1, maxItems: 60, items: { type: "object", additionalProperties: false, required: ["row", "field", "value"], properties: {
      row: { type: "string", enum: FAST_ROWS.map((r) => r.id), description: `The row: ${FAST_ROWS.map((r) => `${r.id} = ${r.work}, ${r.name}`).join("; ")}.` },
      field: { type: "string", enum: [...FAST_FIELD_IDS], description: `The column: ${FAST_FIELD_IDS.map((f) => `${f} = ${FAST_FIELDS[f]}`).join("; ")}.` },
      value: { type: ["string", "null"], maxLength: 200, description: "What to write: a number or a dash in target, actual and kva, words in the others, \"\" = empty, null = back to the app's own." },
    } } },
  } },
  parse(raw) {
    const r = fastCellsSchema.safeParse(raw);
    return r.success ? { day: r.data.day, cells: r.data.cells.map(({ row, field, value }) => ({ row, field, value })) } : r.error.issues[0]?.message ?? "Check the cells.";
  },
  async prepare(i) {
    let moved: FastChange[] = [];
    const refused = await refusalOf(async () => { moved = await reviewFastAction(i); });
    if (refused) return refused;
    if (!moved.length) return "The sheet says that already: nothing to change.";
    const stays = moved.some((c) => c.field !== "actual" && c.field !== "kva" && c.field !== "note");
    return {
      title: `Fast Action Meeting, ${formatDate(i.day)}: ${moved.length === 1 ? moved[0].label : `${moved.length} cells`}`.slice(0, 120),
      summary: `Written on the report's sheet and its Excel file.${stays ? " A target or a remark stays for the days after until it is changed." : ""} Kept in Change history.`,
      changes: moved.map((c) => ({ label: c.label, before: said(c.before), after: said(c.after) })), risk: "low", snapshot: { was: Object.fromEntries(moved.map((c) => [`${c.row}|${c.field}`, c.before])) },
    };
  },
  async execute(i, by, snapshot) {
    // each cell against what the card showed, under the save's own lock: one changed since is refused, not overwritten
    const was = snapshot.was as Record<string, string>;
    const n = await saveFastAction({ day: i.day, cells: i.cells.map((c) => ({ ...c, was: was[`${c.row}|${c.field}`] })) }, by.name);
    return `${n} ${n === 1 ? "cell" : "cells"} of the Fast Action Meeting sheet of ${formatDate(i.day)} written, by ${by.name} through the API.`;
  },
};

export const FAST_ACTION_TOOLS = [proposeTool(fastCard)] as const;
