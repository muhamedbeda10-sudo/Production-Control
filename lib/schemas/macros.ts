import { z } from "zod";
import { checkMacro } from "@/lib/domain/macros";

/** A macro to keep (app/macros/actions.ts), by the one check of lib/domain/macros.ts. */
export const keepMacroSchema = z.object({
  macro: z.unknown().transform((raw, ctx) => {
    const c = checkMacro(raw);
    if (c.ok) return c.value;
    ctx.addIssue({ code: "custom", message: c.error });
    return z.NEVER;
  }),
});
export const removeMacroSchema = z.object({ id: z.string().min(1).max(40) });
