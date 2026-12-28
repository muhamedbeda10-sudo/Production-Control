// What a finished answer of the assistant holds, and the words for a question that got none (ADR 0142).

import type { DeptPart } from "@/lib/tracking/deptParts";
import type { Noted } from "./kept";
import type { LookAsk } from "@/lib/domain/look";
import type { ProductLine } from "@/lib/domain/lines";
import type { Button, SourceRead } from "./ledger";
import type { Choice } from "./reply";
import type { MorningShown } from "@/lib/domain/notices";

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
  /** The app wrote it from its own reads, because the assistant could not be reached: why (#1420). */
  own?: Why;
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
  | { kind: "map"; day: string; line: ProductLine | null }
  /** What each department of a day made, by line (#1425). */
  | { kind: "dayMade"; day: string; lines: LineMade[] }
  /** The morning's summary (#1430). */
  | { kind: "morning"; of: MorningShown };

/** A line's day: its whole units finished, and its departments in the order the work goes through them. */
export interface LineMade { line: ProductLine; made: number; target: number | null; depts: DeptMade[] }
/** `none`: why it shows nothing: its paper is missing, its rows were taken off, or nothing was recorded for it. */
export interface DeptMade { /** "cut", "weld", "blast", "paint". */ key: string; name: string; none: "paper" | "off" | "work" | null; parts: DeptPart[] }

/** The corner of a made sheet as the chat draws it. */
export interface CellSeen { t: string; fill?: string; ink?: string; bold?: boolean; align?: "left" | "center" | "right"; wide?: number }
export interface SheetSeen { name: string; rtl: boolean; rows: (CellSeen | null)[][]; more: boolean; /** Titles of its charts. */ charts: string[]; /** Its charts as the chat draws them. */ drawn?: ChartSeen[]; /** Its columns by their letter and width, and its rows by their number (#1419). */ cols?: { n: string; w: number }[]; nums?: number[] }
/** What the chart kit reads, with the colours of the file. */
export interface ChartSeen { input: string; fill: string[]; ink: string[]; /** The chat draws a part of it: the file has it whole. */ cut?: true }

export type AskState = "working" | "done" | "failed" | "stopped";
export type Why = "month" | "away" | "key" | "credit" | "limit" | "off" | "right" | "unsure" | "long" | "declined" | "steps" | "fault";

/** In the words he speaks: it is he who has to do something about it (#1420). */
export const WHY_SAID: Readonly<Record<Why, string>> = {
  month: "حد الشهر اللي حطيته للمساعد خلص. يرجع يجاوب أول الشهر، أو لما ترفع الحد من الإعدادات على الكمبيوتر.",
  away: "المساعد مش بيرد دلوقتي. جرّب تاني بعد دقيقة.",
  key: "الحساب اللي المساعد شغال بيه مش قابل المفتاح. لازم يتظبط على السيرفر.",
  credit: "رصيد الحساب اللي المساعد شغال بيه عند Anthropic خلص. اشحنه من صفحة Billing هناك ويرجع يجاوب على طول.",
  limit: "الحساب اللي المساعد شغال بيه وصل لحد الصرف المحطوط عند Anthropic. ارفعه من صفحة Limits هناك، أو استنى أول الشهر.",
  off: "المساعد لسه مش متوصل.",
  right: "الحساب ده ما يستخدمش المساعد.",
  unsure: "ما قدرش يكتب إجابة كل رقم فيها من المتسجل، فما عرضش حاجة. اسأله بطريقة تانية.",
  long: "الإجابة طولت زيادة. اسأل عن جزء منها.",
  declined: "المساعد ما بيجاوبش على السؤال ده.",
  steps: "السؤال ده محتاج بحث كتير أوي. اسأل عن جزء منه.",
  fault: "حصلت مشكلة عندنا. اسأل تاني.",
};
/** The same in one short line, where it stands over a screen all the time, and the page where it is put right (`then`: what follows from it). */
export const WHY_SHORT: Readonly<Partial<Record<Why, { said: string; fix?: { label: string; href: string; then?: string } }>>> = {
  month: { said: "حد الشهر خلص.", fix: { label: "ارفعه من الإعدادات", href: "/admin/library?table=assistant", then: "أو استنى أول الشهر" } },
  away: { said: "المساعد مش بيرد دلوقتي." },
  key: { said: "مفتاح المساعد محتاج يتظبط على السيرفر." },
  credit: { said: "رصيد المساعد خلص.", fix: { label: "اشحنه", href: "https://platform.claude.com/settings/billing", then: "ويرجع يجاوب" } },
  limit: { said: "المساعد وصل لحد الصرف.", fix: { label: "ارفعه", href: "https://platform.claude.com/settings/limits", then: "ويرجع يجاوب" } },
  off: { said: "المساعد لسه مش متوصل." },
  right: { said: "الحساب ده ما يستخدمش المساعد." },
};
/** These end no question alone: the box is closed until somebody puts them right. */
export const BLOCKS: ReadonlySet<Why> = new Set(["month", "key", "credit", "limit", "off", "right"]);

export const QUESTION_MOST = 2000, TITLE_MOST = 80;
/** A talk is gone this many days after its last question, unless it is pinned. */
export const TALK_DAYS = 30;
