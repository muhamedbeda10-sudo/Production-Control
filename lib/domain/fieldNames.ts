import { formatDate, formatDateTime } from "./format";

const ISO_DAY = /^\d{4}-\d{2}-\d{2}(?:T00:00:00(?:\.000)?Z)?$/;
const ISO_MOMENT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})$/;

/** A date or a moment written the database's way, as the app writes it for
 *  people — or null when the text is not one. A day is stored at its UTC
 *  midnight, so that reads as the day alone. */
export function readableDate(s: string, now?: Date): string | null {
  const t = s.trim();
  if (ISO_DAY.test(t)) return formatDate(t.slice(0, 10), now);
  if (ISO_MOMENT.test(t)) return formatDateTime(t, now);
  return null;
}
