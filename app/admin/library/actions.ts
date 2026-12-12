"use server";

import { action } from "@/lib/server/action";
import { libraryView, reviewLibraryChange, saveLibraryChange } from "@/lib/server/planLibrary";
import { libraryChangeSchema, libraryViewSchema } from "@/lib/schemas/planLibrary";

// Admin › Planning library (ADR 0043, #418): read by whoever sees Planning; a change only with the planLibrary.edit key
// (the admins), reviewed first, then confirmed; the audit triggers keep it in Change history.

export const readLibrary = action(libraryViewSchema, { can: "planLibrary.read" }, ({ table, model }) => libraryView(table, model), "read the planning library");

export const reviewLibraryRow = action(libraryChangeSchema, { can: "planLibrary.edit" }, (input) => reviewLibraryChange(input), "review the change");

export const saveLibraryRow = action(libraryChangeSchema, { can: "planLibrary.edit" }, (input) => saveLibraryChange(input), "save the change");
