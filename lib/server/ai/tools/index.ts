import "server-only";
import type { AiDomain } from "@/lib/domain/aiGuides";
export { checkToolInput } from "../input";
import { queryDatabase } from "./sql";
import { TRACKER_TOOLS } from "./tracker";
import { getTrackerSummary } from "./planning";
import { WORKLIST_TOOLS } from "./worklists";
import { FLOOR_READ_TOOLS } from "./floorReads";
import { SIMULATION_REVIEW_TOOLS } from "./simulationReview";
import { SIMULATOR_TOOLS } from "./simulator";
import { SHIFT_TOOLS } from "./shifts";
import { KPI_TOOLS } from "./kpis";
import { PLANNING_CONTROL_TOOLS } from "./planningControl";
import { MATERIAL_HISTORY_TOOLS } from "./materialHistory";
import { MO_MATERIAL_TOOLS } from "./moMaterial";
import { CATALOGUE_TOOLS } from "./catalogue";
import { SETUP_TOOLS } from "./setup";
import { FLOOR_REMINDER_TOOLS } from "./floorReminders";
import { getDataGuardTool } from "./guard";
import { GUIDE_TOOLS } from "./guides";
import type { AiTool } from "./types";

// Every tool the assistant has, grouped by the part of the app it reads —
// the one list the model's tools, the guides (lib/server/ai/guides) and the
// checks of tests/aiToolManifest.test.ts are read from — in the one fixed
// order the API sees them in (a stable order keeps the prompt cache warm).
// The assistant is a chat that answers: every tool here READS. Who gets which
// is decided per person by toolsFor: a tool on a screen hidden from them is closed.

export const AI_TOOL_GROUPS: readonly { domain: AiDomain; tools: readonly AiTool[] }[] = [
  { domain: "core", tools: [queryDatabase, ...GUIDE_TOOLS] },
  {
    domain: "planning",
    tools: [...TRACKER_TOOLS, getTrackerSummary, ...SIMULATOR_TOOLS, ...SIMULATION_REVIEW_TOOLS, ...KPI_TOOLS, ...PLANNING_CONTROL_TOOLS, ...SETUP_TOOLS],
  },
  {
    domain: "floor",
    tools: [...WORKLIST_TOOLS, ...FLOOR_READ_TOOLS, getDataGuardTool, ...SHIFT_TOOLS, ...FLOOR_REMINDER_TOOLS],
  },
  {
    domain: "material",
    tools: [...MATERIAL_HISTORY_TOOLS, ...MO_MATERIAL_TOOLS, ...CATALOGUE_TOOLS],
  },
];

// each tool learns its part on the object itself, so the tool every module
// exports and the one the registry hands out stay the same object
export const AI_TOOLS: readonly AiTool[] = AI_TOOL_GROUPS.flatMap((g) => g.tools.map((t) => Object.assign(t, { domain: g.domain })));

/** The read tools' titles — how a look-up reads in the chat's history. */
export const READ_TOOL_TITLES: Readonly<Record<string, string>> = Object.fromEntries(AI_TOOLS.map((t) => [t.name, t.title]));

/** The tools this person's assistant gets, in the fixed order. */
export function toolsFor(o: { hidden: ReadonlySet<string> }): AiTool[] {
  return AI_TOOLS.filter((t) => !t.tabs?.some((x) => o.hidden.has(x)));
}
