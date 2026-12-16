import { z } from "zod";
import { PRODUCT_LINES } from "@/lib/domain/lines";
import { REQUEST_KIND_IDS, REQUEST_PRIORITY_IDS, REQUEST_STATUS_IDS } from "@/lib/domain/requests";
import { isoDay, optionalId, text, typed } from "./common";

// A request (#998): made or changed whole, on the Requests screen and by the API's card propose_request
// (lib/server/requests.ts saves it). A field the screen does not send (the email's words, the prepared reply) stays as kept.

export const REQUEST_MAX = { from: 120, subject: 300, ask: 4000, answer: 8000, reply: 8000, source: 20000, refs: 60, ref: 80 } as const;

const required = (max: number, what: string) => text(max, `The ${what} is longer than ${max} characters.`).refine((s) => s !== "", { error: `Give the ${what}.` });

export const requestSchema = z.object({
  id: optionalId,
  received: isoDay("Give the day it came in."),
  fromName: required(REQUEST_MAX.from, "name of who asked"),
  subject: required(REQUEST_MAX.subject, "subject"),
  ask: typed(REQUEST_MAX.ask, "request"),
  kind: z.enum(REQUEST_KIND_IDS, { error: "Pick the kind of request." }),
  priority: z.enum(REQUEST_PRIORITY_IDS, { error: "Pick the priority." }),
  status: z.enum(REQUEST_STATUS_IDS, { error: "Pick the status." }),
  due: z.preprocess((v) => (v == null || v === "" ? null : v), isoDay("The due day is not a date.").nullable()),
  lines: z.array(z.enum(PRODUCT_LINES), { error: "Pick the lines." }).max(3),
  refs: z.array(text(REQUEST_MAX.ref, `A number is longer than ${REQUEST_MAX.ref} characters.`), { error: "Give the numbers." })
    .max(REQUEST_MAX.refs, { error: `At most ${REQUEST_MAX.refs} numbers.` }),
  answer: typed(REQUEST_MAX.answer, "answer"),
  /** The reply Claude prepared (the API's card only): left out, kept as it is. */
  reply: typed(REQUEST_MAX.reply, "reply").optional(),
  /** The email's words: left out, kept as they are. */
  sourceText: typed(REQUEST_MAX.source, "email's text").optional(),
});
export type RequestInput = z.output<typeof requestSchema>;
