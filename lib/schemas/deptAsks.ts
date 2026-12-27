import { z } from "zod";
import { ASK_ENDS, ASK_STATIONS, WORDS_MAX } from "@/lib/domain/deptAsks";
import { id, isoDay, productLine, typed } from "./common";

// What is asked of a department (#1345). The order, the component and what is left of it are checked against the plan as
// it stands (lib/server/deptAsks.ts).

const mo = typed(80, "order number"), month = typed(20, "plan month");
const by = isoDay("Pick the day it is needed by.");

/** Units of a component at a station of an order. */
export const askUnitsSchema = z.object({
  line: productLine, mo: mo.refine((v) => v !== "", { error: "Name the order." }), month,
  part: typed(20, "component").refine((v) => v !== "", { error: "Pick the component." }),
  station: z.enum(ASK_STATIONS, { error: "Pick the department." }),
  qty: z.coerce.number({ error: "Type how many are needed." }).int({ error: "Type a whole number." }).min(1, { error: "Type how many are needed." }).max(100_000, { error: "That is more than an order holds." }),
  words: typed(WORDS_MAX, "note"), due: by,
  /** The missed request it asks for again: that one is ended by this one. */
  again: id("Pick the request again.").nullish().transform((v) => v ?? null),
});

/** A plain sentence with a day, about an order or for a department, closed by hand. */
export const askWordsSchema = z.object({
  line: productLine, mo, station: z.enum(ASK_STATIONS, { error: "Pick the department." }).nullish().transform((v) => v ?? null),
  words: typed(WORDS_MAX, "request").refine((v) => v !== "", { error: "Write what is needed." }), due: by,
}).refine((a) => a.mo !== "" || a.station !== null, { error: "Name a BoM, an order or a department.", path: ["station"] });

/** Ended by a person: it is done, or not needed any more. */
export const endAskSchema = z.object({
  id: id("Pick the request again."),
  as: z.enum(ASK_ENDS, { error: "Pick how it ends." }).exclude(["again"]),
  reason: typed(200, "reason"),
});

export const askIdSchema = z.object({ id: id("Pick the request again.") });

export type AskUnits = z.output<typeof askUnitsSchema>;
export type AskWords = z.output<typeof askWordsSchema>;
export type EndAsk = z.output<typeof endAskSchema>;
