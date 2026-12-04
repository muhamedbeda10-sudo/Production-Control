import "server-only";
import type { AiGuideName } from "@/lib/domain/aiGuides";
import { FLOOR_GUIDE } from "./floor";
import { MATERIAL_GUIDE } from "./material";
import { PLANNING_GUIDE } from "./planning";
import { PLANNER_GUIDE } from "./planner";

export { CORE_RULES } from "./core";

/** Each guide's rules, by its name (lib/domain/aiGuides.ts). */
export const GUIDES: Readonly<Record<AiGuideName, string>> = {
  planning: PLANNING_GUIDE,
  planner: PLANNER_GUIDE,
  floor: FLOOR_GUIDE,
  material: MATERIAL_GUIDE,
};
