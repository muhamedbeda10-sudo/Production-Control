import { z } from "zod";
import { LIB_TABLES, type LibTableId } from "@/lib/domain/planLibrary";
import { text } from "./common";

// Admin › Planning library (app/admin/library/actions.ts, ADR 0043).

const TABLE_IDS = LIB_TABLES.map((s) => s.id) as [LibTableId, ...LibTableId[]];
export const libTableId = z.enum(TABLE_IDS, { error: "Pick a table of the library." });

/** A table's rows: a parts list is read one model at a time (3,000+ rows). */
export const libraryViewSchema = z.object({ table: libTableId, model: text(60).optional().transform((m) => m || null) });

/** One change to a row: added (key null), changed, or deleted; `version` = the row as read, so a row changed since is
 *  refused. The cells are the file's text in the columns' order; their kinds are the server's to check. */
export const libraryChangeSchema = z.object({
  table: libTableId,
  key: text(120).nullable(),
  version: text(40).nullable(),
  cells: z.array(z.string().max(2000)).max(40).nullable(),
});
export type LibraryChangeInput = z.infer<typeof libraryChangeSchema>;
