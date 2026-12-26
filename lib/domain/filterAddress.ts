

/** A filter that holds several choices keeps them in one value, joined by this (`Stage: Cutting, Welding` = "Cutting|Welding"). */
export const MULTI_SEP = "|";

/** The choices a filter's value holds: none for "no filter". */
export function filterValues(value: string): string[] {
  return value ? value.split(MULTI_SEP).filter(Boolean) : [];
}

/** Whether a row's own value passes a filter of one or several choices (an empty filter passes every row). */
export function filterMatch(value: string, own: string | null | undefined): boolean {
  if (!value) return true;
  return filterValues(value).includes(own ?? "");
}
