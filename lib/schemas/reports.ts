import { z } from "zod";
import { REPORT_KINDS, REPORT_RANGES } from "@/lib/domain/reportCopy";
import { isoDay } from "./common";

// The Reports flow (#784, ADR 0102): the report asked for preview (its kind, day and shift as the Dashboard has them).
// What it covers is checked by the server against the recorded days (lib/server/reportCopies.ts).

export const prepareReportSchema = z.object({
  kind: z.enum(REPORT_KINDS, { error: "Pick the report." }),
  day: z.preprocess((v) => (v == null || v === "" ? null : v), isoDay("Pick the report day.").nullable()),
  shift: z.preprocess((v) => (v == null || v === "" ? null : v), z.string().max(10).nullable()),
  /** The production report's range (#785): the whole month or the day only. */
  range: z.enum(REPORT_RANGES).nullish().transform((v) => v ?? null),
});
