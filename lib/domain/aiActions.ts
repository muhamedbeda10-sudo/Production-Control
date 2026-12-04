// The assistant's approval cards (the AiAction rows): a change it prepared
// that a person approves with one tap, and the record of what it did. Pure —
// the statuses, how a card reads, how long it stays valid and how its outcome
// is told to the assistant at the person's next question.

import { factoryDayStart, dateFromDayNumber, dayNumber, parseISODate, toISODate } from "@/lib/domain/dates";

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
  result: string | null;
  error: string | null;
}

const isStatus = (s: string): s is AiActionStatus => (AI_ACTION_STATUSES as readonly string[]).includes(s);

/** A card waiting past its time is expired, whatever the row still says. */
export function actionStatus(a: Pick<StoredAction, "status" | "expiresAt">, now: Date): AiActionStatus {
  const s = isStatus(a.status) ? a.status : "failed";
  return s === "proposed" && a.expiresAt && a.expiresAt.getTime() <= now.getTime() ? "expired" : s;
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
  return {
    id: a.id, tool: a.tool, toolUseId: a.toolUseId, title: a.title, summary: a.summary, changes: changesOf(a.changes),
    risk: a.risk === "high" ? "high" : "low", status: actionStatus(a, now), expiresAtISO: a.expiresAt?.toISOString() ?? null,
    result: a.result, error: a.error,
  };
}

/** A card is valid until the end of the factory day it was made on (Beda, 04-12 Q11). */
export function actionExpiry(todayISO: string): Date {
  const d = parseISODate(todayISO);
  const next = d ? toISODate(dateFromDayNumber(dayNumber(d) + 1)) : todayISO;
  return factoryDayStart(next) ?? new Date(Date.now() + 86_400_000);
}

/** What the person decided on the assistant's cards since its last answer, for its next question — null when nothing. */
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
