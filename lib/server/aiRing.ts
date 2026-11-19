import "server-only";
import type { User } from "@prisma/client";
import { hasPerm, hiddenTabsOf, userPerms } from "@/lib/server/auth";
import { ownLine } from "@/lib/server/line";
import { getSettings } from "@/lib/server/data";
import { getUserPrefs } from "@/lib/server/userPrefs";
import { quickIdsOf } from "@/lib/server/ai/panel";
import { aiVisibleFor } from "@/lib/server/ai/access";
import { quickReportsOf } from "@/lib/server/ai/reports";
import { ringPagesFor } from "@/lib/domain/ringPages";
import { AI_RING_LOOK_PREF_KEY, AI_RING_PERM, AI_RING_PREF_KEY, parseAiRing, parseAiRingLook, ringChoicesFor, ringLookFor, ringTilesFor, type AiRingItem, type AiRingLook } from "@/lib/domain/aiRing";

// The AI ring as this person sees it (components/AiRing): their own tiles or
// the plant's, less what is not open to them — the assistant's tiles their
// assistant can do, the pages their menus list — and what they may put on it. Null for someone without its key.

export interface AiRingView {
  /** The ring's tiles, in order. */
  tiles: AiRingItem[];
  /** The ring as kept — what Customize edits. */
  kept: AiRingItem[];
  /** Everything this person may put on their own ring. */
  allowed: AiRingItem[];
  /** They keep a ring of their own (else the plant's). */
  own: boolean;
  /** The look the ring wears: their own if they kept one, else the plant's. */
  look: AiRingLook;
  /** They keep a look of their own. */
  ownLook: boolean;
}

/** What is open to this person on the ring: what shows on it, and what they
 *  may keep on it. */
export async function aiRingChoicesOf(user: User): Promise<AiRingItem[]> {
  const [aiOpen, settings] = await Promise.all([aiVisibleFor(user), getSettings()]);
  const [ids, reports] = aiOpen ? await Promise.all([quickIdsOf(user), quickReportsOf(user.id)]) : [[], []];
  // the saved reports' tile only for someone who saved one (the chat shows it then only)
  const tiles = ids.filter((id) => id !== "saved" || reports.length > 0);
  const perms = userPerms(user);
  // the pages their bar, drawer and tools menu list
  const pages = ringPagesFor({ hidden: hiddenTabsOf(user), line: ownLine(user), machinePlanning: settings.machinePlanning, isAdmin: user.isAdmin, isOwner: user.isOwner, perms, ai: aiOpen });
  return ringChoicesFor({ tiles, pages });
}

export async function aiRingFor(user: User): Promise<AiRingView | null> {
  if (!hasPerm(user, AI_RING_PERM)) return null;
  const [choices, settings, prefs] = await Promise.all([aiRingChoicesOf(user), getSettings(), getUserPrefs(user.id, [AI_RING_PREF_KEY, AI_RING_LOOK_PREF_KEY])]);
  const personal = prefs[AI_RING_PREF_KEY] ?? null;
  const tiles = ringTilesFor({ personal, plant: settings.aiRing, allowed: choices });
  return {
    tiles,
    kept: tiles,
    allowed: choices,
    own: parseAiRing(personal) !== null,
    look: ringLookFor({ personal: prefs[AI_RING_LOOK_PREF_KEY], plant: settings.aiRingLook }),
    ownLook: parseAiRingLook(prefs[AI_RING_LOOK_PREF_KEY]) !== null,
  };
}
