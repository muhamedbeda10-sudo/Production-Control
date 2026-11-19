import "server-only";
import type { User } from "@prisma/client";
import { hasPerm } from "@/lib/server/auth";
import type { AiDomain } from "@/lib/domain/aiGuides";
import { AI_AREA_KEY, AI_DELETE_KEY, AI_SETTINGS_PLACE, aiKindName, type AiRisk } from "@/lib/domain/aiActions";
export { checkToolInput } from "../input";
import { queryDatabase } from "./sql";
import { TRACKER_TOOLS } from "./tracker";
import { getTrackerSummary } from "./planning";
import { ORDER_TOOLS } from "./orders";
import { DAILY_LOG_TOOLS } from "./dailyLog";
import { MACHINE_TOOLS } from "./machines";
import { CUT_FLOOR_TOOLS } from "./cutFloor";
import { WORKLIST_TOOLS } from "./worklists";
import { FLOOR_READ_TOOLS } from "./floorReads";
import { SIMULATION_REVIEW_TOOLS } from "./simulationReview";
import { SIMULATOR_TOOLS } from "./simulator";
import { DASHBOARD_TOOLS } from "./dashboards";
import { CLOSEOUT_TOOLS } from "./closeout";
import { PHYSICAL_TOOLS } from "./physical";
import { CALENDAR_TOOLS } from "./calendar";
import { WORKER_TOOLS } from "./workers";
import { MACHINE_LIST_TOOLS } from "./machineList";
import { AUTOMATION_TOOLS } from "./automations";
import { AUTOMATION_IDEA_TOOLS } from "./automationIdeas";
import { TASK_TOOLS } from "./tasks";
import { CHAT_TOOLS } from "./chat";
import { PLAYBOOK_TOOLS } from "./playbook";
import { SHIFT_TOOLS } from "./shifts";
import { DOWNTIME_TOOLS } from "./downtime";
import { KPI_TOOLS } from "./kpis";
import { PLANNING_CONTROL_TOOLS } from "./planningControl";
import { MATERIAL_DASHBOARD_TOOLS } from "./materialDashboard";
import { MATERIAL_HISTORY_TOOLS } from "./materialHistory";
import { MO_MATERIAL_TOOLS } from "./moMaterial";
import { CATALOGUE_TOOLS } from "./catalogue";
import { SETUP_TOOLS } from "./setup";
import { USER_TOOLS } from "./users";
import { PASSWORD_TOOLS } from "./passwords";
import { AI_ADMIN_TOOLS } from "./aiAdmin";
import { FLOOR_GAP_TOOLS } from "./floorGaps";
import { FLOOR_REMINDER_TOOLS } from "./floorReminders";
import { IMPORT_TOOLS } from "./imports";
import { MEMORY_TOOLS } from "./memory";
import { STORE_TOOLS } from "./stores";
import { makeSheetTool } from "./sheets";
import { REPORT_TOOLS } from "./reports";
import { TEMPLATE_TOOLS } from "./template";
import { JOB_TOOLS } from "./jobs";
import { getDataGuardTool } from "./guard";
import { GUIDE_TOOLS } from "./guides";
import type { AiTool, AnyWriteTool } from "./types";

// Every tool the assistant has, grouped by the part of the app it works in —
// the one list the model's tools, the guides (lib/server/ai/guides) and the
// checks of tests/aiToolManifest.test.ts are read from — in the one fixed
// order the API sees them in (a stable order keeps the prompt cache warm).
// Who gets which is decided per person by toolsFor: the read tools for
// everyone the assistant is opened to, a write tool only for someone the
// owner gave the assistant's key for its area — and none while the owner has
// paused the assistant's changes.

export const AI_TOOL_GROUPS: readonly { domain: AiDomain; tools: readonly AiTool[] }[] = [
  { domain: "core", tools: [queryDatabase, ...GUIDE_TOOLS, ...MEMORY_TOOLS] },
  {
    domain: "planning",
    tools: [...TRACKER_TOOLS, getTrackerSummary, ...ORDER_TOOLS, ...SIMULATOR_TOOLS, ...SIMULATION_REVIEW_TOOLS, ...KPI_TOOLS, ...PLANNING_CONTROL_TOOLS],
  },
  {
    domain: "floor",
    tools: [
      ...DAILY_LOG_TOOLS, ...WORKLIST_TOOLS, ...FLOOR_READ_TOOLS, getDataGuardTool, ...MACHINE_TOOLS, ...CUT_FLOOR_TOOLS, ...WORKER_TOOLS, ...MACHINE_LIST_TOOLS,
      ...SHIFT_TOOLS, ...DOWNTIME_TOOLS, ...FLOOR_GAP_TOOLS, ...FLOOR_REMINDER_TOOLS,
    ],
  },
  {
    domain: "material",
    tools: [...CLOSEOUT_TOOLS, ...PHYSICAL_TOOLS, ...MATERIAL_DASHBOARD_TOOLS, ...MATERIAL_HISTORY_TOOLS, ...MO_MATERIAL_TOOLS, ...CATALOGUE_TOOLS],
  },
  { domain: "reports", tools: [makeSheetTool, ...REPORT_TOOLS, ...TEMPLATE_TOOLS, ...IMPORT_TOOLS, ...JOB_TOOLS, ...DASHBOARD_TOOLS] },
  { domain: "automation", tools: [...AUTOMATION_TOOLS, ...AUTOMATION_IDEA_TOOLS, ...TASK_TOOLS, ...CHAT_TOOLS, ...STORE_TOOLS] },
  { domain: "admin", tools: [...CALENDAR_TOOLS, ...PLAYBOOK_TOOLS, ...SETUP_TOOLS, ...USER_TOOLS, ...PASSWORD_TOOLS, ...AI_ADMIN_TOOLS] },
];

// each tool learns its part on the object itself, so the tool every module
// exports and the one the registry hands out stay the same object
export const AI_TOOLS: readonly AiTool[] = AI_TOOL_GROUPS.flatMap((g) => g.tools.map((t) => Object.assign(t, { domain: g.domain })));

const BY_NAME = new Map<string, AiTool>(AI_TOOLS.map((t) => [t.name, t]));

const OWNER_ONLY = "Only the owner manages users and permissions.";

/** The read tools' titles — how a look-up reads in the chat's history. */
export const READ_TOOL_TITLES: Readonly<Record<string, string>> = Object.fromEntries(AI_TOOLS.filter((t) => t.kind === "read").map((t) => [t.name, t.title]));

export function writeToolNamed(name: string): AnyWriteTool | undefined {
  const t = BY_NAME.get(name);
  return t?.kind === "write" ? t : undefined;
}

/** The risk of one call — fixed per tool, or read off its input. */
export function riskOf(tool: AnyWriteTool, input: unknown): AiRisk {
  return typeof tool.risk === "function" ? tool.risk(input) : tool.risk;
}

/** Why the assistant may not work on this tool's area for this person, or null. */
export function areaDenied(user: User, tool: AnyWriteTool): string | null {
  if (tool.area === "playbook") return user.isAdmin ? null : "Only an admin keeps the plant's playbook — ask one.";
  if (tool.area === "users") return user.isOwner ? null : OWNER_ONLY;
  const key = AI_AREA_KEY[tool.area];
  if (key && !hasPerm(user, key)) return `The owner has not given the assistant "${aiKindName(tool.area)}" for you — they tick it on ${AI_SETTINGS_PLACE}. Your own permission is not the issue.`;
  return null;
}

/** Why this call may not go ahead for this person, or null: the area's key,
 *  the deletions key for a deletion, and the screens behind it.
 *
 *  An undo needs no deletions key: it only puts the data back as it was
 *  before a change the person approved, and runs only while the data still
 *  reads as that change left it — so it never removes anything that was
 *  there before (undoing an addition removes just what was added). */
export function callDenied(user: User, hidden: ReadonlySet<string>, tool: AiTool, input: unknown, o: { undo?: boolean } = {}): string | null {
  if (tool.ownerOnly && !user.isOwner) return OWNER_ONLY;
  if (tool.needs && !hasPerm(user, tool.needs)) return "The owner has not given this person that right — it is ticked on Users & Permissions.";
  if (tool.tabs?.some((t) => hidden.has(t))) return "That screen is not opened for you, so the assistant cannot work on it for you.";
  if (tool.kind === "read") return null;
  const area = areaDenied(user, tool);
  if (area) return area;
  if (!o.undo && riskOf(tool, input) === "destructive" && !hasPerm(user, AI_DELETE_KEY)) {
    return `The assistant may not delete anything for you — the owner can allow it on ${AI_SETTINGS_PLACE} (Deletions).`;
  }
  return null;
}

/** The tools this person's assistant gets, in the fixed order — fewer when
 *  it runs unattended (an automation, the morning review), none that makes
 *  a file where none can be kept (files: false). */
export function toolsFor(user: User, o: { hidden: ReadonlySet<string>; actionsPaused: boolean; unattended?: boolean; /** A file made can be kept (a chat, an automation) — not in the morning review or a quality check. */ files?: boolean; /** Unattended, with a chat's attached files to read — a background job queued from one. */ chatFiles?: boolean }): AiTool[] {
  return AI_TOOLS.filter((t) => {
    if (t.internal) return false;
    if (t.ownerOnly && !user.isOwner) return false;
    if (t.needs && !hasPerm(user, t.needs)) return false;
    if (t.liveOnly && o.unattended) return false;
    if (t.readsChatFiles && o.unattended && !o.chatFiles) return false;
    if (t.makesFiles && o.files === false) return false;
    if (t.tabs?.some((x) => o.hidden.has(x))) return false;
    if (t.kind === "read") return true;
    if (o.actionsPaused) return false;
    if (areaDenied(user, t)) return false;
    // a tool that only ever deletes is offered only with the deletions key
    if (t.risk === "destructive" && !hasPerm(user, AI_DELETE_KEY)) return false;
    return true;
  });
}
