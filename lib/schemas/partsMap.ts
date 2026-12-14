import { z } from "zod";
import type { PartsMapChange } from "@/lib/tracking/partsMap";
import { anyText, productLine, text } from "./common";

// Parts maps on Plan orders (app/tracker/partsMapActions.ts).

/** The new orders' BoMs of a file under review, beside the plan's own. */
export const partsMapGapsSchema = z.object({
  extra: z.array(z.unknown()).optional().transform((l) => (l ?? []).filter((b): b is string => typeof b === "string").slice(0, 500)),
});

export const partsMapBomSchema = z.object({ bom: anyText });

/** Save the reviewed map: the review's moment and signature, so a map or plan changed since is refused. */
export const savePartsMapSchema = z.object({ bom: anyText, at: z.coerce.number(), sig: anyText });

/** A line's maps, and the lines of one of them (none picked: the list only). */
export const partsMapViewSchema = z.object({ line: productLine, model: text(120).optional().transform((m) => m || null) });

const LINE = "Pick a map line.";
const rowId = z.number({ error: LINE }).int({ error: LINE }).positive({ error: LINE });
/** A map line as typed; its rules (the line's parts list, a part # once per component…) are the server's. */
const fields = z.object({
  component: text(120), partNo: z.number().finite().nullable().catch(null), name: text(120),
  pcs: z.number().finite().nullable().catch(null), key: z.boolean(), bent: z.boolean(),
  /** Left out (an older screen): the row's links are kept. */
  libNames: z.array(text(300), { error: "Pick the drawings again." }).max(60, { error: "At most 60 drawings on a line." }).optional(),
  /** A Part group's single parts (ADR 0100); left out: the row's group is kept, [] = a part of its own again. */
  group: z.array(z.number().int(), { error: "Name the group's parts by their part #s." }).max(60, { error: "At most 60 parts in a group." }).optional(),
});

export const partsMapChangeSchema: z.ZodType<PartsMapChange, unknown> = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("edit"), line: productLine, id: rowId, fields }),
  z.object({ kind: z.literal("add"), line: productLine, model: text(120).refine((m) => m.length > 0, { error: "Pick a map." }), fields }),
  z.object({ kind: z.literal("void"), line: productLine, id: rowId }),
  z.object({ kind: z.literal("restore"), line: productLine, id: rowId }),
], { error: LINE });

export const reviewMapChangeSchema = z.object({ change: partsMapChangeSchema });

export const saveMapChangeSchema = z.object({
  change: partsMapChangeSchema,
  at: z.number({ error: "Review the change first." }).finite({ error: "Review the change first." }),
  reason: text(300),
});

export const pasteMapSchema = z.object({
  bom:z.string().trim().min(1).max(120),
  data:z.string().min(1).max(90000),
  confirm:z.object({at:z.number().int(),sig:z.string().length(64)}).nullable()
});
