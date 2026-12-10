"use server";

import { revalidatePath } from "next/cache";
import { getCurrentUser, hasPerm } from "@/lib/server/auth";
import { planPermKey } from "@/lib/domain/permissions";
import { userMessage } from "@/lib/server/errors";
import { partsMapGaps, reviewPartsMap, savePartsMap, type PartsMapReview } from "@/lib/server/partsMap";

// Parts maps on Plan orders (#268): the transformer BoMs with no Parts Map lines, and a map seeded from the cutting
// library, reviewed, then saved. The right is the transformer plan's (the same as its monthly file).

const NO_RIGHT = "Changing the transformer plan is not among your rights — ask the admin.";

async function editor(): Promise<{ id: number; name: string | null } | null> {
  const user = await getCurrentUser();
  return user && hasPerm(user, planPermKey("TX")) ? { id: user.id, name: user.name ?? user.email ?? null } : null;
}

export type PartsMapGapsResult = { ok: true; boms: { bom: string; orders: number; libraryParts: number | null }[]; library: boolean } | { ok: false; error: string };

/** The BoMs of the transformer plan (and `extra`: the new orders of a file under review) with no parts map. */
export async function listPartsMapGaps(extra: string[] = []): Promise<PartsMapGapsResult> {
  try {
    if (!(await editor())) return { ok: false, error: NO_RIGHT };
    const got = await partsMapGaps(Array.isArray(extra) ? extra.filter((b): b is string => typeof b === "string").slice(0, 500) : []);
    return got ? { ok: true, ...got } : { ok: false, error: "The plan list is not loaded yet — try again in a minute." };
  } catch (e) {
    return { ok: false, error: userMessage(e, "list the BoMs with no parts map") };
  }
}

/** A BoM's map seeded from the library: nothing is written. */
export async function reviewBomPartsMap(bom: string): Promise<{ ok: true; review: PartsMapReview } | { ok: false; error: string }> {
  try {
    if (!(await editor())) return { ok: false, error: NO_RIGHT };
    const r = await reviewPartsMap(String(bom ?? ""));
    return "error" in r ? { ok: false, error: r.error } : { ok: true, review: r };
  } catch (e) {
    return { ok: false, error: userMessage(e, "seed the parts map") };
  }
}

/** Save the reviewed map. */
export async function saveBomPartsMap(bom: string, at: number, sig: string): Promise<{ ok: true; lines: number } | { ok: false; error: string; stale?: true }> {
  try {
    const by = await editor();
    if (!by) return { ok: false, error: NO_RIGHT };
    const r = await savePartsMap(String(bom ?? ""), Number(at), String(sig ?? ""), by);
    if ("stale" in r) return { ok: false, stale: true, error: "The parts map or the plan list changed since this review: here it is seeded again." };
    if ("error" in r) return { ok: false, error: r.error };
    for (const p of ["/tracker", "/trace", "/dashboard", "/"]) revalidatePath(p);
    return { ok: true, lines: r.lines };
  } catch (e) {
    return { ok: false, error: userMessage(e, "save the parts map") };
  }
}
