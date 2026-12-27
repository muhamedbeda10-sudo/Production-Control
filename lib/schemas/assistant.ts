import { z } from "zod";
import { QUESTION_MOST, TITLE_MOST } from "@/lib/domain/assistant/answer";
import { MONTH_CEILING } from "@/lib/domain/assistant/money";
import { id, optionalId, text } from "./common";

const GONE = "This conversation is not there any more.";

/** A question: into the talk it is asked in, or a new one. `more` = the rest of the last answer. */
export const askSchema = z.object({
  talk: optionalId,
  question: text(QUESTION_MOST, `A question has ${QUESTION_MOST} letters at most.`).refine((s) => /[\p{L}\p{N}]/u.test(s), { error: "Write a question first." }),
  more: z.boolean().default(false),
  // the page it is asked on, with the rows picked there (placeSaid)
  place: text(4000),
});

export const askIdSchema = z.object({ id: id("This question is not there any more.") });

/** One thing of a talk at a time. */
export const talkSchema = z.object({
  id: id(GONE),
  title: text(TITLE_MOST, `A name has ${TITLE_MOST} letters at most.`).refine((s) => !!s, { error: "Write a name first." }).optional(),
  pinned: z.boolean().optional(),
  remove: z.literal(true).optional(),
}).refine((x) => [x.title, x.pinned, x.remove].filter((v) => v !== undefined).length === 1);

const MONEY = `The limit is between 0 and ${MONTH_CEILING} dollars a month.`;
export const limitSchema = z.object({ most: z.coerce.number({ error: MONEY }).min(0, { error: MONEY }).max(MONTH_CEILING, { error: MONEY }).transform((n) => Math.round(n * 100) / 100) });
