"use server";

import { action } from "@/lib/server/action";
import { keepMacro, removeMacro } from "@/lib/server/macros";
import { keepMacroSchema, removeMacroSchema } from "@/lib/schemas/macros";

/** Keeps one of the signed-in person's own macros: new, renamed or with other steps. Nothing else is touched. */
export const saveMacro = action(keepMacroSchema, { can: "macros.keep" }, ({ macro }, { user }) => keepMacro(user.id, macro), "keep the macro");
export const dropMacro = action(removeMacroSchema, { can: "macros.keep" }, ({ id }, { user }) => removeMacro(user.id, id), "remove the macro");
