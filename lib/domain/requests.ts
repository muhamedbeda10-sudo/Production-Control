// Requests (#998, Beda 16-12): what management asks of Beda (an email, a message), one row each. The words of its
// kinds, priorities and statuses, what a number it names is (an MO, an SOI, an FG), and when it is overdue. Pure.

import { PRODUCT_LINES, type ProductLine } from "./lines";

export const REQUEST_KINDS = [
  { id: "explain", label: "Explain / status", hint: "Explain a delay, give each unit's status and dates" },
  { id: "action", label: "Immediate action", hint: "Act now and report the outcome" },
  { id: "info", label: "For information", hint: "FYI: nothing to answer" },
  { id: "plan", label: "Plan / coordination", hint: "Include a team, share a plan, coordinate" },
  { id: "supply", label: "Supply / receiving", hint: "When units or material arrive" },
  { id: "design", label: "Design", hint: "A design or a drawing to confirm" },
  { id: "other", label: "Other", hint: "Anything else" },
] as const;
export type RequestKind = (typeof REQUEST_KINDS)[number]["id"];

export const REQUEST_PRIORITIES = [
  { id: "high", label: "High" },
  { id: "normal", label: "Normal" },
  { id: "low", label: "Low" },
] as const;
export type RequestPriority = (typeof REQUEST_PRIORITIES)[number]["id"];

export const REQUEST_STATUSES = [
  { id: "new", label: "New", tone: "warning" },
  { id: "doing", label: "In progress", tone: "info" },
  { id: "answered", label: "Answered", tone: "success" },
  { id: "closed", label: "Closed", tone: "neutral" },
] as const;
export type RequestStatus = (typeof REQUEST_STATUSES)[number]["id"];

const ids = <T extends { id: string }>(xs: readonly T[]) => xs.map((x) => x.id) as [T["id"], ...T["id"][]];
export const REQUEST_KIND_IDS = ids(REQUEST_KINDS);
export const REQUEST_PRIORITY_IDS = ids(REQUEST_PRIORITIES);
export const REQUEST_STATUS_IDS = ids(REQUEST_STATUSES);

const labelOf = <T extends { id: string; label: string }>(xs: readonly T[], id: string) => xs.find((x) => x.id === id)?.label ?? id;
export const requestKindLabel = (id: string) => labelOf(REQUEST_KINDS, id);
export const requestPriorityLabel = (id: string) => labelOf(REQUEST_PRIORITIES, id);
export const requestStatusLabel = (id: string) => labelOf(REQUEST_STATUSES, id);
export const requestStatusTone = (id: string) => REQUEST_STATUSES.find((s) => s.id === id)?.tone ?? "neutral";

/** Still waiting on Beda: new or in progress. */
export const isOpenRequest = (status: string) => status === "new" || status === "doing";

/** An open request whose due day has passed (`today` and `due` ISO days). */
export const isOverdue = (r: { status: string; due: string | null }, today: string) => isOpenRequest(r.status) && !!r.due && r.due < today;
/** An open request due today or before: what the morning alert names. */
export const isDueBy = (r: { status: string; due: string | null }, today: string) => isOpenRequest(r.status) && !!r.due && r.due <= today;

/** What a number a request names is: an MO (…/MO/…), an SOI (S01433-10), an FG / transformer code (FG-…, TX-…), else other. */
export type RefKind = "mo" | "soi" | "fg" | "bom" | "other";
export const REF_KIND_LABEL: Record<RefKind, string> = { mo: "MO", soi: "SOI", fg: "FG", bom: "BoM", other: "Number" };

/** A number as kept: trimmed, single spaces, upper case. */
export const refText = (ref: string) => ref.trim().replace(/\s+/g, " ").toUpperCase();

export function refKindOf(ref: string): RefKind {
  const r = refText(ref);
  if (/\/MO\//.test(r)) return "mo";
  if (/^S\d{4,}(-\d+)?$/.test(r)) return "soi";
  if (/^(FG|TX)-/.test(r)) return "fg";
  if (/^\d{5}E\d+M\d+$/.test(r)) return "bom"; // a TR BoM: 44004E13M12 (#1037)
  return "other";
}

/** The numbers of a request: each kept once, in the order given, empty ones left out. */
export function refsOf(refs: readonly string[]): string[] {
  const out: string[] = [];
  for (const r of refs.map(refText)) if (r && !out.includes(r)) out.push(r);
  return out;
}

/** The lines named, each once, in the app's order. */
export const linesOf = (lines: readonly string[]): ProductLine[] => PRODUCT_LINES.filter((l) => lines.includes(l));

/** The morning alert's words (#998): the open requests due today or overdue, the most overdue first; "" when none. */
export function requestsDueMarkdown(rows: readonly { id: number; fromName: string; subject: string; due: string | null; status: string; priority: string }[], today: string): string {
  const due = rows.filter((r) => isDueBy(r, today)).sort((a, b) => (a.due! < b.due! ? -1 : a.due! > b.due! ? 1 : a.id - b.id));
  return due.map((r) => `- #${r.id} ${r.subject} (${r.fromName}) · ${r.due === today ? "due today" : `overdue since ${r.due}`}${r.priority === "high" ? " · high" : ""} · ${requestStatusLabel(r.status)}`).join("\n");
}
