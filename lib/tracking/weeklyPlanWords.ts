// A weekly plan's review in words (brief phase 8): the propose_weekly_plan card's lines and the Orders dry run's list.
// Apart from lib/tracking/weeklyPlanCheck.ts so a client screen reaches no engine file (guard engine-run-in-client-bundle).
import type { WeekKey, WeeklyPlanReview } from "./weeklyPlanCheck";
import { formatDate } from "@/lib/domain/format";

/** The review in lines of words (label, text; `bad` = needs a look before it goes in): the card's and the screen's. */
export function weekReviewWords(v: WeeklyPlanReview, max = 12): { label: string; text: string; bad?: boolean }[] {
  const list = (xs: readonly string[]) => (xs.length > max ? `${xs.slice(0, max).join(", ")} and ${xs.length - max} more` : xs.join(", "));
  const k = (x: WeekKey) => `${x.mo} ${x.item}`;
  const { diff: d, check: c, risk: r } = v, out: { label: string; text: string; bad?: boolean }[] = [];
  if (v.sheetRows) out.push({ label: "Week as stored", text: `${v.sheetRows} rows the sheet wrote: replaced whole` });
  else if (d.same) out.push({ label: "Against the week as stored", text: "no change: safe to bring in again" });
  else {
    if (d.added.length) out.push({ label: "Components added", text: `${d.added.length}: ${list(d.added.map((x) => `${k(x)} (${x.qty})`))}` });
    if (d.removed.length) out.push({ label: "Components removed", text: `${d.removed.length}: ${list(d.removed.map((x) => `${k(x)} (${x.qty})`))}`, bad: true });
    if (d.qty.length) out.push({ label: "Weekly target changed", text: `${d.qty.length}: ${list(d.qty.map((x) => `${k(x)} ${x.was} → ${x.now}`))}` });
    if (d.moved.length) out.push({ label: "Oven days moved", text: `${d.moved.length}: ${list(d.moved.map((x) => `${k(x)} ${x.was} → ${x.now}`))}` });
  }
  out.push({ label: "Daily targets", text: `${c.days.map((x) => `${formatDate(x.day)} ${x.qty}`).join(" · ")} = ${c.total} (${c.rows} component rows, ${c.mos} MOs${c.undated ? `, ${c.undated} with a balance only` : ""})` });
  const off = c.days.filter((x) => x.off);
  if (off.length) out.push({ label: "Oven days on a day off", text: list(off.map((x) => `${formatDate(x.day)} (${x.qty})`)), bad: true });
  const late = c.days.filter((x) => x.cutLate);
  if (late.length) out.push({ label: "Cutting due already past", text: list(late.map((x) => `oven ${formatDate(x.day)} → cut by ${formatDate(x.cutDue)}`)), bad: true });
  if (r.delayed.now.length) out.push({ label: "Orders it makes Delayed", text: `${r.delayed.now.length}: ${list(r.delayed.now)}`, bad: true });
  if (r.atRisk.now.length) out.push({ label: "Orders it puts at risk", text: `${r.atRisk.now.length}: ${list(r.atRisk.now)}`, bad: true });
  if (r.delayed.cleared.length) out.push({ label: "No longer Delayed", text: `${r.delayed.cleared.length}: ${list(r.delayed.cleared)}` });
  if (r.atRisk.cleared.length) out.push({ label: "No longer at risk", text: `${r.atRisk.cleared.length}: ${list(r.atRisk.cleared)}` });
  return out;
}
