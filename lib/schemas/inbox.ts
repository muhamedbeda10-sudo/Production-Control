import { z } from "zod";

// A person's own inbox and the devices they turned notifications on for (app/inbox/actions.ts).

export const INBOX_IDS_MAX = 500;
const items = z.array(z.number().int().positive(), { error: "Invalid items." }).max(INBOX_IDS_MAX, { error: "Invalid items." });

/** The items to mark read: the ones given, or all of them. */
export const markReadSchema = z.object({ ids: z.union([z.literal("all"), items], { error: "Invalid items." }) });

export const deleteItemsSchema = z.object({ ids: items.min(1, { error: "Invalid items." }) });

/** A device's push subscription as the browser gave it (JSON), and the browser's name for itself. */
export const saveDeviceSchema = z.object({
  subscription: z.string().transform((s, ctx) => {
    try {
      return JSON.parse(s) as unknown;
    } catch {
      ctx.addIssue({ code: "custom", message: "The browser's answer could not be read." });
      return z.NEVER;
    }
  }),
  userAgent: z.unknown().transform((v) => String(v ?? "").slice(0, 300) || null),
});

export const removeDeviceSchema = z.object({ endpoint: z.unknown().transform((v) => String(v ?? "").slice(0, 1000)) });
