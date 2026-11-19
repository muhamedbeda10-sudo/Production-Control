// The CONSUMABLES tab — the store's log of what it hands out to the shop
// floor. Pure rules only (the department vocabulary, the quantities and texts
// typed in, the log's period); the database side is lib/server/consumables.ts.

import { WORKER_SECTIONS, sectionLabel } from "./workerSections";
import { addDaysISO, clampISO } from "./dateSlicer";
import { parseISODate } from "./dates";
import { formatDate } from "./format";

export const CONSUMABLE_LIMITS = {
  item: 120,
  department: 60,
  notes: 500,
  /** More than a million of anything in one hand-out is a typo. */
  qtyMax: 1_000_000,
  qtyDecimals: 3,
} as const;

/** Collapse runs of whitespace (including line breaks) to one space. */
export function cleanText(v: unknown): string {
  return String(v ?? "").replace(/\s+/g, " ").trim();
}

/** A positive quantity with at most three decimals ("2", "0.5", "12.125").
 *  Returns the number, or the message to show. */
export function parseQty(raw: unknown): { qty?: number; error?: string } {
  const s = cleanText(raw);
  if (s === "") return { error: "Enter the quantity." };
  if (!/^(\d+(\.\d*)?|\.\d+)$/.test(s)) return { error: "The quantity must be a number." };
  const decimals = s.includes(".") ? s.split(".")[1].length : 0;
  if (decimals > CONSUMABLE_LIMITS.qtyDecimals) return { error: `The quantity takes at most ${CONSUMABLE_LIMITS.qtyDecimals} decimals.` };
  const qty = Number(s);
  if (!Number.isFinite(qty) || qty <= 0) return { error: "The quantity must be more than zero." };
  if (qty > CONSUMABLE_LIMITS.qtyMax) return { error: `The quantity cannot exceed ${CONSUMABLE_LIMITS.qtyMax.toLocaleString("en-US")}.` };
  return { qty };
}

// ---- who a hand-out is for ----
//
// One worker (the usual), several named workers at once, or a whole
// department — the store handing a section its week's gloves in one go.
// A group row keeps the workers it was for (the department's active workers
// at work that day, for a whole department) so the per-person limits can
// give each his share, and the count does not drift as people come and go.

export const RECIPIENT_SCOPES = ["worker", "workers", "department"] as const;
export type RecipientScope = (typeof RECIPIENT_SCOPES)[number];

/** How a group row reads in the log: "Whole Welding TX (12)", or "3 workers:
 *  Sayed, Ali, Hassan" (the first names, then "+2"). */
export function groupLabel(scope: Exclude<RecipientScope, "worker">, department: string, workers: readonly { name: string }[]): string {
  if (scope === "department") return `Whole ${departmentLabel(department)} (${workers.length})`;
  const names = workers.map((w) => w.name);
  const shown = names.slice(0, 3).join(", ");
  return `${workers.length} workers: ${shown}${names.length > 3 ? ` +${names.length - 3}` : ""}`;
}

/** The workers each worker section has — its active workers on the list,
 *  those on leave included (a department's limit follows its staff, not who
 *  came in today). A per-person limit is times this number. */
export function departmentWorkers<W extends { active: boolean; sections: readonly string[] }>(workers: readonly W[]): Map<string, number> {
  const m = new Map<string, number>();
  for (const w of workers) {
    if (!w.active) continue;
    for (const s of new Set(w.sections)) m.set(s, (m.get(s) ?? 0) + 1);
  }
  return m;
}

const fold = (s: string) => cleanText(s).toLowerCase();

/**
 * What a department is stored as. A worker section is stored by its code,
 * whether it was picked or typed by its name ("welding tx" → WeldingTX); a
 * department already used is stored in the spelling it was first used with
 * ("maintenance" → "Maintenance"), so the dropdown does not grow a twin for
 * every way it can be typed. Anything else is new and stored as typed.
 */
export function resolveDepartment(typed: string, knownCustom: readonly string[]): string {
  const t = fold(typed);
  const section = WORKER_SECTIONS.find((s) => s.code.toLowerCase() === t || s.label.toLowerCase() === t);
  if (section) return section.code;
  return knownCustom.find((d) => fold(d) === t) ?? cleanText(typed);
}

/** The department the hand-outs entered before with a recipient on no
 *  worker sit under — the value stored on them, kept as they were filed. */
export const NOT_LINKED = "Not linked (delivery)";

/** The stored source of the hand-outs entered from the store's delivery vouchers
 *  before — kept as they were entered, never corrected here. */
export const DELIVERY_SOURCE = "delivery";

/** A department's name on screen: a section's label, or the typed name
 *  ("Not linked" for the stored NOT_LINKED). */
export function departmentLabel(department: string): string {
  return department === NOT_LINKED ? "Not linked" : sectionLabel(department);
}

const TIME_FMT = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Africa/Cairo",
  year: "numeric", month: "2-digit", day: "2-digit",
  hour: "2-digit", minute: "2-digit", hourCycle: "h23",
});

/** "28/09/2026 14:05" — the moment as the factory's clock showed it. */
export function factoryDateTimeLabel(at: Date): string {
  const p = Object.fromEntries(TIME_FMT.formatToParts(at).map((x) => [x.type, x.value]));
  return `${p.day}/${p.month}/${p.year} ${p.hour}:${p.minute}`;
}

// ---- who may change a saved row, and the versions kept of it ----

/** The row as a revision keeps it — before and after each change. A group
 *  row has workerId 0, no emp ID, and its label ("Whole Welding TX (12)") as
 *  the name: its workers are fixed when it is recorded and never edited. */
export interface ConsumableSnapshot {
  item: string;
  qty: number;
  department: string;
  workerId: number;
  workerEmpId: string;
  workerName: string;
  notes: string | null;
  /** The catalogue item; null for a typed item. Absent on revisions written
   *  before the catalogue existed. */
  itemId?: number | null;
}

/** An admin edits any row; someone holding consumables.edit edits the rows he
 *  recorded himself — his own mistakes, not a colleague's. A row whose
 *  recorder's account is gone is the admin's. */
export function canEditIssue(
  user: { id: number; isAdmin: boolean; canRecord: boolean },
  issue: { recordedById: number | null; source?: string }
): boolean {
  // a hand-out entered from the store's delivery vouchers is kept as it was entered
  if (issue.source === DELIVERY_SOURCE) return false;
  if (user.isAdmin) return true;
  return user.canRecord && issue.recordedById !== null && issue.recordedById === user.id;
}

/** The same hand-out, field for field (the worker by id — his name on the
 *  list may have changed since). */
export function sameSnapshot(a: ConsumableSnapshot, b: ConsumableSnapshot): boolean {
  return a.item === b.item && a.qty === b.qty && a.department === b.department && a.workerId === b.workerId && (a.notes ?? null) === (b.notes ?? null)
    && (a.itemId ?? null) === (b.itemId ?? null);
}

// ---- the catalogue pick ----

/** How an item name compares: case, spacing and the × / x of a size
 *  ("115×6×22.23" = "115x6x22.23") do not count. */
export function foldItemName(s: string): string {
  return cleanText(s).toLowerCase().replace(/×/g, "x").replace(/\s*x\s*/g, "x");
}

/**
 * The catalogue item a typed or pasted item names: by its name, by its code,
 * or as the dropdown used to show it ("Cleaning Cloth · C-CON-CLEAN-CLOTH").
 * Only the items offered count (the active ones, and for a correction the
 * row's own retired one); null when the text names none of them — it is
 * recorded as typed, with no limit counting it.
 */
export function matchCatalogueItem<C extends { id: number; name: string; code: string | null }>(text: string, catalogue: readonly C[]): C | null {
  const t = foldItemName(text);
  if (!t) return null;
  const tries = [t, ...t.split("·").map((x) => x.trim()).filter(Boolean)];
  for (const x of tries) {
    const byName = catalogue.find((c) => foldItemName(c.name) === x);
    if (byName) return byName;
    const byCode = catalogue.find((c) => c.code !== null && foldItemName(c.code) === x);
    if (byCode) return byCode;
  }
  return null;
}

/** The most hand-outs a link opens the log on (?ids=). */
export const LOG_IDS_MAX = 300;

/** The hand-outs a link opens the log on: ?ids=12,15,… — whole positive
 *  numbers, at most LOG_IDS_MAX; null when none reads. */
export function readLogIds(raw: unknown): number[] | null {
  if (typeof raw !== "string" || !raw) return null;
  const ids = [...new Set(raw.split(",").map((x) => Number(x.trim())).filter((n) => Number.isInteger(n) && n > 0))].slice(0, LOG_IDS_MAX);
  return ids.length ? ids : null;
}

/** How far back the consumables' slicer reaches — a year of hand-outs. */
export const CONSUMABLES_HISTORY_DAYS = 365;

/** The period the log and the dashboard read from ?from=&to= — today when
 *  none is given, the right way round, held to the last year and today —
 *  with the words and the file-name stamp for it. */
export function consumablesPeriod(sp: { from?: unknown; to?: unknown }, todayISO: string): { from: string; to: string; min: string; label: string; stamp: string } {
  const min = addDaysISO(todayISO, -CONSUMABLES_HISTORY_DAYS);
  const valid = (s: unknown) => (typeof s === "string" && parseISODate(s) ? clampISO(s, min, todayISO) : null);
  let from = valid(sp.from) ?? todayISO;
  let to = valid(sp.to) ?? todayISO;
  if (from > to) [from, to] = [to, from];
  const label = from === to ? (from === todayISO ? "today" : `on ${formatDate(from)}`) : `from ${formatDate(from)} to ${formatDate(to)}`;
  return { from, to, min, label, stamp: from === to ? from : `${from}_to_${to}` };
}
