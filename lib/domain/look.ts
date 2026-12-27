import { isProductLine, type ProductLine } from "./lines";

// What stands behind a thing on a page, in one shape for every kind (#1355): the card that opens over it draws this, and
// so does the first look of its panel. The figures are the pages' own (lib/server/look.ts); nothing is counted here.

export const LOOK_KINDS = ["order", "bom", "row", "machine", "line", "plan", "type", "dept"] as const;
export type LookKind = (typeof LOOK_KINDS)[number];
/** What is asked: an order by its MO, a BoM, a recorded row by its id, a machine by its name, a line, a month plan by its
 *  key, a type of a line ("1000 kVA") or a department of it ("cut"). `day` = the page's day, "" = the newest recorded one. */
export interface LookAsk { kind: LookKind; id: string; line?: ProductLine | null; day?: string; /** The page shows one shift of the day: a department's figure is that shift's. */ shift?: "day" | "night" }

export type LookTone = "danger" | "warning" | "success";
/** The last days as bars: a day's figure (null = nothing recorded), the part of it asked about, and what it is held to. */
export interface LookDays { label: string; days: { day: string; n: number | null; mine?: number; target?: number | null }[]; mark: { value: number; label: string } | null; percent?: boolean }
export interface Glance {
  title: string; of: string;
  /** What to know first, in one sentence. */ lead: string; tone?: LookTone;
  ring?: { done: number; of: number };
  /** An order's way through its stations: how many of each component's units are through each. */
  road?: { stages: string[]; rows: { name: string; worst: boolean; cells: ({ done: number; need: number; holds: boolean } | null)[] }[]; more: number };
  /** What holds it, in words. */ holds?: string;
  /** Where what is left stands. */ shares?: { label: string; of: { label: string; n: number }[] };
  /** Figures against their target. */ bars?: { label: string; items: { name: string; n: number; /** Its target. */ of: number | null; /** What it is a part of. */ all?: number }[] };
  days?: LookDays[];
  /** The row on its paper's photo. */ photo?: { url: string; turn: number; top: number; bottom: number };
  facts: { label: string; value: string; tone?: LookTone }[];
  /** A part of it is still being worked out: it is asked again a moment later. */ partial?: true;
}

/** One look, by one name: what is kept, and what is asked for. */
export const lookKey = (a: LookAsk): string => new URLSearchParams({ kind: a.kind, id: a.id, ...(a.line ? { line: a.line } : {}), ...(a.day ? { day: a.day } : {}), ...(a.shift ? { shift: a.shift } : {}) }).toString();
export const lookHref = (a: LookAsk): string => `/api/look?${lookKey(a)}`;

/** What an address asks for; null = nothing the app knows. */
export function lookAsk(q: URLSearchParams): LookAsk | null {
  const kind = LOOK_KINDS.find((k) => k === q.get("kind")), id = (q.get("id") ?? "").trim(), line = q.get("line"), day = q.get("day") ?? "", shift = q.get("shift");
  if (!kind || !id || id.length > 120 || (line && !isProductLine(line)) || (day && !/^\d{4}-\d{2}-\d{2}$/.test(day))) return null;
  if ((kind === "type" || kind === "dept") && !line) return null;
  return { kind, id, line: line && isProductLine(line) ? line : null, day, ...(kind === "dept" && (shift === "day" || shift === "night") ? { shift } : {}) };
}
