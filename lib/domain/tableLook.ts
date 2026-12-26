import { z } from "zod";

// A table's look as Hadi keeps it on the account (`UserPref`, `new:table.<name>` and its saved views `new:views.<name>`;
// ADR 0134, 0137): what a person's own drag, sort or filter writes, and what the API's card may write for them.

const id = z.string().min(1).max(60);
const state = z.strictObject({
  sort: z.array(z.strictObject({ id, desc: z.boolean() })).max(5).default([]),
  filters: z.record(id, z.array(z.string().max(200)).max(500)).default({}),
  hidden: z.record(id, z.boolean()).default({}),
  order: z.array(id).max(120).default([]),
  widths: z.record(id, z.number().min(40).max(1200)).default({}),
  page: z.number().int().min(1).default(1),
});
const views = z.array(z.strictObject({ name: z.string().trim().min(1).max(40), state })).max(12)
  .refine((all) => new Set(all.map((v) => v.name.toLowerCase())).size === all.length, "two views have one name");

export type TableLookKind = "table" | "views";
/** A look sent as JSON text, checked: what the table opens with, or its saved views. */
export function checkTableLook(kind: TableLookKind, raw: unknown): { ok: true; value: object } | { ok: false; error: string } {
  const r = (kind === "table" ? state : views).safeParse(raw);
  return r.success ? { ok: true, value: r.data } : { ok: false, error: r.error.issues.map((i) => `${i.path.join(".") || "the look"}: ${i.message}`).join("; ") };
}
