"use server";

import { prisma } from "@/lib/db";
import { getCurrentUser, hasPerm } from "@/lib/server/auth";
import { aiRingChoicesOf } from "@/lib/server/aiRing";
import { AI_RING_LOOK_PREF_KEY, AI_RING_PERM, AI_RING_PREF_KEY, parseAiRingLook, validateAiRing } from "@/lib/domain/aiRing";
import { isUserPrefKey, userPrefMax } from "@/lib/domain/userPrefs";

/** Keep one of the signed-in person's view settings on their account. Any
 *  signed-in user may set their own; nothing else is touched. */
export async function saveUserPref(key: string, value: string): Promise<{ ok: boolean; error?: string }> {
  const user = await getCurrentUser();
  if (!user) return { ok: false, error: "Not signed in." };
  if (!isUserPrefKey(key)) return { ok: false, error: "Unknown setting." };
  // the AI ring is kept through its own save, behind its key and checked
  if (key === AI_RING_PREF_KEY || key === AI_RING_LOOK_PREF_KEY) return { ok: false, error: "Change the AI ring from its Customize." };
  const v = String(value ?? "").slice(0, userPrefMax(key));
  await prisma.userPref.upsert({
    where: { userId_key: { userId: user.id, key } },
    create: { userId: user.id, key, value: v },
    update: { value: v },
  });
  return { ok: true };
}

/** The signed-in person's own AI ring (its Customize): the tiles picked, in
 *  order — each one open to them (an assistant tile their assistant can do,
 *  a page in their menus) — or, with null, back to the
 *  plant's. Needs the ring's own key. */
export async function saveMyAiRing(ids: string[] | null): Promise<{ ok: boolean; error?: string }> {
  const user = await getCurrentUser();
  if (!user) return { ok: false, error: "Not signed in." };
  if (!hasPerm(user, AI_RING_PERM)) return { ok: false, error: "The AI ring is not open to you — ask the owner (AI assistant settings)." };
  if (ids === null) {
    await prisma.userPref.deleteMany({ where: { userId: user.id, key: AI_RING_PREF_KEY } });
    return { ok: true };
  }
  if (!Array.isArray(ids)) return { ok: false, error: "Pick the ring's tiles." };
  const checked = validateAiRing(ids.map(String), await aiRingChoicesOf(user));
  if ("error" in checked) return { ok: false, error: checked.error };
  const value = checked.ids.join(",");
  await prisma.userPref.upsert({
    where: { userId_key: { userId: user.id, key: AI_RING_PREF_KEY } },
    create: { userId: user.id, key: AI_RING_PREF_KEY, value },
    update: { value },
  });
  return { ok: true };
}

/** The signed-in person's own look for the AI ring (its Customize) — or, with
 *  null, back to the plant's. Needs the ring's own key. */
export async function saveMyAiRingLook(look: string | null): Promise<{ ok: boolean; error?: string }> {
  const user = await getCurrentUser();
  if (!user) return { ok: false, error: "Not signed in." };
  if (!hasPerm(user, AI_RING_PERM)) return { ok: false, error: "The AI ring is not open to you — ask the owner (AI assistant settings)." };
  if (look === null) {
    await prisma.userPref.deleteMany({ where: { userId: user.id, key: AI_RING_LOOK_PREF_KEY } });
    return { ok: true };
  }
  const value = parseAiRingLook(String(look));
  if (!value) return { ok: false, error: "Pick one of the ring's looks." };
  await prisma.userPref.upsert({
    where: { userId_key: { userId: user.id, key: AI_RING_LOOK_PREF_KEY } },
    create: { userId: user.id, key: AI_RING_LOOK_PREF_KEY, value },
    update: { value },
  });
  return { ok: true };
}
