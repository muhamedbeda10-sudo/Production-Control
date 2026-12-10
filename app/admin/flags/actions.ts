"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/db";
import { requireOwner } from "@/lib/server/auth";
import { FLAGS, FLAG_STATE_LABEL, isFlagKey, isFlagState } from "@/lib/domain/flags";
import { userMessage } from "@/lib/server/errors";

// Admin → Feature flags (ADR 0031): the owner's alone. Every change is in Change history (the FeatureFlag trigger,
// the owner named as its actor).

export interface FlagActionResult {
  ok: boolean;
  error?: string;
  message?: string;
}

const NOTE_MAX = 300;

/** Sets one flag: its state, the accounts it is on for (state "users") and a note. */
export async function setFeatureFlag(fd: FormData): Promise<FlagActionResult> {
  const guard = await requireOwner();
  if (!guard.user) return { ok: false, error: guard.error?.startsWith("Only the owner") ? "Only the owner sets feature flags." : guard.error };
  const key = fd.get("key"), state = fd.get("state");
  if (!isFlagKey(key)) return { ok: false, error: "There is no such flag — refresh the page." };
  if (!isFlagState(state)) return { ok: false, error: "Pick who the flag is on for." };
  const asked = String(fd.get("userIds") ?? "").split(",").filter(Boolean).map(Number);
  if (asked.some((n) => !Number.isInteger(n) || n <= 0)) return { ok: false, error: "An account in the list is not valid — refresh the page." };
  const note = String(fd.get("note") ?? "").trim();
  if (note.length > NOTE_MAX) return { ok: false, error: `The note is longer than ${NOTE_MAX} characters.` };
  try {
    // only active accounts are kept (a closed one is not silently back on when it is opened again); the list is
    // kept when the state is not "users", for the next time
    const userIds = asked.length
      ? (await prisma.user.findMany({ where: { id: { in: asked }, active: true }, select: { id: true }, orderBy: { id: "asc" } })).map((u) => u.id)
      : [];
    if (state === "users" && !userIds.length) return { ok: false, error: "Tick at least one account, or pick Owner only." };
    const data = { state, userIds, note, updatedBy: guard.user.name };
    await prisma.featureFlag.upsert({ where: { key }, create: { key, ...data }, update: data });
  } catch (e) {
    return { ok: false, error: userMessage(e, "save the flag") };
  }
  // a flag can change any screen and the menu: every page is read again
  revalidatePath("/", "layout");
  return { ok: true, message: `${FLAGS[key].label}: ${FLAG_STATE_LABEL[state]}.` };
}
