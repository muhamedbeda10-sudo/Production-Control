// The inbox's words — pure, for the page and the server alike.

import { factoryDayISO, factoryDaysBefore } from "./dates";
import { formatDate } from "./format";

/** An inbox item's title and body, at most (characters) — what the server
 *  cuts to, and what a sender is told before it tries. */
export const INBOX_TITLE_MAX = 200;
export const INBOX_BODY_MAX = 60_000;

export const INBOX_KINDS = ["report", "message", "suggestion", "task"] as const;
export type InboxKind = (typeof INBOX_KINDS)[number];

export const INBOX_KIND_LABEL: Record<InboxKind, string> = {
  report: "Report",
  message: "Message",
  suggestion: "Suggestion",
  task: "Task",
};

/** The inbox's tabs: what reaches a person (messages, changes to approve),
 *  the reports written for them, and their tasks. */
export const INBOX_TABS = ["alerts", "reports", "tasks"] as const;
export type InboxTab = (typeof INBOX_TABS)[number];

export const INBOX_TAB_LABEL: Record<InboxTab, string> = {
  alerts: "Alerts",
  reports: "Reports",
  tasks: "Tasks",
};

/** The kinds each tab lists. A task's news is read on the task itself. */
export const TAB_KINDS: Record<InboxTab, readonly InboxKind[]> = {
  alerts: ["message", "suggestion"],
  reports: ["report"],
  tasks: ["task"],
};

export function tabOfKind(kind: InboxKind): InboxTab {
  return kind === "report" ? "reports" : kind === "task" ? "tasks" : "alerts";
}

export const isInboxTab = (s: string): s is InboxTab => (INBOX_TABS as readonly string[]).includes(s);

/** A notification's one or two lines out of a Markdown body: no chart
 *  blocks, no table rules, no Markdown marks, the whitespace folded. */
export function inboxPreview(markdown: string, max = 180): string {
  const text = markdown
    .replace(/```[\s\S]*?```/g, " ")
    .split("\n")
    .filter((l) => !/^\s*\|?\s*:?-{2,}/.test(l))
    .join(" ")
    .replace(/!\[[^\]]*\]\([^)]*\)/g, "")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/[#>*_`|~]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text;
}

/** What the bar's poll says of a person's inbox: how much is not read, and
 *  the newest unread item (0 for none) — a new item and one read since the
 *  last look show up even when the count stays the same. */
export interface InboxHead {
  unread: number;
  latestId: number;
}

export const NO_INBOX_HEAD: InboxHead = { unread: 0, latestId: 0 };

/** Something came or was read since `a` was told. */
export const headChanged = (a: InboxHead, b: InboxHead): boolean => a.unread !== b.unread || a.latestId !== b.latestId;

/** An unread item as it pops up on the screen — once, for a few seconds. */
export interface InboxPopupItem {
  id: number;
  kind: InboxKind;
  title: string;
  /** The body as a line or two of plain text. */
  preview: string;
  fromName: string | null;
  createdAt: string;
  /** A task's news: the task it is about. */
  taskId: number | null;
}

/** The popup cards on the screen at most — the rest waits under the bell. */
export const INBOX_POPUP_SHOWN = 3;
export const INBOX_POPUP_PREVIEW = 140;

/** How long a popup card stays before it goes away by itself, and how long
 *  it stays at least once the pointer or the keyboard leaves it (ms). */
export const INBOX_POPUP_SHOW_MS = 12_000;
export const INBOX_POPUP_LINGER_MS = 4_000;

/** A popup card on the screen, and when it goes away (ms since the epoch). */
export interface InboxPopupCard {
  item: InboxPopupItem;
  until: number;
}

/** The items that have not had their turn on the screen: newer than the
 *  newest one that has. */
export const popupsAfter = (items: readonly InboxPopupItem[], seenMax: number): InboxPopupItem[] => items.filter((i) => i.id > seenMax);

/** The cards after a fetch of the newest unread `items`: a card whose item
 *  is no longer among them (read elsewhere) goes, the new ones come above
 *  the rest, and the screen holds INBOX_POPUP_SHOWN at most. The same array
 *  when nothing changes. */
export function mergePopups(cards: readonly InboxPopupCard[], items: readonly InboxPopupItem[], seenMax: number, now: number): readonly InboxPopupCard[] {
  const fresh = popupsAfter(items, seenMax);
  const unread = new Set(items.map((i) => i.id));
  if (fresh.length === 0 && cards.every((c) => unread.has(c.item.id))) return cards;
  const until = now + INBOX_POPUP_SHOW_MS;
  return [...fresh.map((item) => ({ item, until })), ...cards.filter((c) => unread.has(c.item.id))].slice(0, INBOX_POPUP_SHOWN);
}

/** The cards still on the screen at `at`. The same array when none went. */
export function expirePopups(cards: readonly InboxPopupCard[], at: number): readonly InboxPopupCard[] {
  return cards.some((c) => c.until <= at) ? cards.filter((c) => c.until > at) : cards;
}

/** Every card stays until `until` at least. The same array when all do already. */
export function holdPopups(cards: readonly InboxPopupCard[], until: number, only?: number): readonly InboxPopupCard[] {
  const short = (c: InboxPopupCard) => c.until < until && (only === undefined || c.item.id === only);
  return cards.some(short) ? cards.map((c) => (short(c) ? { ...c, until } : c)) : cards;
}

/** A run of a list's items that came on one factory day, under its heading. */
export type InboxDayGroup<T> = { day: string; label: string; items: T[] };

/** A list (already in its order — the inbox's is newest first) cut into its
 *  factory days: "Today", "Yesterday", then "Sun 9 Nov". The order is kept,
 *  so a day opens a new group each time the list comes to it. An item with
 *  no readable time sits under "—". */
export function groupByFactoryDay<T>(items: readonly T[], at: (item: T) => string | Date, now: Date = new Date()): InboxDayGroup<T>[] {
  const groups: InboxDayGroup<T>[] = [];
  for (const item of items) {
    const raw = at(item);
    const d = typeof raw === "string" ? new Date(raw) : raw;
    const ok = !Number.isNaN(d.getTime());
    const day = ok ? factoryDayISO(d) : "";
    const last = groups[groups.length - 1];
    if (last && last.day === day) {
      last.items.push(item);
      continue;
    }
    const ago = ok ? factoryDaysBefore(d, now) : -1;
    groups.push({ day, label: !ok ? "—" : ago === 0 ? "Today" : ago === 1 ? "Yesterday" : formatDate(day, now), items: [item] });
  }
  return groups;
}
