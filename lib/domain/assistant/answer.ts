// What a finished answer of the assistant holds, and the words for a question that got none (ADR 0142).

import type { Noted } from "./kept";
import type { LookAsk } from "@/lib/domain/look";
import type { ProductLine } from "@/lib/domain/lines";
import type { Button, SourceRead } from "./ledger";
import type { Choice } from "./reply";

export interface AssistantAnswer {
  /** Its words with the real figures and names in them (Hadi's `readAnswer` takes them apart). */
  text: string;
  next: string[];
  /** What it asks back, to be answered by a press (#1384). */ choices?: Choice[];
  buttons: Button[];
  sources: SourceRead[];
  /** The orders it names, for a link on each. */
  orders: string[];
  /** The models (BoM) it names, the same way. */ boms?: string[];
  /** The changes it prepared, by the ids of their cards. */
  cards?: number[];
  /** The one thing it is about, drawn under its words by the app's own card of it (#1355), as of the day it was read. */
  look?: LookAsk;
  /** What the app hands over under it. */
  given?: Given[];
  /** What it remembered or forgot with it, each to be taken back under it. */
  noted?: Noted[];
}

/** A thing of the app that stands in the chat itself (#1376). Its bytes never pass the model: it knows only that it is
 *  there. `paper`: a kept photo, PDF or sheet; `order`: the picture of an order; `report`: a report's Excel file. */
export type Given =
  | { kind: "paper"; href: string; name: string; title: string; note: string; turn: number }
  | { kind: "order"; href: string; title: string }
  | { kind: "report"; href: string; title: string; note: string }
  /** An Excel file it made (#1384), kept for a while; `sheets` = the first cells of it, to be looked at. */
  | { kind: "made"; href: string; title: string; sheets: SheetSeen[] }
  /** A drawing in a shape of its own (#1384), its figures already in it. */
  | { kind: "drawing"; title: string; html: string; rtl: boolean }
  /** What it keeps of the person (#1384), read by the page itself. */
  | { kind: "kept"; href: string }
  /** The papers a day still owes (#1419), read by the page itself. */
  | { kind: "owed"; day: string }
  /** A chart drawn by the app's own kit (#1419), its rows in `input`. */
  | { kind: "chart"; title: string; input: string }
  /** The map of the stations on a day (#1419), read by the page itself. */
  | { kind: "map"; day: string; line: ProductLine | null };

/** The corner of a made sheet as the chat draws it. */
export interface CellSeen { t: string; fill?: string; ink?: string; bold?: boolean; align?: "left" | "center" | "right"; wide?: number }
export interface SheetSeen { name: string; rtl: boolean; rows: (CellSeen | null)[][]; more: boolean; /** Titles of its charts. */ charts: string[]; /** Its charts as the chat draws them. */ drawn?: ChartSeen[]; /** Its columns by their letter and width, and its rows by their number (#1419). */ cols?: { n: string; w: number }[]; nums?: number[] }
/** What the chart kit reads, with the colours of the file. */
export interface ChartSeen { input: string; fill: string[]; ink: string[] }

export type AskState = "working" | "done" | "failed" | "stopped";
export type Why = "month" | "away" | "key" | "credit" | "off" | "right" | "unsure" | "long" | "declined" | "steps" | "fault";

export const WHY_SAID: Readonly<Record<Why, string>> = {
  month: "The month's limit is reached. It answers again on the first of the month, or when the limit in Setup is raised.",
  away: "The assistant's service does not answer just now. Try again in a minute.",
  key: "The assistant's key is not accepted. It has to be put right on the server.",
  credit: "The credit of the assistant's account is used up. It answers again once it is topped up.",
  off: "The assistant is not connected yet.",
  right: "This account may not use the assistant.",
  unsure: "It could not write an answer whose every figure comes from the records, so none is shown. Ask it another way.",
  long: "The answer grew too long. Ask for a part of it.",
  declined: "The assistant does not answer this question.",
  steps: "It would have to look up too much for this. Ask for a part of it.",
  fault: "Something went wrong on our side. Ask again.",
};
/** These end no question alone: the box is closed until somebody puts them right. */
export const BLOCKS: ReadonlySet<Why> = new Set(["month", "key", "credit", "off", "right"]);

export const QUESTION_MOST = 2000, TITLE_MOST = 80;
/** A talk is gone this many days after its last question, unless it is pinned. */
export const TALK_DAYS = 30;
