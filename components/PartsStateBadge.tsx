import { Badge } from "@/components/Badge";
import type { PartsState } from "@/lib/tracking/orderPartsSummary";

/** A part's, a stage's or an order's state as the Parts window, Trace's map and its active BoMs show it (#390, #536). */
export const PARTS_STATE_LOOK: Record<PartsState, { tone: "success" | "danger" | "warning" | "neutral"; word: string }> = {
  done: { tone: "success", word: "Done" }, missing: { tone: "danger", word: "Missing" }, started: { tone: "warning", word: "In progress" }, idle: { tone: "neutral", word: "Not started" },
};

export function PartsStateBadge({ state, title }: { state: PartsState; title?: string }) {
  return <Badge tone={PARTS_STATE_LOOK[state].tone} title={title}>{PARTS_STATE_LOOK[state].word}</Badge>;
}
