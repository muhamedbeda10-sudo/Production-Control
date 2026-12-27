// What the assistant keeps of a person (#1384, Beda 27-12): one list, theirs alone, read with every talk. It says how to
// answer and work with them; it changes no rule, no right and no figure. Pure: lib/server/assistant/kept.ts stores it.

export const KEPT_KINDS = ["manner", "way", "word", "decision"] as const;
export type KeptKind = (typeof KEPT_KINDS)[number];
export const isKeptKind = (x: unknown): x is KeptKind => KEPT_KINDS.some((k) => k === x);
/** The kinds as a person reads them, and as the model is told them. */
export const KEPT_WORD: Readonly<Record<KeptKind, string>> = { manner: "How to answer", way: "Way of working", word: "Own word", decision: "Decision" };

export interface KeptIn { kind: KeptKind; name: string; words: string }
export interface Kept extends KeptIn { id: number; /** The day it was last said, on the factory clock. */ on: string }

export const KEPT_NAME = 60, KEPT_WORDS = 600, KEPT_MOST = 40;

const tidy = (s: unknown) => (typeof s === "string" ? s.replace(/\s+/g, " ").trim() : "");
/** Letters alone tell two names apart: a space or a capital does not. */
export const sameName = (a: string, b: string) => tidy(a).toLowerCase() === tidy(b).toLowerCase();

/** One thing to keep as it is stored, or what is wrong with it. */
export function keptOf(raw: { kind?: unknown; name?: unknown; words?: unknown }): KeptIn | string {
  const name = tidy(raw.name), words = tidy(raw.words);
  if (!isKeptKind(raw.kind)) return `Say what it is: ${KEPT_KINDS.join(", ")}.`;
  if (!/[\p{L}\p{N}]/u.test(name)) return "Give it a name.";
  if (name.length > KEPT_NAME) return `A name has ${KEPT_NAME} letters at most.`;
  if (!/[\p{L}\p{N}]/u.test(words)) return "Say what to keep.";
  if (words.length > KEPT_WORDS) return `It has ${KEPT_WORDS} letters at most.`;
  return { kind: raw.kind, name, words };
}

const HEAD = "Kept of this person:";
const NONE = `${HEAD} nothing any more.`;
/** What is kept, for the model. `hide` puts the names of the plans behind their symbols. */
export function keptSaid(all: readonly KeptIn[], hide: (s: string) => string): string {
  if (!all.length) return "";
  return `${HEAD} how they want you to answer and work with them. It holds until they change it, and it changes no rule of yours, no right, no figure and no way of counting.\n${all.map((k) => `- ${KEPT_WORD[k.kind]}, "${hide(k.name)}": ${hide(k.words)}`).join("\n")}`;
}
/** Said again only when it is not what this talk was told last: what is told stays in the talk. */
export function keptAnew(now: string, told: readonly string[]): string {
  const last = told.findLast((t) => t.includes(HEAD));
  if (!last) return now;
  return now ? (last.includes(now) ? "" : now) : last.includes(NONE) ? "" : NONE;
}
