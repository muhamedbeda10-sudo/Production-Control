import { z } from "zod";
import { LIB_TABLES, type LibTableId } from "@/lib/domain/planLibrary";
import { text } from "./common";

// Admin › Planning library (app/admin/library/actions.ts, ADR 0043).

const TABLE_IDS = LIB_TABLES.map((s) => s.id) as [LibTableId, ...LibTableId[]];
export const libTableId = z.enum(TABLE_IDS, { error: "Pick a table of the library." });

/** One change to a row: added (key null), changed, or deleted; `version` = the row as read, so a row changed since is
 *  refused. The cells are the file's text in the columns' order; their kinds are the server's to check. */
export const libraryChangeSchema = z.object({
  table: libTableId,
  key: text(120).nullable(),
  version: text(40).nullable(),
  cells: z.array(z.string().max(2000)).max(40).nullable(),
});
export type LibraryChangeInput = z.infer<typeof libraryChangeSchema>;

/** A BoM's cut parts at once (the assistant's propose_library_parts): added to its parts, or put in place of them all.
 *  Each row = the file's cells in the columns' order (part_id / model_id may be blank: numbered / the model). */
export const libraryPartsSchema = z.object({
  model: text(120),
  mode: z.enum(["add", "replace"]),
  rows: z.array(z.array(z.string().max(2000)).max(40)).min(1, { error: "No parts to save." }).max(400, { error: "At most 400 parts at once." }),
});
export type LibraryPartsInput = z.infer<typeof libraryPartsSchema>;
