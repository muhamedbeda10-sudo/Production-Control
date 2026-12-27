// The changes the assistant may prepare (ADR 0142, the second release): each a tool of its own over one of the app's
// cards (lib/server/ai/tools). It saves nothing: the card stands under the answer and waits for the person's press.

import type { JsonSchema, ObjectSchema } from "@/lib/domain/aiInput";
import type { AiActionStatus } from "@/lib/domain/aiActions";
import { DELAY_REASONS, RECOVERY_MAX } from "@/lib/domain/delayNotes";
import { DOWNTIME_REASONS, MAX_STOP_HOURS, STOP_STEP } from "@/lib/domain/downtime";
import { CARD_KINDS, PIECE_MOST } from "@/lib/domain/cardPieces";
import { KEPT_KINDS, KEPT_NAME, KEPT_WORDS } from "./kept";
import { RECORDS_INPUT, type PaperShown } from "./records";
import { ROSTER_DEPTS, WORK_CENTRES } from "@/lib/domain/shifts";

export interface ChangeDef {
  name: string; /** The app's card it fills in. */ card: string;
  description: string; input_schema: ObjectSchema;
  /** What the button that saves it says. */ save: string;
  /** Fields with a symbol of an order, and those with a day (its symbol or the day itself). */ orders?: readonly string[]; days?: readonly string[];
}

const obj = (properties: Record<string, JsonSchema>, required: string[]): ObjectSchema => ({ type: "object", additionalProperties: false, properties, required });
const DAY = "year-month-day, or the symbol of a day", SHIFT: JsonSchema = { type: "string", enum: ["Day", "Night"] };
const CLOCK: JsonSchema = { type: "string", pattern: "^([01]\\d|2[0-3]):[0-5]\\d$", description: "hours:minutes, only when the person said it" };

export const CHANGES: readonly ChangeDef[] = [
  {
    name: "prepare_delay_reason", card: "propose_delay_note", save: "Save the reason", orders: ["mo"], days: ["expected"],
    description: "Prepares the reason a late order (Delayed) is late, with what is done about it and the day it is expected. A new one stands above the older ones. What is done about it and the day stay as they were unless the person said them.",
    input_schema: obj({
      mo: { type: "string", description: "the order's symbol" }, reason: { type: "string", enum: [...DELAY_REASONS], description: "the one the person's words mean; ask when none does" },
      action: { type: "string", maxLength: RECOVERY_MAX, description: "what is done about it, in the person's own words" }, expected: { type: "string", description: DAY },
    }, ["mo", "reason"]),
  },
  {
    name: "prepare_no_production", card: "propose_no_production", save: "Save it", days: ["day"],
    description: "Prepares the mark that a department made nothing in a shift, so that its paper is not asked for; on = false takes the mark off.",
    input_schema: obj({ day: { type: "string", description: DAY }, shift: SHIFT, dept: { type: "string", maxLength: 120, description: "the department as a set writes it" }, on: { type: "boolean" } }, ["day", "shift", "dept", "on"]),
  },
  {
    name: "prepare_machine_stop", card: "propose_machine_stop", save: "Record the stop", days: ["day", "end_day"],
    description: "Prepares a machine's stop. With clock times: start, and end unless it still stands. Without them: hours and shift, and never a time of your own.",
    input_schema: obj({
      day: { type: "string", description: DAY }, machine: { type: "string", maxLength: 120, description: "its name as find gives it" },
      dept: { type: "string", enum: [...ROSTER_DEPTS], description: "only for equipment that is no machine of the app" },
      centre: { type: "string", enum: [...WORK_CENTRES], description: "only for such equipment in Cut" },
      start: CLOCK, end: CLOCK, end_day: { type: "string", description: `${DAY}; only when it ended on a later day` },
      hours: { type: "number", minimum: STOP_STEP, maximum: MAX_STOP_HOURS }, shift: SHIFT,
      reason_code: { type: "string", enum: DOWNTIME_REASONS.map((r) => r.code), description: DOWNTIME_REASONS.map((r) => `${r.code} = ${r.label}`).join(", ") },
      note: { type: "string", maxLength: 200, description: "one short line in the person's own words" },
      record_anyway: { type: "boolean", description: "only after the person said that it is another stop than the one recorded" },
    }, ["day", "machine", "reason_code"]),
  },
  {
    name: "prepare_records", card: "propose_record_papers", save: "Record them", days: ["day"],
    description: "Prepares the rows of one paper, or rows the person typed: production, attendance and work on no plan, of one day and one shift. Read paper_guide first. Each paper has its own.",
    input_schema: RECORDS_INPUT,
  },
  {
    name: "prepare_keep", card: "propose_assistant_keep", save: "Keep it",
    description: "Prepares one thing to keep of the person for every later talk, when they say how they want to be answered or treated, teach a way of working, give their own word for a thing, say what they decided, or ask you to remember. The same kind and name puts the new words in the place of the old.",
    input_schema: obj({
      kind: { type: "string", enum: [...KEPT_KINDS], description: "manner = how to answer them; way = a way of working, followed later by its name; word = their own word for a thing; decision = what they decided" },
      name: { type: "string", maxLength: KEPT_NAME, description: "a few words it is known by; for a word, the word itself" }, words: { type: "string", maxLength: KEPT_WORDS, description: "what to keep, whole, in the person's own words" },
    }, ["kind", "name", "words"]),
  },
  {
    name: "prepare_forget", card: "propose_assistant_forget", save: "Remove it",
    description: "Prepares to keep one of those things no more.",
    input_schema: obj({ kind: { type: "string", enum: [...KEPT_KINDS] }, name: { type: "string", maxLength: KEPT_NAME, description: "its name as it is kept" } }, ["kind", "name"]),
  },
  {
    name: "prepare_card_pieces", card: "propose_card_pieces", save: "Change the card",
    description: "Prepares what the card that opens over a kind of thing shows: pieces = the whole list in the order it is drawn, the ones it keeps too; as_it_came = true puts it back as the app came. Read card_pieces first. A piece that is not among those it can hold cannot be shown: say so.",
    input_schema: obj({
      kind: { type: "string", enum: [...CARD_KINDS] },
      pieces: { type: "array", maxItems: 20, items: obj({ id: { type: "string", maxLength: 40 }, most: { type: "integer", minimum: 1, maximum: PIECE_MOST, description: "how many rows or days it draws, where it takes that" } }, ["id"]) },
      as_it_came: { type: "boolean" }, reason: { type: "string", maxLength: 200, description: "why, in a few words" },
    }, ["kind", "reason"]),
  },
];

/** Cards of one answer: more are a list nobody reads before pressing. */
export const CARDS_MOST = 5;

/** A card under an answer, as the panel draws it. */
export interface CardShown { id: number; title: string; changes: { field: string; before?: string; after: string }[]; state: CardState; save: string; error: string; /** The rows of a paper, to be put right in their place. */ paper?: PaperShown }
export type CardState = "waiting" | "busy" | "done" | "discarded" | "failed" | "old";
export const CARD_STATE: Readonly<Record<AiActionStatus, CardState>> = { proposed: "waiting", executing: "busy", executed: "done", rejected: "discarded", failed: "failed", stale: "old", expired: "old", undone: "old" };
/** What became of it, as the model is told with the next question. */
export const CARD_TOLD: Readonly<Record<CardState, string>> = { waiting: "not pressed yet, so not saved", busy: "being saved", done: "saved", discarded: "left by the person, not saved", failed: "not saved, it failed", old: "not saved, it is out of date" };
