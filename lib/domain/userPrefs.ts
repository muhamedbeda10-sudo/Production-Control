import { TABLE_KEY_MAX, TABLE_ORDER_MAX_CHARS, TABLE_ORDER_PREFIX } from "./columnOrder";

// The view settings a person keeps on their account. Only these keys are
// stored; each value is the setting's own short text.

/** The Plan Tracker's columns ("v1|mo,soi,…") and its components folded
 *  to "Made %" ("CF,TC"). Hiding a column is the table head's own chooser
 *  now (a "tables:order:" setting). */
export const TRACKER_PREF_KEYS = ["tracker:cols", "tracker:collapsed"] as const;
/** The LV Panels tracker's columns ("v1|mo,product,…"). */
export const LV_TRACKER_PREF_KEYS = ["lvtracker:cols"] as const;
/** The MATERIAL sheet's columns ("v1|mtr,soi,…") — the transformers' only. */
export const MATERIAL_PREF_KEYS = ["material:cols"] as const;
/** The newest "What's new" entry this person has opened the list on — the
 *  ones after it are counted on the button. */
/** The person's own AI ring ("report,chart,…" — lib/domain/aiRing); none: the plant's. */
export const AI_RING_PREF_KEYS = ["ai:ring"] as const;
/** The person's own look for the AI ring ("slices", "tags" … — lib/domain/aiRing); none: the plant's. */
export const AI_RING_LOOK_PREF_KEYS = ["ai:ring:look"] as const;
const ALL_KEYS = [...TRACKER_PREF_KEYS, ...LV_TRACKER_PREF_KEYS, ...MATERIAL_PREF_KEYS, ...AI_RING_PREF_KEYS, ...AI_RING_LOOK_PREF_KEYS] as const;
/** A table's column order, dragged into place — one setting a table
 *  (lib/domain/columnOrder: "tables:order:" and the table's key). */
export type TableOrderPrefKey = `${typeof TABLE_ORDER_PREFIX}${string}`;
export type UserPrefKey = (typeof ALL_KEYS)[number] | TableOrderPrefKey;

export const USER_PREF_MAX = 1000;

const isTableOrderKey = (k: string): k is TableOrderPrefKey =>
  k.startsWith(TABLE_ORDER_PREFIX) && k.length - TABLE_ORDER_PREFIX.length <= TABLE_KEY_MAX && k.includes("|") && !/[\u0000-\u001f]/.test(k);

/** The most text a setting may hold: a table's column order holds a list of names. */
export function userPrefMax(key: UserPrefKey): number {
  return isTableOrderKey(key) ? TABLE_ORDER_MAX_CHARS : USER_PREF_MAX;
}

export function isUserPrefKey(k: string): k is UserPrefKey {
  return (ALL_KEYS as readonly string[]).includes(k) || isTableOrderKey(k);
}

/** What a page hands its client: each key's saved value, or null when this
 *  account has never set it. */
export type UserPrefs = Partial<Record<UserPrefKey, string | null>>;
