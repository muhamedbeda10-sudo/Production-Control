import "server-only";
import type { AiGuideName } from "@/lib/domain/aiGuides";
import { ADMIN_GUIDE } from "./admin";
import { AUTOMATION_GUIDE } from "./automation";
import { FLOOR_GUIDE } from "./floor";
import { MATERIAL_GUIDE } from "./material";
import { PLANNING_GUIDE } from "./planning";
import { REPORTS_GUIDE } from "./reports";

export { CORE_RULES } from "./core";

/** Each guide's rules, by its name (lib/domain/aiGuides.ts). */
export const GUIDES: Readonly<Record<AiGuideName, string>> = {
  planning: PLANNING_GUIDE,
  floor: FLOOR_GUIDE,
  material: MATERIAL_GUIDE,
  reports: REPORTS_GUIDE,
  automation: AUTOMATION_GUIDE,
  admin: ADMIN_GUIDE,
};
