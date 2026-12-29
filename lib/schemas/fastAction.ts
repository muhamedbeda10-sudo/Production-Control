import { z } from "zod";
import { cleanCell, FAST_FIELD_IDS, FAST_FIELDS, FAST_ROWS, isFigure } from "@/lib/domain/fastAction";
import { isoDay } from "./common";

// What is typed on the Fast Action Meeting sheet (#1443): cells of its rows on one day. `value` null = back to what the app has.

const cell = z.object({
  row: z.enum(FAST_ROWS.map((r) => r.id) as [string, ...string[]], { error: "Pick a row of the sheet." }),
  field: z.enum(FAST_FIELD_IDS as [keyof typeof FAST_FIELDS, ...(keyof typeof FAST_FIELDS)[]], { error: "Pick a column of the sheet." }),
  value: z.string().max(400).nullable(),
  /** What stood in the cell when it was typed over: a cell changed meanwhile is asked about, not overwritten. */
  was: z.string().max(400).optional(),
}).transform((c, ctx) => {
  if (c.value === null) return { ...c, value: null };
  const value = cleanCell(c.field, c.value);
  if (value === null) { ctx.addIssue({ code: "custom", path: ["value"], message: isFigure(c.field) ? `Type a number or a dash in ${FAST_FIELDS[c.field]}.` : `${FAST_FIELDS[c.field]} is longer than 200 characters.` }); return z.NEVER; }
  return { ...c, value };
});

export const fastCellsSchema = z.object({
  day: isoDay("Pick the day of the sheet."),
  cells: z.array(cell).min(1, { error: "Nothing was changed." }).max(FAST_ROWS.length * FAST_FIELD_IDS.length)
    .refine((cs) => new Set(cs.map((c) => `${c.row}|${c.field}`)).size === cs.length, { error: "A cell is named twice." }),
});
export type FastCellsIn = z.output<typeof fastCellsSchema>;
