// What a person sets on the pages is kept on their account, a short text each: a table's look and saved views, its size, a list read as a drawing or a table, how wide a panel is, the
// narrow menu (ADR 0134), by the name Hadi keeps it under. The keys began `new:` while the pages stood beside the old ones
// and keep it: what was set stays set.

export const NEW_PREFIX = "new:";
export type UserPrefKey = `${typeof NEW_PREFIX}${string}`;
/** How many of them a page reads: a table or a menu each, far under it. */
export const MAX_NEW_PREFS = 200;

export const isUserPrefKey = (k: string): k is UserPrefKey => /^new:((table|views|view|zoom\.table|panel)\.[a-z0-9.-]{1,60}|menu\.narrow|sizes|cards|speaks|notices)$/.test(k);

/** The size of the words and the room between the rows, as Hadi's `SizeDialog` gives them. */
export interface ChosenSizes { text: "usual" | "large" | "larger"; density: "comfortable" | "compact" }
export const USUAL_SIZES: ChosenSizes = { text: "usual", density: "compact" };
/** What an account kept, the usual one where it kept nothing that is still offered. */
export function sizesOf(kept: unknown): ChosenSizes {
  const v = (kept && typeof kept === "object" ? kept : {}) as Partial<ChosenSizes>;
  return { text: v.text === "large" || v.text === "larger" ? v.text : "usual", density: v.density === "comfortable" ? "comfortable" : "compact" };
}

/** Whether the cards that open over what the mouse rests on are shown (#1380): they are, until the person turns them off. */
export const CARDS_KEY = "cards";
export const cardsShown = (kept: unknown): boolean => kept !== false;

/** Which notices the person's phones get, and when (lib/domain/notices.ts). */
export const NOTICES_KEY = "notices";

/** The most text a setting may hold. */
export const USER_PREF_MAX = 12_000;
