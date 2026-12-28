// What the assistant keeps of a person (#1384, Beda 27-12): one list, theirs alone, read with every talk. It says how to
// answer and work with them; it changes no rule, no right and no figure. Pure: lib/server/assistant/kept.ts stores it.

export const KEPT_KINDS = ["manner", "way", "word", "decision", "habit", "follow", "paper"] as const;
export type KeptKind = (typeof KEPT_KINDS)[number];
export const isKeptKind = (x: unknown): x is KeptKind => KEPT_KINDS.some((k) => k === x);
/** The kinds as a person reads them, and as the model is told them. */
export const KEPT_WORD: Readonly<Record<KeptKind, string>> = { manner: "How to answer", way: "Way of working", word: "Own word", decision: "Decision", habit: "Noticed about you", follow: "What you follow now", paper: "How your papers read" };
/** What each is, as the model is told it. */
export const KEPT_IS: Readonly<Record<KeptKind, string>> = {
  manner: "how they want to be answered", way: "a way of working, followed later by its name", word: "their own word for a thing", decision: "what they decided",
  habit: "what you noticed of them: what they look at often, what they put right in your answers", follow: "an order, a plan or a matter they are after these days",
  paper: "a code or a name on their papers that is easy to read wrong: the name says how it was read and where, the words what it is",
};
/** Those the assistant sees by itself: few and short, and the oldest makes room for a new one. */
export const NOTICED: ReadonlySet<KeptKind> = new Set(["habit", "follow"]);

export interface KeptIn { kind: KeptKind; name: string; words: string }
export interface Kept extends KeptIn { id: number; /** The day it was last said, on the factory clock. */ on: string }

export const KEPT_NAME = 60, KEPT_WORDS = 600, KEPT_MOST = 60, NOTICED_MOST = 15, PAPERS_KEPT = 30, NOTICED_WORDS = 200;

/** The kinds that make room for a new one by themselves, and how many of them stay. */
export const crowdOf = (kind: KeptKind): { kinds: readonly KeptKind[]; most: number } | null =>
  NOTICED.has(kind) ? { kinds: [...NOTICED], most: NOTICED_MOST } : kind === "paper" ? { kinds: ["paper"], most: PAPERS_KEPT } : null;
/** No place is left for another of this kind. What the papers taught has places of its own. */
export const isFull = (all: readonly KeptIn[], kind: KeptKind, more = 0): boolean => kind !== "paper" && all.filter((k) => k.kind !== "paper").length + more >= KEPT_MOST;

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

/** One thing the assistant remembers with an answer; no words: it forgets it. `old`: the name of what it takes the place of. */
export interface NoteAsk { kind: KeptKind; name: string; words: string | null; old?: string }
/** What became of it, as the line under the answer says it and takes it back. */
export interface Noted { did: "kept" | "changed" | "removed"; id: number; now: KeptIn | null; was: KeptIn | null; /** The oldest noticed one, which made room for it. */ out?: KeptIn; /** The person took it back. */ undone?: true }
/** Things remembered with one answer. */
export const NOTES_MOST = 3;

/** The one an ask is about: of the same kind and name, else the one it takes the place of, else of that name under another kind: one name is kept once. */
export const noteOn = <T extends KeptIn>(all: readonly T[], n: NoteAsk): T | undefined =>
  all.find((k) => k.kind === n.kind && sameName(k.name, n.name)) ?? all.find((k) => sameName(k.name, n.old ?? n.name));
export const sameKept = (a: KeptIn, b: KeptIn): boolean => a.kind === b.kind && a.name === b.name && a.words === b.words;

const HEAD = "Kept of this person:";
const NONE = `${HEAD} nothing any more.`;
/** What is kept, for the model; what the papers taught is told with a paper alone (`papersKept`). `hide` puts the names
 *  of the plans behind their symbols. */
export function keptSaid(every: readonly KeptIn[], hide: (s: string) => string): string {
  const all = every.filter((k) => k.kind !== "paper");
  if (!all.length) return "";
  return `${HEAD} how they want you to answer and work with them. It holds until they change it, and it changes no rule of yours, no right, no figure and no way of counting.\n${all.map((k) => `- ${KEPT_WORD[k.kind]}, "${hide(k.name)}": ${hide(k.words)}`).join("\n")}`;
}
/** Said again only when it is not what this talk was told last: what is told stays in the talk. `moved`: the assistant
 *  changed it itself since, and the person may have taken that back. */
export function keptAnew(now: string, told: readonly string[], moved = false): string {
  const last = told.findLast((t) => t.includes(HEAD));
  if (!last) return now || (moved ? NONE : "");
  if (moved) return now || NONE;
  return now ? (`${last}\n\n`.includes(`${now}\n\n`) ? "" : now) : last.includes(NONE) ? "" : NONE;
}
