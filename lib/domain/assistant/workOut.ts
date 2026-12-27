// A sum, a difference or a share of figures the talk was given (ADR 0142): worked out here and never by the model, and
// only where the two are of one kind.

import { daysBetweenISO } from "@/lib/domain/dateSlicer";
import type { Ledger, Figure } from "./ledger";
import { Refused } from "./ask";

export const WORK_HOWS = ["sum", "difference", "share", "divide"] as const;
export interface WorkIn { how: (typeof WORK_HOWS)[number]; of: string[]; what: string }

export function workedOut(i: WorkIn, ledger: Ledger): string {
  const figs = i.of.map((s): Figure => {
    const f = ledger.figureOf(s);
    if (!f) throw new Refused(`"${s}" is no figure that was given.`);
    return f;
  });
  if (figs.length < 2 || (i.how !== "sum" && figs.length !== 2)) throw new Refused(i.how === "sum" ? "A sum needs figures to add." : "Give both figures, the first less or divided by the second.");
  const [a, b] = figs;
  const days = figs.filter((f) => f.f === "day").length;
  if (days) {
    if (days !== figs.length || i.how !== "difference") throw new Refused("Of days only the difference is worked out.");
    return done(daysBetweenISO(String(b.v), String(a.v)), "int", "days");
  }
  const kinds = new Set(figs.map((f) => (f.f === "hours" ? "hours" : f.f === "pct" ? "pct" : "number")));
  if (figs.some((f) => typeof f.v !== "number")) throw new Refused("One of them is no number.");
  if (kinds.size > 1 && i.how !== "divide") throw new Refused("They are of different kinds, so they are not put together.");
  const n = figs.map((f) => f.v as number);
  if (i.how === "sum") {
    if (kinds.has("pct")) throw new Refused("Shares are not added up.");
    return done(n.reduce((x, y) => x + y, 0), a.f, i.what);
  }
  if (i.how === "difference") return done(n[0] - n[1], a.f, i.what);
  if (!n[1]) throw new Refused("The second is zero, so nothing is divided by it.");
  return i.how === "share" ? done(n[0] / n[1], "pct", i.what) : done(n[0] / n[1], "num", i.what);

  function done(v: number, f: Figure["f"], of: string): string {
    // a whole number with a part of one: the part is shown too
    if (f === "int" && !Number.isInteger(v)) f = "num";
    const from = figs.find((x) => x.from)?.from;
    return `${ledger.figure(Math.round(v * 1e6) / 1e6, f, of, from)}`;
  }
}
