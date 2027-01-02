import "server-only";
import type { User } from "@prisma/client";
import type { AiDomain } from "@/lib/domain/aiGuides";
export { checkToolInput } from "../input";
import { queryDatabase } from "./sql";
import { TRACKER_TOOLS } from "./tracker";
import { BOM_MAP_TOOLS } from "./bomMap";
import { getTrackerSummary } from "./planning";
import { FLOOR_READ_TOOLS } from "./floorReads";
import { SHIFT_TOOLS } from "./shifts";
import { PRODUCTION_REPORT_TOOLS } from "./productionReport";
import { MACHINE_STOP_TOOLS } from "./machineStops";
import { WATCH_TOOLS } from "./watch";
import { READINESS_TOOLS } from "./readiness";
import { FLOW_TOOLS } from "./flow";
import { QUALITY_TOOLS } from "./quality";
import { FLOOR_ACTION_TOOLS } from "./floorActions";
import { DEPT_ASK_TOOLS } from "./deptAsks";
import { MACHINE_PLAN_TOOLS } from "./machinePlan";
import { FAST_ACTION_TOOLS } from "./fastAction";
import { REPORT_TOOLS } from "./reports";
import { ASSISTANT_KEPT_TOOLS } from "./assistantKept";
import { CARD_PIECE_TOOLS } from "./cardPieces";
import { NOTICE_TOOLS } from "./notices";
import { MACRO_TOOLS } from "./macros";
import { TABLE_LOOK_TOOLS } from "./tableLooks";
import { GUIDE_TOOLS } from "./guides";
import { RECORD_TOOLS } from "./recordActions";
import { PARTS_TOOLS } from "./partsActions";
import { ADMIN_TOOLS } from "./adminActions";
import { PLAN_FILE_TOOLS } from "./planFileActions";
import { toolAllowed, toolOpen, type AiTool, type AnyActionDef } from "./types";

// Every tool the assistant has, grouped by the part of the app it reads —
// the one list the model's tools, the guides (lib/server/ai/guides) and the
// checks of tests/aiToolManifest.test.ts are read from — in the one fixed
// order the API sees them in (a stable order keeps the prompt cache warm).
// The tools READ, but for the proposals (kind "propose"): each prepares an
// approval card the person taps (lib/server/ai/actions.ts), made and saved by
// the screens' own reviews and writes (ADR 0061). Who gets which
// is decided per person by toolsFor: a tool on a screen hidden from them is closed (its tabs, or its access action's screen).

export const AI_TOOL_GROUPS: readonly { domain: AiDomain; tools: readonly AiTool[] }[] = [
  // the app's own setup for the owner (accounts, flags, shift hours: ADR 0080) sits with the core: no guide of its own
  { domain: "core", tools: [queryDatabase, ...GUIDE_TOOLS, ...ADMIN_TOOLS, ...TABLE_LOOK_TOOLS, ...CARD_PIECE_TOOLS, ...NOTICE_TOOLS, ...ASSISTANT_KEPT_TOOLS, ...MACRO_TOOLS] },
  {
    domain: "planning",
    tools: [...TRACKER_TOOLS, ...BOM_MAP_TOOLS, ...READINESS_TOOLS, ...FLOW_TOOLS, getTrackerSummary],
  },
  {
    domain: "floor",
    tools: [...PRODUCTION_REPORT_TOOLS, ...WATCH_TOOLS, ...QUALITY_TOOLS, ...FLOOR_READ_TOOLS, ...SHIFT_TOOLS, ...MACHINE_STOP_TOOLS, ...FLOOR_ACTION_TOOLS, ...DEPT_ASK_TOOLS, ...MACHINE_PLAN_TOOLS, ...FAST_ACTION_TOOLS, ...REPORT_TOOLS],
  },
  { domain: "records", tools: [...RECORD_TOOLS, ...PARTS_TOOLS, ...PLAN_FILE_TOOLS] },
];

// each tool learns its part on the object itself, so the tool every module
// exports and the one the registry hands out stay the same object
export const AI_TOOLS: readonly AiTool[] = AI_TOOL_GROUPS.flatMap((g) => g.tools.map((t) => Object.assign(t, { domain: g.domain })));

/** The tools this person's assistant gets, in the fixed order: on the screens they see, and (given `user`) needing no
 *  key of the access matrix they do not hold (ADR 0061: the person's own rights). */
export function toolsFor(o: { hidden: ReadonlySet<string>; user?: User }): AiTool[] {
  return AI_TOOLS.filter((t) => toolOpen(t, o.hidden) && !(o.user && !toolAllowed(t, o.user)));
}

/** The changes the assistant may propose, by tool name — what an approved card runs. */
export const AI_ACTIONS: ReadonlyMap<string, AnyActionDef> = new Map(AI_TOOLS.flatMap((t) => ("action" in t && t.action ? [[t.name, t.action as AnyActionDef] as const] : [])));
