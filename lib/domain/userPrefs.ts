import { TABLE_KEY_MAX, TABLE_ORDER_MAX_CHARS, TABLE_ORDER_PREFIX } from "./columnOrder";
import { TABLE_WIDTH_PREFIX } from "./columnWidths";

// The view settings a person keeps on their account. Only these keys are
// stored; each value is the setting's own short text.

/** The Plan Tracker's columns ("v1|mo,soi,…") and its components folded
 *  to "Made %" ("CF,TC"). Hiding a column is the table head's own chooser
 *  now (a "tables:order:" setting). */
export const TRACKER_PREF_KEYS = ["tracker:cols", "tracker:collapsed"] as const;
/** The LV / MB tracker's columns ("v1|mo,product,…") and its parts folded to "Made %" ("BOX,HNG", #619). */
export const LV_TRACKER_PREF_KEYS = ["lvtracker:cols", "lvtracker:collapsed"] as const;
/** The newest "What's new" entry this person has opened the list on — the
 *  ones after it are counted on the button. */
const ALL_KEYS = [...TRACKER_PREF_KEYS, ...LV_TRACKER_PREF_KEYS] as const;
/** A table's column order, dragged into place — one setting a table
 *  (lib/domain/columnOrder: "tables:order:" and the table's key). */
export type TableOrderPrefKey = `${typeof TABLE_ORDER_PREFIX}${string}`;
/** A table's column widths, dragged at a head's edge (lib/domain/columnWidths: "tables:width:" and the table's key). */
export type TableWidthPrefKey = `${typeof TABLE_WIDTH_PREFIX}${string}`;
export type UserPrefKey = (typeof ALL_KEYS)[number] | TableOrderPrefKey | TableWidthPrefKey;

export const USER_PREF_MAX = 1000;

const isTableKeyOf = (prefix: string, k: string) =>
  k.startsWith(prefix) && k.length - prefix.length <= TABLE_KEY_MAX && k.includes("|") && !/[\u0000-\u001f]/.test(k);
export const isTableOrderPrefKey = (k: string): k is TableOrderPrefKey => isTableKeyOf(TABLE_ORDER_PREFIX, k);
export const isTableWidthPrefKey = (k: string): k is TableWidthPrefKey => isTableKeyOf(TABLE_WIDTH_PREFIX, k);

/** The most text a setting may hold: a table's column order holds a list of names. */
export function userPrefMax(key: UserPrefKey): number {
  return isTableOrderPrefKey(key) || isTableWidthPrefKey(key) ? TABLE_ORDER_MAX_CHARS : USER_PREF_MAX;
}

export function isUserPrefKey(k: string): k is UserPrefKey {
  return (ALL_KEYS as readonly string[]).includes(k) || isTableOrderPrefKey(k) || isTableWidthPrefKey(k);
}

/** What a page hands its client: each key's saved value, or null when this
 *  account has never set it. */
export type UserPrefs = Partial<Record<UserPrefKey, string | null>>;
