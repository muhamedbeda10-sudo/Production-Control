"use server";

import { requireCan, userCan } from "@/lib/server/access";
import { lineParam } from "@/lib/domain/lines";
import { userMessage } from "@/lib/server/errors";
import { bomPrepHistory, setBomPrep } from "@/lib/server/bomPrep";
import { BOM_MAX, NOTE_MAX, bomPrepKey, isBomPrepState, type BomPrepEventView, type BomPrepState } from "@/lib/domain/bomPrep";

// The Plan Tracker's drawing & nesting mark beside a BOM (both lines): its
// history for whom sees that line's Plan Tracker (audit PERM-2), a new mark
// behind the line's own key as well (tracker.prep · lv.prep · mb.prep; the
// access matrix: tracker.read / prep.mark). Nothing here touches the orders or
// the Daily log.

type Fail = { ok: false; error: string };

const cleanBom = (bom: unknown): string | null => {
  if (typeof bom !== "string") return null;
  const key = bomPrepKey(bom);
  return key.length > 0 && key.length <= BOM_MAX ? key : null;
};

export async function bomPrepHistoryAction(lineRaw: unknown, bomRaw: unknown): Promise<{ ok: true; history: BomPrepEventView[]; canMark: boolean } | Fail> {
  const line = lineParam(lineRaw);
  const gate = await requireCan("tracker.read", line);
  if (!gate.ok) return { ok: false, error: gate.error };
  const bom = cleanBom(bomRaw);
  if (!line || !bom) return { ok: false, error: "Pick a BOM." };
  try {
    return { ok: true, history: await bomPrepHistory(line, bom), canMark: userCan(gate.user, "prep.mark", line) };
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
  const guard = await requireCan("prep.mark", line);
  if (!guard.ok) return { ok: false, error: guard.error };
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
