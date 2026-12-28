import { z } from "zod";
import { QUESTION_MOST, TITLE_MOST } from "@/lib/domain/assistant/answer";
import { KEPT_KINDS, keptOf } from "@/lib/domain/assistant/kept";
import { FILES_MOST, ROW_KINDS } from "@/lib/domain/assistant/records";
import { MONTH_CEILING } from "@/lib/domain/assistant/money";
import { id, optionalId, text } from "./common";

const PLACE_MOST = 2000;
const GONE = "This conversation is not there any more.";

/** A question: into the talk it is asked in, or a new one. `more` = the rest of the last answer. */
export const askSchema = z.object({
  talk: optionalId,
  question: text(QUESTION_MOST, `A question has ${QUESTION_MOST} letters at most.`).refine((s) => /[\p{L}\p{N}]/u.test(s), { error: "Write a question first." }),
  more: z.boolean().default(false),
  // the page it is asked on; a longer address is cut between two of its words, never inside one
  place: z.string().transform((s) => (s.trim().length <= PLACE_MOST ? s.trim() : s.trim().slice(0, PLACE_MOST).replace(/[?&][^?&]*$/, ""))),
  // the rows picked on it, each in the page's words
  picked: z.array(z.string().max(500)).max(2000).default([]),
  // the photos and PDFs sent with it, kept before it (POST /api/assistant)
  files: z.array(z.number().int().positive()).max(FILES_MOST, { error: `At most ${FILES_MOST} files go with one question.` }).default([]),
  // a question asked before: it goes with the page and the rows it had then
  again: optionalId,
  // how many there are: a long list hands over only the ones that were in view
  pickedOf: z.number().int().min(0).max(100_000).default(0),
});

export const askIdSchema = z.object({ id: id("This question is not there any more.") });

/** One thing it remembered under an answer, taken back: its place there. */
export const notedSchema = z.object({ id: id("This question is not there any more."), at: z.number().int().min(0).max(20) });

/** The press on a change it prepared: saved, or left. */
export const cardSchema = z.object({ id: id("This change is not there any more."), save: z.boolean() });

/** A row of a paper on a card, put right, taken out or put back; none: the card is looked at again. */
export const mendSchema = z.object({
  id: id("This change is not there any more."), /** Every row of it is recorded, the ones held back too. */ yes: z.boolean().default(false),
  edit: z.object({ kind: z.enum(ROW_KINDS), at: z.number().int().min(0).max(100), cells: z.record(z.string().max(20), z.string().max(300)).nullable(), back: z.boolean().optional() }).nullable(),
});

/** One thing of a talk at a time. */
export const talkSchema = z.object({
  id: id(GONE),
  title: text(TITLE_MOST, `A name has ${TITLE_MOST} letters at most.`).refine((s) => !!s, { error: "Write a name first." }).optional(),
  pinned: z.boolean().optional(),
  remove: z.literal(true).optional(),
}).refine((x) => [x.title, x.pinned, x.remove].filter((v) => v !== undefined).length === 1);

const MONEY = `The limit is between 0 and ${MONTH_CEILING} dollars a month.`;
export const limitSchema = z.object({ most: z.coerce.number({ error: MONEY }).min(0, { error: MONEY }).max(MONTH_CEILING, { error: MONEY }).transform((n) => Math.round(n * 100) / 100) });

/** One thing to keep of the person (#1384); with an `id` it takes the place of that one. */
export const keepSchema = z.object({ id: optionalId, kind: z.enum(KEPT_KINDS, { error: "Say what it is." }), name: z.string().max(200), words: z.string().max(2000) }).transform((x, ctx) => {
  const k = keptOf(x);
  if (typeof k === "string") { ctx.addIssue({ code: "custom", message: k }); return z.NEVER; }
  return { id: x.id, kept: k };
});

/** A phone that said yes to notices (#1429): what its browser gave. Where it may point is lib/domain/notices.ts. */
const endpoint = z.string().max(1000);
const URL64 = /^[A-Za-z0-9_-]+={0,2}$/;
export const phoneSchema = z.object({ endpoint, p256dh: z.string().max(200).regex(URL64), auth: z.string().max(100).regex(URL64), first: z.boolean() });
export const phoneGoneSchema = z.object({ endpoint });
