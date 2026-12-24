/** The tone of a share (0 … 1+) by the reports' limits: the one rule their meters colour by. Under half is red, all of it
 *  green, amber between. */
export function progressTone(v: number | null): "ok" | "warn" | "bad" | "" {
  if (v === null || Number.isNaN(v)) return "";
  return v >= 1 ? "ok" : v < 0.5 ? "bad" : "warn";
}
