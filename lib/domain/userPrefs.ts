// What a person sets on the pages is kept on their account, a short text each: a table's look and saved views, its size, how wide a panel is, the
// narrow menu (ADR 0134), by the name Hadi keeps it under. The keys began `new:` while the pages stood beside the old ones
// and keep it: what was set stays set.

export const NEW_PREFIX = "new:";
export type UserPrefKey = `${typeof NEW_PREFIX}${string}`;
/** How many of them a page reads: a table or a menu each, far under it. */
export const MAX_NEW_PREFS = 200;

export const isUserPrefKey = (k: string): k is UserPrefKey => /^new:((table|views|zoom\.table|panel)\.[a-z0-9.-]{1,60}|menu\.narrow)$/.test(k);

/** The most text a setting may hold. */
export const USER_PREF_MAX = 12_000;
