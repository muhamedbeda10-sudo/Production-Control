import { z } from "zod";
import { id } from "./common";

/** Change history's Restore (app/admin/history/actions.ts): the history line whose deleted row comes back. */
export const restoreSchema = z.object({ auditId: id("Invalid history line.") });
