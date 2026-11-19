"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/db";
import { requireAdmin } from "@/lib/server/auth";
import { Prisma } from "@prisma/client";
import { inClockOrder, recordWindowsError, toRecordWindow, type RecordWindow } from "@/lib/domain/recordingSlot";
import { DEFAULTS } from "@/lib/domain/constants";
import { DEFAULT_AI_RING_LOOK, parseAiRingLook, validateAiRing } from "@/lib/domain/aiRing";

// Plant-wide settings: the switches on the Settings row (id 1), which also
// carries the lead times and capacity defaults.

export interface SettingsActionResult {
  ok: boolean;
  error?: string;
}

export async function setMachinePlanning(formData: FormData): Promise<SettingsActionResult> {
  const guard = await requireAdmin();
  if (guard.error) return { ok: false, error: guard.error };

  const on = formData.get("on") === "true";
  await prisma.settings.upsert({
    where: { id: 1 },
    create: {
      id: 1,
      leadCut: DEFAULTS.leadCut,
      leadWeld: DEFAULTS.leadWeld,
      capacityPerItem: DEFAULTS.capacityPerItem,
      dailyTarget: DEFAULTS.dailyTarget,
      machinePlanning: on,
    },
    update: { machinePlanning: on },
  });
  for (const p of ["/admin/settings", "/worklist/cut", "/worklist/welding", "/worklist/shotblast", "/worklist/painting", "/worklist/machines"]) revalidatePath(p);
  // the bar's Floor tab (the worklists) and the machine pages come and go with it
  revalidatePath("/", "layout");
  return { ok: true };
}

/** The hours the plant's two shifts and the "+OT" button are worth. Every
 *  man-hour the app counts — the shift log, a machine's crew, the day's
 *  capacity — is measured with these, so they are the planner's to set. */
export async function saveShiftHours(formData: FormData): Promise<SettingsActionResult> {
  const guard = await requireAdmin();
  if (guard.error) return { ok: false, error: guard.error };

  const read = (k: string, what: string): number | { error: string } => {
    const n = Number(String(formData.get(k) ?? "").trim());
    if (!Number.isFinite(n) || n < 0 || n > 24) return { error: `${what} must be between 0 and 24 hours.` };
    return Math.round(n * 100) / 100;
  };
  const short = read("shiftShortH", "The day shift");
  const long = read("shiftLongH", "The night shift");
  const overtime = read("overtimeH", "Day overtime");
  const nightOvertime = formData.has("nightOvertimeH") ? read("nightOvertimeH", "Night overtime") : undefined;
  for (const v of [short, long, overtime, nightOvertime]) if (typeof v === "object") return { ok: false, error: v.error };
  const hours = { shiftShortH: short as number, shiftLongH: long as number, overtimeH: overtime as number, ...(typeof nightOvertime === "number" ? { nightOvertimeH: nightOvertime } : {}) };
  if (hours.shiftShortH <= 0 || hours.shiftLongH <= 0) return { ok: false, error: "A shift has to be longer than nothing." };

  await prisma.settings.upsert({
    where: { id: 1 },
    create: {
      id: 1,
      leadCut: DEFAULTS.leadCut,
      leadWeld: DEFAULTS.leadWeld,
      capacityPerItem: DEFAULTS.capacityPerItem,
      dailyTarget: DEFAULTS.dailyTarget,
      ...hours,
    },
    update: hours,
  });
  // the day's man-hours are recomputed as they are read, so every screen that
  // shows them wants refreshing
  for (const p of ["/admin/settings", "/admin/workers", "/shifts", "/worklist/cut", "/worklist/welding", "/worklist/shotblast", "/worklist/painting", "/admin/standard-times"]) revalidatePath(p);
  return { ok: true };
}

/** The plant's recording windows (lib/domain/recordingSlot.ts): which shift
 *  and day a production record counts on by the time it is typed — or, with
 *  reset, back to the two the plant started with. It changes where records
 *  made from now on land; the ones already on the Daily log keep their day
 *  and shift (an admin corrects those there). */
export async function saveRecordWindows(formData: FormData): Promise<SettingsActionResult> {
  const guard = await requireAdmin();
  if (guard.error) return { ok: false, error: guard.error };

  let windows: RecordWindow[] | null = null;
  if (formData.get("reset") !== "1") {
    let raw: unknown;
    try {
      raw = JSON.parse(String(formData.get("windows") ?? ""));
    } catch {
      return { ok: false, error: "The recording windows could not be read — refresh the page." };
    }
    if (!Array.isArray(raw)) return { ok: false, error: "The recording windows could not be read — refresh the page." };
    const read = raw.map(toRecordWindow);
    if (!read.every((w): w is RecordWindow => w !== null)) return { ok: false, error: "Each window needs a start, an end, a shift and a day." };
    const error = recordWindowsError(read);
    if (error) return { ok: false, error };
    windows = inClockOrder(read);
  }
  const recordWindows = windows === null ? Prisma.DbNull : (windows as unknown as Prisma.InputJsonValue);
  await prisma.settings.upsert({
    where: { id: 1 },
    create: { id: 1, leadCut: DEFAULTS.leadCut, leadWeld: DEFAULTS.leadWeld, capacityPerItem: DEFAULTS.capacityPerItem, dailyTarget: DEFAULTS.dailyTarget, recordWindows },
    update: { recordWindows },
  });
  // every page that records shows where a figure typed now lands
  for (const p of ["/admin/settings", "/tracker", "/worklist/welding", "/worklist/shotblast", "/worklist/painting", "/worklist/bending"]) revalidatePath(p);
  return { ok: true };
}

/** The plant's AI ring (Settings → AI ring): its tiles, in order — or, with
 *  reset, its default eight. Each person sees only the ones their assistant
 *  can do, and may keep a ring of their own instead. */
export async function saveAiRingDefault(formData: FormData): Promise<SettingsActionResult> {
  const guard = await requireAdmin();
  if (guard.error) return { ok: false, error: guard.error };
  let value: string | null = null;
  if (formData.get("reset") !== "true") {
    const checked = validateAiRing(String(formData.get("tiles") ?? "").split(",").filter(Boolean));
    if ("error" in checked) return { ok: false, error: checked.error };
    value = checked.ids.join(",");
  }
  await prisma.settings.upsert({
    where: { id: 1 },
    create: { id: 1, leadCut: DEFAULTS.leadCut, leadWeld: DEFAULTS.leadWeld, capacityPerItem: DEFAULTS.capacityPerItem, dailyTarget: DEFAULTS.dailyTarget, aiRing: value },
    update: { aiRing: value },
  });
  // every page carries the ring
  revalidatePath("/", "layout");
  return { ok: true };
}

/** The look the plant's AI ring wears (Settings → AI ring). A person's own
 *  look, kept from the ring's Customize, stays theirs. */
export async function saveAiRingLook(formData: FormData): Promise<SettingsActionResult> {
  const guard = await requireAdmin();
  if (guard.error) return { ok: false, error: guard.error };
  const look = parseAiRingLook(String(formData.get("look") ?? ""));
  if (!look) return { ok: false, error: "Pick one of the ring's looks." };
  // the default is kept as nothing, like the default tiles
  const value = look === DEFAULT_AI_RING_LOOK ? null : look;
  await prisma.settings.upsert({
    where: { id: 1 },
    create: { id: 1, leadCut: DEFAULTS.leadCut, leadWeld: DEFAULTS.leadWeld, capacityPerItem: DEFAULTS.capacityPerItem, dailyTarget: DEFAULTS.dailyTarget, aiRingLook: value },
    update: { aiRingLook: value },
  });
  // every page carries the ring
  revalidatePath("/", "layout");
  return { ok: true };
}
