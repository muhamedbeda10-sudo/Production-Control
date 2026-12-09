import "server-only";
import type { AiDomain } from "@/lib/domain/aiGuides";
export { checkToolInput } from "../input";
import { queryDatabase } from "./sql";
import { TRACKER_TOOLS } from "./tracker";
import { getTrackerSummary } from "./planning";
import { CAPACITY_TOOLS } from "./capacity";
import { PLANNER_TOOLS } from "./planner";
import { PLANNER_ACTION_TOOLS } from "./plannerActions";
import { WORKLIST_TOOLS } from "./worklists";
import { FLOOR_READ_TOOLS } from "./floorReads";
import { SHIFT_TOOLS } from "./shifts";
import { PRODUCTION_REPORT_TOOLS } from "./productionReport";
import { MACHINE_STOP_TOOLS } from "./machineStops";
import { MATERIAL_HISTORY_TOOLS } from "./materialHistory";
import { MO_MATERIAL_TOOLS } from "./moMaterial";
import { FLOOR_REMINDER_TOOLS } from "./floorReminders";
import { getDataGuardTool } from "./guard";
import { GUIDE_TOOLS } from "./guides";
import type { AiTool, AnyActionDef } from "./types";

// Every tool the assistant has, grouped by the part of the app it reads —
// the one list the model's tools, the guides (lib/server/ai/guides) and the
// checks of tests/aiToolManifest.test.ts are read from — in the one fixed
// order the API sees them in (a stable order keeps the prompt cache warm).
// The tools READ, but for the proposals (kind "propose"): each prepares an
// approval card the person taps (lib/server/ai/actions.ts). Who gets which
// is decided per person by toolsFor: a tool on a screen hidden from them is closed.

export const AI_TOOL_GROUPS: readonly { domain: AiDomain; tools: readonly AiTool[] }[] = [
  { domain: "core", tools: [queryDatabase, ...GUIDE_TOOLS] },
  {
    domain: "planning",
    tools: [...TRACKER_TOOLS, getTrackerSummary, ...CAPACITY_TOOLS],
  },
  { domain: "planner", tools: [...PLANNER_TOOLS, ...PLANNER_ACTION_TOOLS] },
  {
    domain: "floor",
    tools: [...PRODUCTION_REPORT_TOOLS, ...WORKLIST_TOOLS, ...FLOOR_READ_TOOLS, getDataGuardTool, ...SHIFT_TOOLS, ...MACHINE_STOP_TOOLS, ...FLOOR_REMINDER_TOOLS],
  },
  {
    domain: "material",
    tools: [...MATERIAL_HISTORY_TOOLS, ...MO_MATERIAL_TOOLS],
  },
];

// each tool learns its part on the object itself, so the tool every module
// exports and the one the registry hands out stay the same object
export const AI_TOOLS: readonly AiTool[] = AI_TOOL_GROUPS.flatMap((g) => g.tools.map((t) => Object.assign(t, { domain: g.domain })));

/** The read tools' titles — how a look-up reads in the chat's history (a proposal shows as its card). */
export const READ_TOOL_TITLES: Readonly<Record<string, string>> = Object.fromEntries(AI_TOOLS.filter((t) => t.kind === "read").map((t) => [t.name, t.title]));

/** The tools this person's assistant gets, in the fixed order. */
export function toolsFor(o: { hidden: ReadonlySet<string>; actionsPaused?: boolean }): AiTool[] {
  return AI_TOOLS.filter((t) => !t.tabs?.some((x) => o.hidden.has(x)) && !(o.actionsPaused && t.kind === "propose"));
}

/** The changes the assistant may propose, by tool name — what an approved card runs. */
export const AI_ACTIONS: ReadonlyMap<string, AnyActionDef> = new Map(PLANNER_ACTION_TOOLS.map((t) => [t.name, t.action as AnyActionDef]));
