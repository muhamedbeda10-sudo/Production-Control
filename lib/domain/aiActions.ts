// The assistant's approval cards (the AiAction rows): a change it prepared
// that a person approves with one tap, and the record of what it did. Pure —
// the statuses, how a card reads, how long it stays valid and how its outcome
// is told to the assistant at the person's next question.

import { factoryDayStart } from "@/lib/domain/dates";
import { addDaysISO } from "@/lib/domain/dateSlicer";

export const AI_ACTION_STATUSES = ["proposed", "executing", "executed", "failed", "rejected", "stale", "expired", "undone"] as const;
export type AiActionStatus = (typeof AI_ACTION_STATUSES)[number];

export const AI_ACTION_STATUS_LABEL: Readonly<Record<AiActionStatus, string>> = {
  proposed: "Waiting for your approval",
  executing: "Running",
  executed: "Done",
  failed: "Failed",
  rejected: "Rejected",
  stale: "Out of date — the data changed",
  expired: "Expired",
  undone: "Undone",
};

/** A status as the Change history says it happened. */
export const AI_ACTION_DONE_WORDS: Readonly<Record<AiActionStatus, string>> = {
  proposed: "Proposed", executing: "Approved", executed: "Done", failed: "Approved, failed", rejected: "Rejected",
  stale: "Not run, the data changed", expired: "Expired", undone: "Undone",
};

/** A card left running past this long never reported back (a restart in the middle). */
export const STUCK_MS = 10 * 60_000;
export const STUCK_ERROR = "The change did not report back — check the screen it was made on before trying again.";

/** One line of what a card changes: what it is now and what it becomes. */
export interface AiActionChange {
  label: string;
  before?: string | null;
  after: string;
}

/** A card as the chat shows it. */
export interface AiActionCard {
  id: number;
  tool: string;
  /** The model's call that proposed it — places the card under its answer. */
  toolUseId: string | null;
  title: string;
  summary: string;
  changes: AiActionChange[];
  risk: "low" | "high";
  status: AiActionStatus;
  expiresAtISO: string | null;
  result: string | null;
  error: string | null;
}

interface StoredAction {
  id: number;
  tool: string;
  toolUseId: string | null;
  title: string;
  summary: string;
  changes: unknown;
  risk: string;
  status: string;
  expiresAt: Date | null;
  decidedAt?: Date | null;
  result: string | null;
  error: string | null;
}

const isStatus = (s: string): s is AiActionStatus => (AI_ACTION_STATUSES as readonly string[]).includes(s);

/** A card as it stands now, whatever the row still says: waiting past its day → expired; running past
 *  STUCK_MS → failed (it never reported back). Read-only — a tap writes it down (decideAiAction). */
export function actionStatus(a: Pick<StoredAction, "status" | "expiresAt" | "decidedAt">, now: Date): AiActionStatus {
  const s = isStatus(a.status) ? a.status : "failed";
  if (s === "proposed" && a.expiresAt && a.expiresAt.getTime() <= now.getTime()) return "expired";
  if (s === "executing" && a.decidedAt && now.getTime() - a.decidedAt.getTime() > STUCK_MS) return "failed";
  return s;
}

function changesOf(v: unknown): AiActionChange[] {
  if (!Array.isArray(v)) return [];
  return v.flatMap((c) => {
    if (!c || typeof c !== "object") return [];
    const o = c as Record<string, unknown>;
    if (typeof o.label !== "string" || typeof o.after !== "string") return [];
    return [{ label: o.label, after: o.after, ...(typeof o.before === "string" ? { before: o.before } : {}) }];
  });
}

export function actionCard(a: StoredAction, now: Date): AiActionCard {
  const status = actionStatus(a, now);
  return {
    id: a.id, tool: a.tool, toolUseId: a.toolUseId, title: a.title, summary: a.summary, changes: changesOf(a.changes),
    risk: a.risk === "high" ? "high" : "low", status, expiresAtISO: a.expiresAt?.toISOString() ?? null,
    result: a.result, error: a.error ?? (status === "failed" && a.status === "executing" ? STUCK_ERROR : null),
  };
}

/** A card is valid until the end of the factory day it was made on (Beda, 04-12 Q11). */
export function actionExpiry(todayISO: string): Date {
  return factoryDayStart(addDaysISO(todayISO, 1)) ?? new Date(Date.now() + 86_400_000);
}

/** What the person decided on the assistant's cards since its last answer, for its next question — null when nothing.
 *  `status` is the card's as it stands (actionStatus). */
export function actionsReport(rows: readonly Pick<StoredAction, "id" | "title" | "status" | "result" | "error">[]): string | null {
  if (rows.length === 0) return null;
  const said = (a: (typeof rows)[number]) => {
    if (a.status === "executed") return `approved and done${a.result ? ` — ${a.result}` : ""}`;
    if (a.status === "failed") return `approved, but it failed${a.error ? ` — ${a.error}` : ""}`;
    if (a.status === "stale") return `not run: the data it was made on changed${a.error ? ` (${a.error})` : ""}; propose it again if it is still wanted`;
    if (a.status === "rejected") return "rejected by the person";
    if (a.status === "expired") return "expired without a decision";
    return a.status;
  };
  return ["Since your last answer, your approval cards:", ...rows.map((a) => `- #${a.id} ${a.title}: ${said(a)}.`)].join("\n");
}

/** The statuses a person's decision ends in — told to the assistant once. */
export const DECIDED_STATUSES: readonly AiActionStatus[] = ["executed", "failed", "rejected", "stale", "expired"];
