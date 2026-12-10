"use server";

import { getCurrentUser } from "@/lib/server/auth";
import { recordGroupOutput, recordOutput } from "@/app/worklist/actions";
import { recordLvPhotoOutput } from "@/app/lv/actions";
import { photoDeptsOf, photoOrders } from "@/lib/server/photoOutput";
import { getPlanWindows, getSettings } from "@/lib/server/data";
import { findPlanForDate } from "@/lib/domain/findPlan";
import { parseISODate, factoryDayISO } from "@/lib/domain/dates";
import { SHIFT_REQUIRED, recordShift } from "@/lib/domain/recordingSlot";
import { PHOTO_MAX_IMAGES, PHOTO_MAX_ROWS, photoDept, photoDeptLabel, photoItem, photoRowIssue, photoScope, resolvePhotoTarget, type PhotoLine } from "@/lib/domain/photoOutput";
import { dayRecordedRows, noteImport, ownImportIds, priorImports, sealedFileRef } from "@/lib/server/importFiles";
import { addOnTopRefusal, createTopUp, onDayOf, recordedOn, topUpNote, type ImportFileRef, type TopUpLine } from "@/lib/domain/importGuard";
import type { Ahead } from "@/lib/domain/groupSpread";

// The photo's rows as the person checked them in the Plan Tracker's popup
// (components/PhotoOutputReader.tsx), each recorded on its own, on the day
// the person picked for it, behind its department's (stage's) own key:
//   - a row naming an MO goes on that order — on the transformers through
//     the Floor's write (recordOutput: the hold, the chain, the lock, and the
//     fill order asked about first);
//   - a row naming a BOM is spread over the BOM's open orders exactly as the
//     tracker's merged row spreads them — on the transformers the weekly
//     plans' MOs first, the oldest week first, in the fill order
//     (recordGroupOutput, `source` "photo"); on the panels down the plan
//     sheet (recordLvPhotoOutput).
// A row refused keeps its reason; the rows recorded before it stand.
//
// A row ADDS pieces, so the same sheet saved twice would count twice. It does
// not (lib/domain/importGuard.ts): a row only brings its day's total for its
// order (or BOM), component and stage up to the sheet's own figure — the
// pieces the day already holds, from this photo, another photo of the sheet
// or the Floor, are not added again. "Add on top" (`onDay` "add") adds them
// all on purpose; on a photo already saved from, that is an admin's alone.
// Every save is kept with the photo's hash (ImportFile).

export interface PhotoSaveRow {
  key: string;
  /** The MO or the BOM, as read or typed. */
  target: string;
  item: string;
  dept: string;
  qty: number;
  /** The day the pieces count on, YYYY-MM-DD. */
  dayISO: string;
  /** The person confirmed recording ahead of the BOM's fill order. */
  outOfOrder?: boolean;
  /** The photo (sheet) it was read off, counted from 0. */
  sheet?: number;
}

/** What a save says besides its rows. */
export interface PhotoSaveOptions {
  /** "add": the rows go on top of what their day holds; else only what the day does not hold yet. */
  onDay?: string;
  /** The photos the rows were read off, in the sheets' order: each one's hash, name, and the row an earlier save of this popup made. */
  files?: unknown[];
  /** The rows already saved from this popup: part of the sheets' totals, already in the days' figures. */
  done?: Pick<PhotoSaveRow, "target" | "item" | "dept" | "qty" | "dayISO">[];
  /** The shift the rows go on (day | night), picked by the person (spec #130). */
  shift?: string;
}

export interface PhotoSaveResult {
  key: string;
  ok: boolean;
  error?: string;
  outOfOrder?: Ahead[];
  note?: string;
  /** The pieces the row added — 0 when its day already held them. */
  added?: number;
}

export async function savePhotoOutput(rows: PhotoSaveRow[], lineIn: PhotoLine = "TR", opts: PhotoSaveOptions = {}): Promise<{ ok: boolean; error?: string; results: PhotoSaveResult[]; importIds?: (number | null)[] }> {
  const line: PhotoLine = lineIn === "LV" ? "LV" : "TR";
  const user = await getCurrentUser();
  if (!user) return { ok: false, error: "You are not logged in — refresh the page.", results: [] };
  const depts = photoDeptsOf(user, line);
  if (depts.length === 0) return { ok: false, error: `You record no ${line === "LV" ? "LV stage" : "department"}.`, results: [] };
  if (!Array.isArray(rows) || rows.length === 0) return { ok: false, error: "Nothing to save.", results: [] };
  if (rows.length > PHOTO_MAX_ROWS) return { ok: false, error: `At most ${PHOTO_MAX_ROWS} rows at once.`, results: [] };
  // a sheet's production goes on the shift picked
  const shift = recordShift(opts?.shift);
  if (!shift) return { ok: false, error: SHIFT_REQUIRED, results: [] };

  // the photos, and whether each was saved from before (this popup's own earlier save aside)
  const onDay = onDayOf(opts?.onDay);
  const files: (ImportFileRef | null)[] = (Array.isArray(opts?.files) ? opts.files : []).slice(0, PHOTO_MAX_IMAGES).map((x) => sealedFileRef(x, user.id));
  const named = files.filter((f): f is ImportFileRef => f !== null);
  const own = await ownImportIds("photo", named, user.id);
  const prior = await priorImports("photo", named.map((f) => f.sha256), own);
  for (const [i, f] of files.entries()) {
    const onTop = f ? addOnTopRefusal(prior.get(f.sha256) ?? [], { isAdmin: user.isAdmin, onDay }, files.length > 1 ? `photo (sheet ${i + 1})` : "photo") : null;
    if (onTop) return { ok: false, error: onTop, results: [] };
  }

  const [orders, windows, settings] = await Promise.all([photoOrders(line), getPlanWindows(), getSettings()]);
  const todayISO = factoryDayISO(new Date());
  // each row held to its checks first; those that pass are topped up against what their day holds
  const checked = rows.map((r) => {
    const key = String(r?.key ?? "");
    const target = String(r?.target ?? "").trim();
    const item = line === "LV" ? "" : photoItem(r?.item);
    const dept = photoDept(r?.dept, line);
    const qty = Number(r?.qty);
    const dayISO = String(r?.dayISO ?? "");
    const sheet = Number.isInteger(r?.sheet) && r.sheet! >= 0 ? r.sheet! : 0;
    const date = parseISODate(dayISO);
    const issue = photoRowIssue({ target, item, dept, qty }, orders, depts, line)
      ?? (!date ? "Pick the day." : dayISO > todayISO ? "The day is after today — production is recorded on a day it was made." : null);
    const t = issue ? null : resolvePhotoTarget(target, orders);
    return { key, item, dept, qty, dayISO, sheet, date, issue, t, outOfOrder: !!r?.outOfOrder };
  });
  const lineOf = (r: (typeof checked)[number]): TopUpLine => ({ key: r.key, scope: photoScope(r.t!, r.dayISO, r.dept, r.item, line), qty: r.qty });
  const good = checked.filter((r) => !r.issue && r.t);
  const doneLines = (Array.isArray(opts?.done) ? opts.done : []).slice(0, PHOTO_MAX_ROWS).flatMap((d) => {
    const t = resolvePhotoTarget(String(d?.target ?? "").trim(), orders);
    const dayISO = String(d?.dayISO ?? "");
    const qty = Number(d?.qty);
    return t && parseISODate(dayISO) && Number.isFinite(qty) && qty > 0 ? [{ scope: photoScope(t, dayISO, photoDept(d?.dept, line), line === "LV" ? "" : photoItem(d?.item), line), qty }] : [];
  });
  const recorded = await dayRecordedRows([...good.map((r) => r.dayISO), ...doneLines.map((d) => d.scope.dayISO)]);
  const topUp = createTopUp(good.map(lineOf), doneLines, (sc) => recordedOn(recorded, sc, shift), onDay);

  const results: PhotoSaveResult[] = [];
  for (const r of checked) {
    if (r.issue || !r.t || !r.date) { results.push({ key: r.key, ok: false, error: r.issue ?? "Pick the order." }); continue; }
    const t = r.t;
    const l = lineOf(r);
    const up = topUp.plan(l);
    if (up.add <= 0) { results.push({ key: r.key, ok: true, added: 0, note: `already on the Daily log for ${r.dayISO} (${up.held}) — nothing added` }); continue; }
    const note = topUpNote(r.qty, up, onDay);
    const fd = new FormData();
    fd.set("date", r.dayISO);
    fd.set("shift", shift);
    fd.set("bom", t.bom);
    fd.set("qty", String(up.add));
    fd.set("source", "photo");
    if (up.holds !== null) fd.set("dayHolds", String(up.holds));
    if (note) fd.set("importNote", note);
    let res: { ok: boolean; error?: string; outOfOrder?: Ahead[] };
    if (line === "LV") {
      fd.set("stage", r.dept);
      fd.set("mos", t.mos.join(","));
      fd.set("dayScope", t.kind);
      res = await recordLvPhotoOutput(fd);
    } else {
      fd.set("dept", r.dept);
      fd.set("item", r.item);
      if (t.kind === "mo") {
        // the plan the day falls in — as a tracker cell's (ahead-of-plan work
        // falls back to the newest plan, then the setup bucket 0)
        const planNo = findPlanForDate(windows, r.date, settings.leadCut) ?? (windows.length ? Math.max(...windows.map((w) => w.planNo)) : 0);
        fd.set("mo", t.code);
        fd.set("planNo", String(planNo));
        if (r.outOfOrder) fd.set("outOfOrder", "1");
        res = await recordOutput(fd);
      } else {
        fd.set("mos", t.mos.join(","));
        res = await recordGroupOutput(fd);
      }
    }
    if (res.ok) topUp.wrote(l, up.add);
    results.push({ key: r.key, ok: res.ok, ...(res.error ? { error: res.error } : {}), ...(res.outOfOrder ? { outOfOrder: res.outOfOrder } : {}), ...(res.ok ? { added: up.add, ...(note ? { note } : {}) } : {}) });
  }

  // each photo's save, kept with its hash: the same photo picked again says who saved from it and when
  const importIds: (number | null)[] = [];
  for (const [i, f] of files.entries()) {
    const mine = checked.filter((r) => r.sheet === i && results.some((x) => x.key === r.key && x.ok && x.added !== 0));
    if (!f || mine.length === 0) { importIds.push(f?.importId ?? null); continue; }
    const about = `${line === "LV" ? "LV · " : ""}${photoDeptLabel(line, mine[0].dept)} · ${[...new Set(mine.map((r) => r.dayISO))].join(", ")}`;
    importIds.push(await noteImport({ kind: "photo", file: f, own, line, about, lines: mine.length, again: (prior.get(f.sha256) ?? []).length > 0 && onDay === "add", user }));
  }
  return { ok: results.every((x) => x.ok), results, importIds };
}
