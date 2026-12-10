import { z } from "zod";
import { lineParam } from "@/lib/domain/lines";
import { BOM_MAX, NOTE_MAX, bomPrepKey, isBomPrepState, type BomPrepState } from "@/lib/domain/bomPrep";

// The Plan Tracker's drawing & nesting mark beside a BOM (app/tracker/prepActions.ts).

const line = z.unknown().transform(lineParam).refine((l) => l !== null, { error: "Pick a line." }).transform((l) => l!);
const bom = z.unknown().transform((b) => (typeof b === "string" ? bomPrepKey(b) : ""))
  .refine((k) => k.length > 0 && k.length <= BOM_MAX, { error: "Pick a BOM." });

export const bomPrepHistorySchema = z.object({ line, bom });

export const bomPrepSchema = z.object({
  line,
  bom,
  state: z.custom<BomPrepState>(isBomPrepState, { error: "Pick what is ready." }),
  dateISO: z.string({ error: "Pick the day it was ready." }),
  note: z.string().max(NOTE_MAX, { error: `Keep the note under ${NOTE_MAX} characters.` }).nullish().transform((n) => n || null),
});
