// CONSUMABLES — month helpers: a month's bounds, its neighbours and its
// names, and the share of a limit that reads "close to it". Pure.

/** Used at this share of a limit or more reads "close to it". */
export const NEAR_RATIO = 0.8;

/** "2026-09" → its first and last day. */
export function monthBounds(month: string): { from: string; to: string } {
  const [y, m] = month.split("-").map(Number);
  const from = new Date(Date.UTC(y, m - 1, 1)).toISOString().slice(0, 10);
  const to = new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
  return { from, to };
}

export function shiftMonth(month: string, by: number): string {
  const [y, m] = month.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1 + by, 1));
  return d.toISOString().slice(0, 7);
}

const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const MONTH_NAMES = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
export const monthShort = (month: string) => `${MON[Number(month.slice(5, 7)) - 1]} ${month.slice(2, 4)}`;
export const monthLong = (month: string) => `${MONTH_NAMES[Number(month.slice(5, 7)) - 1]} ${month.slice(0, 4)}`;

export function isMonthKey(s: string): boolean {
  return /^\d{4}-(0[1-9]|1[0-2])$/.test(s);
}

/** The month asked for when it is a month already begun — else null. */
export function pastMonthOf(raw: string | undefined, todayISO: string): string | null {
  return raw && isMonthKey(raw) && raw <= todayISO.slice(0, 7) ? raw : null;
}
