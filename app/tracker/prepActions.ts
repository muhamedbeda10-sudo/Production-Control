"use server";

import { getCurrentUser, hasPerm, hiddenTabsOf, requirePerm } from "@/lib/server/auth";
import { canSeePath } from "@/lib/domain/tabs";
import { linePermKey } from "@/lib/domain/permissions";
import { lineParam } from "@/lib/domain/lines";
import { userMessage } from "@/lib/server/errors";
import { bomPrepHistory, setBomPrep } from "@/lib/server/bomPrep";
import { BOM_MAX, NOTE_MAX, bomPrepKey, isBomPrepState, type BomPrepEventView, type BomPrepState } from "@/lib/domain/bomPrep";

// The Plan Tracker's drawing & nesting mark beside a BOM (both lines): its
// history for whom sees that line's Plan Tracker (audit PERM-2), a new mark
// behind the line's own key (tracker.prep · lv.prep). Nothing here touches the
// orders or the Daily log.

type Fail = { ok: false; error: string };

const cleanBom = (bom: unknown): string | null => {
  if (typeof bom !== "string") return null;
  const key = bomPrepKey(bom);
  return key.length > 0 && key.length <= BOM_MAX ? key : null;
};

export async function bomPrepHistoryAction(lineRaw: unknown, bomRaw: unknown): Promise<{ ok: true; history: BomPrepEventView[]; canMark: boolean } | Fail> {
  const user = await getCurrentUser();
  if (!user) return { ok: false, error: "Sign in again." };
  const line = lineParam(lineRaw);
  const bom = cleanBom(bomRaw);
  if (!line || !bom) return { ok: false, error: "Pick a BOM." };
  if (!canSeePath(hiddenTabsOf(user), "/tracker", line)) return { ok: false, error: "This line's Plan Tracker is not opened for this account." };
  try {
    return { ok: true, history: await bomPrepHistory(line, bom), canMark: hasPerm(user, linePermKey(line, "prep")) };
  } catch (e) {
    return { ok: false, error: userMessage(e, "read the BOM's drawing & nesting") };
  }
}

export interface BomPrepForm {
  line: string;
  bom: string;
  state: BomPrepState;
  dateISO: string;
  note?: string | null;
}

export async function setBomPrepAction(form: BomPrepForm): Promise<{ ok: true; mark: BomPrepEventView } | Fail> {
  const line = lineParam(form?.line);
  if (!line) return { ok: false, error: "Pick a line." };
  const guard = await requirePerm(linePermKey(line, "prep"));
  if (guard.error || !guard.user) return { ok: false, error: guard.error ?? "Sign in again." };
  const bom = cleanBom(form?.bom);
  if (!bom) return { ok: false, error: "Pick a BOM." };
  if (!isBomPrepState(form?.state)) return { ok: false, error: "Pick what is ready." };
  if (typeof form.dateISO !== "string") return { ok: false, error: "Pick the day it was ready." };
  const note = typeof form.note === "string" ? form.note : null;
  if (note && note.length > NOTE_MAX) return { ok: false, error: `Keep the note under ${NOTE_MAX} characters.` };
  try {
    const r = await setBomPrep({ line, bom, state: form.state, dateISO: form.dateISO, note }, guard.user);
    return { ok: true, mark: r.mark };
  } catch (e) {
    return { ok: false, error: userMessage(e, "mark the BOM's drawing & nesting") };
  }
}
