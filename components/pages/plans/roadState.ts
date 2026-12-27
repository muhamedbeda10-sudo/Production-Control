import type { RoadState } from "@/lib/tracking/planRoads";

/** How a month's plan stands at this pace, in a word and its colour. */
export const STATE: Record<RoadState, { tone: "danger" | "success" | "neutral"; word: string }> = {
  none: { tone: "neutral", word: "No plan" }, unknown: { tone: "neutral", word: "Too few days" }, finished: { tone: "success", word: "Finished" },
  short: { tone: "danger", word: "Will not finish" }, finishes: { tone: "success", word: "Will finish" },
};
