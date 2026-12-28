import "server-only";
import { isFull, KEPT_KINDS, KEPT_MOST, KEPT_NAME, KEPT_WORD, KEPT_WORDS, keptOf, type KeptIn, type KeptKind } from "@/lib/domain/assistant/kept";
import { forget, keep, keptNamed, keptOfUser } from "@/lib/server/assistant/kept";
import { UserError } from "@/lib/server/errors";
import { proposeTool } from "../actions";
import { guarded, json } from "./result";
import type { ActionDef, ReadTool } from "./types";

// What the assistant keeps of the person (#1384): how to answer them, their ways of working, their own words, what they
// decided. Read whole, changed on a card; the assistant beside the pages uses the same two cards.

export const getAssistantKept: ReadTool<Record<string, never>> = {
  kind: "read", name: "get_assistant_kept", title: "Reading what is kept", access: "assistant.use",
  description: "What the app's assistant keeps of this account and is told in every talk: how to answer (manner), named ways of working (way), the person's own words for things (word), what they decided (decision), what it noticed of them by itself (habit) what they follow now (follow) and what was read wrong on their papers (paper: the name says how it was read and where, the words what it is), each with its name, words and the day it was last said.",
  schema: { type: "object", additionalProperties: false, properties: {} },
  run: guarded(async (_i, { user }) => json(await keptOfUser(user.id)), "read what the assistant keeps"),
};

const KIND = { type: "string", enum: [...KEPT_KINDS], description: "manner = how to answer them; way = a way of working, followed when they say its name; word = their own word for a thing; decision = what they decided, to be reminded of; habit = what they come back to or put right; follow = what they are after now; paper = a code on their papers that is easy to read wrong" } as const;
const NAME = { type: "string", minLength: 1, maxLength: KEPT_NAME, description: "A few words it is known by; for a word, the word itself." } as const;

const keepCard: ActionDef<KeptIn> = {
  name: "propose_assistant_keep", title: "Keep it for every talk", access: "assistant.use", screens: [],
  description: `PROPOSE one thing (an approval card) the app's assistant keeps of this account and is told in every talk (at most ${KEPT_MOST}). The same kind and name puts the new words in the place of the old ones. It never changes a rule, a right, a target or a calculation of the app.`,
  schema: { type: "object", additionalProperties: false, required: ["kind", "name", "words"], properties: { kind: KIND, name: NAME, words: { type: "string", minLength: 1, maxLength: KEPT_WORDS, description: "What to keep, whole, as the person said it." } } },
  parse: (raw) => keptOf(raw),
  async prepare(i, { user }) {
    const all = await keptOfUser(user.id), was = keptNamed(all, i.kind, i.name);
    if (was && was.words === i.words) return `"${was.name}" is kept with these words already: nothing to change.`;
    if (!was && isFull(all, i.kind)) return `${KEPT_MOST} things are kept already: one has to be removed first.`;
    return {
      title: `${was ? "Change" : "Keep"} "${was?.name ?? i.name}"`, summary: "The assistant is told it in every talk.",
      changes: [{ label: KEPT_WORD[i.kind], ...(was && { before: was.words }), after: i.words }], risk: "low", snapshot: { was: was?.words ?? null },
    };
  },
  async execute(i, by, snapshot) {
    if ((keptNamed(await keptOfUser(by.id), i.kind, i.name)?.words ?? null) !== snapshot.was) throw new UserError(`"${i.name}" changed since this was made: ask for it again.`, "stale");
    await keep(by.id, i);
    return `"${i.name}" is kept.`;
  },
};

const forgetCard: ActionDef<{ kind: KeptKind; name: string }> = {
  name: "propose_assistant_forget", title: "Keep it no more", access: "assistant.use", screens: [],
  description: "PROPOSE (an approval card) to remove one thing the app's assistant keeps of this account (get_assistant_kept). What it said stays in Change history.",
  schema: { type: "object", additionalProperties: false, required: ["kind", "name"], properties: { kind: KIND, name: NAME } },
  async prepare(i, { user }) {
    const was = keptNamed(await keptOfUser(user.id), i.kind, i.name);
    if (!was) return `Nothing is kept under "${i.name}" as ${KEPT_WORD[i.kind]}.`;
    return { title: `Remove "${was.name}"`, summary: "The assistant is not told it any more.", changes: [{ label: KEPT_WORD[i.kind], before: was.words, after: "removed" }], risk: "low", snapshot: { id: was.id, words: was.words } };
  },
  async execute(i, by, snapshot) {
    const was = keptNamed(await keptOfUser(by.id), i.kind, i.name);
    if (!was || was.id !== snapshot.id || was.words !== snapshot.words) throw new UserError(`"${i.name}" changed since this was made: ask for it again.`, "stale");
    await forget(by.id, was.id);
    return `"${was.name}" is removed.`;
  },
};

export const ASSISTANT_KEPT_TOOLS = [getAssistantKept, proposeTool(keepCard), proposeTool(forgetCard)] as const;
