// Production read off a photo: a department's sheet (handwritten or printed)
// photographed and read by the AI on the Plan Tracker — the transformers' and
// the LV panels' alike — shown in a popup to correct, then recorded behind
// each department's (stage's) own key: on one order when the row names an MO,
// spread over a BOM's open orders as the tracker's merged row spreads them
// when it names a BOM. The rules here
// need no database: what the model may answer, and how its answer becomes
// rows the person checks (lib/domain/photoOutput.test.ts).

import { DEPTS, ITEMS, deptLabel, stageItemError, type Dept, type Item } from "./constants";
import { LV_ITEM, LV_STAGES, LV_STAGE_LABEL, type LvStage } from "./lv";
import type { DayScope } from "./importGuard";

/** The model that reads the photos — the most capable, whatever the chat runs on. */
export const PHOTO_READ_MODEL = "claude-opus-5-5";

/** At most this many photos in one upload — each read as a sheet of its own. */
export const PHOTO_MAX_IMAGES = 8;
/** At most this many rows read off one go — a sheet longer than this is read in parts. */
export const PHOTO_MAX_ROWS = 200;
/** The media types the API reads. */
export const PHOTO_MEDIA_TYPES = ["image/jpeg", "image/png", "image/webp", "image/gif"] as const;
export type PhotoMediaType = (typeof PHOTO_MEDIA_TYPES)[number];
export const isPhotoMediaType = (v: unknown): v is PhotoMediaType => typeof v === "string" && (PHOTO_MEDIA_TYPES as readonly string[]).includes(v);

/** The line a read is for: the transformers' sheet or the LV panels'. */
export type PhotoLine = "TR" | "LV";

/** An open order as the read is matched against, in the fill order. */
export interface PhotoOrder {
  mo: string;
  bom: string;
  kva: string | null;
  required: number;
  onHold: boolean;
}

/** One line of the model's answer, as it came. */
export interface RawPhotoRow {
  mo?: unknown;
  bom?: unknown;
  item?: unknown;
  dept?: unknown;
  qty?: unknown;
  text?: unknown;
  sure?: unknown;
}

/** One row of the popup: what will be recorded, and what is wrong with it. */
export interface PhotoRow {
  /** Stable within one read — the popup's key. */
  key: string;
  /** The photo (sheet) it was read off, from 0 — its department and day are the sheet's. */
  sheet: number;
  /** The order or the BOM as the AI read it, or as the person typed it over
   *  — an MO records on that order, a BOM is spread over its open orders
   *  (resolvePhotoTarget). */
  target: string;
  /** The transformers' component; "" on the LV line (a whole panel). */
  item: Item | "";
  /** A transformer department, or an LV stage. */
  dept: string;
  qty: number;
  /** What the model saw on the sheet for this line, as written. */
  text: string;
  /** The model was not sure of a figure or a code on this line. */
  unsure: boolean;
}

/** The LV stages a photo records — a whole panel's (the press is a part's step, typed on the tracker). */
export const PHOTO_LV_STAGES = LV_STAGES;

/** The departments (TR) or stages (LV) a line's photo can record. */
export const photoDeptsOfLine = (line: PhotoLine): readonly string[] => (line === "LV" ? PHOTO_LV_STAGES : DEPTS);

/** A department's or stage's name on screen. */
export const photoDeptLabel = (line: PhotoLine, d: string): string => (line === "LV" ? LV_STAGE_LABEL[d as LvStage] ?? d : deptLabel(d));

const DEPT_WORDS: Record<string, Dept> = {
  cut: "Cut", cutting: "Cut", fab: "Cut", fabrication: "Cut", fabricated: "Cut", "قص": "Cut", "تصنيع": "Cut", "تشكيل": "Cut",
  welding: "Welding", weld: "Welding", welded: "Welding", "لحام": "Welding",
  shotblast: "ShotBlast", "shot blast": "ShotBlast", "shot-blast": "ShotBlast", shb: "ShotBlast", sb: "ShotBlast", blast: "ShotBlast", sandblast: "ShotBlast", "سفع": "ShotBlast", "رمل": "ShotBlast", "صنفرة": "ShotBlast",
  painting: "Painting", paint: "Painting", painted: "Painting", "دهان": "Painting", "دهانات": "Painting", "بوية": "Painting",
};

const LV_STAGE_WORDS: Record<string, LvStage> = {
  punching: "Punching", punch: "Punching", punched: "Punching", "تخريم": "Punching", "بانش": "Punching", "تقطيع": "Punching", "قص": "Punching",
  bending: "Bending", bend: "Bending", bent: "Bending", "ثني": "Bending", "تني": "Bending", "طي": "Bending",
  painting: "Painting", paint: "Painting", painted: "Painting", "دهان": "Painting", "دهانات": "Painting", "بوية": "Painting",
};

/** A department (TR) or a stage (LV) as the model or the sheet names it — Fab, SHB, Punch, لحام … — or "" for none. */
export function photoDept(v: unknown, line: PhotoLine = "TR"): string {
  const s = String(v ?? "").trim();
  if (photoDeptsOfLine(line).includes(s)) return s;
  const k = s.toLowerCase().replace(/\s+/g, " ");
  const words: Record<string, string> = line === "LV" ? LV_STAGE_WORDS : DEPT_WORDS;
  return words[k] ?? words[k.replace(/[\s-]/g, "")] ?? "";
}

const ITEM_WORDS: Record<string, Item> = {
  "core frame": "CF", core: "CF", frame: "CF", "top cover": "TC", cover: "TC", tank: "TN", "cable box": "CB",
  "arrester bracket": "AR", arrester: "AR", "mono box": "MB", monobox: "MB",
  "اطار": "CF", "إطار": "CF", "غطاء": "TC", "تانك": "TN", "خزان": "TN", "علبة": "CB",
};

/** A component as the model or the sheet names it — CF, Tank, Top cover … — or "" for none. */
export function photoItem(v: unknown): Item | "" {
  const s = String(v ?? "").trim();
  const up = s.toUpperCase();
  if ((ITEMS as readonly string[]).includes(up)) return up as Item;
  return ITEM_WORDS[s.toLowerCase().replace(/\s+/g, " ")] ?? "";
}

/** A positive whole number of pieces, or 0. */
export function photoQty(v: unknown): number {
  const n = typeof v === "number" ? v : Number(String(v ?? "").replace(/[^\d.\-]/g, ""));
  return Number.isFinite(n) && n > 0 ? Math.round(n) : 0;
}

/** A code compared as written by hand: any case, the spaces, dashes, dots and slashes dropped. */
const norm = (s: string) => s.toUpperCase().replace(/[\s_\-./]/g, "");

/** The open order a written MO means: the code itself (any case, spaces
 *  dropped), else the one order whose MO ends with what was written (a sheet
 *  writing the last digits) — never a guess among several. */
export function matchMo(written: string, orders: readonly PhotoOrder[]): PhotoOrder | null {
  const w = norm(written);
  if (!w) return null;
  const exact = orders.find((o) => norm(o.mo) === w);
  if (exact) return exact;
  if (w.length < 3) return null;
  const tail = orders.filter((o) => norm(o.mo).endsWith(w));
  return tail.length === 1 ? tail[0] : null;
}

/** The open orders of a written BOM, in the fill order they came in. */
export function ordersOfBom(written: string, orders: readonly PhotoOrder[]): PhotoOrder[] {
  const w = norm(written);
  return w ? orders.filter((o) => norm(o.bom) === w) : [];
}

/** What a row records on: one order (an MO), or a BOM's open orders, spread
 *  as the Plan Tracker's merged row spreads them. */
export interface PhotoTarget {
  kind: "mo" | "bom";
  /** The code as the app knows it. */
  code: string;
  bom: string;
  /** The orders it records on, in the fill order. */
  mos: string[];
  /** Those on hold — nothing lands on them. */
  held: string[];
}

/** What the written code means: an open MO, else a BOM with open orders —
 *  the whole text, then each word of it ("40013E11M11 400" is the BOM and a
 *  figure). Null when nothing open matches. */
export function resolvePhotoTarget(written: string, orders: readonly PhotoOrder[]): PhotoTarget | null {
  const tries = [written, ...written.split(/\s+/)].map((t) => t.trim()).filter(Boolean);
  for (const t of tries) {
    const o = matchMo(t, orders);
    if (o) return { kind: "mo", code: o.mo, bom: o.bom, mos: [o.mo], held: o.onHold ? [o.mo] : [] };
    const list = ordersOfBom(t, orders);
    if (list.length) return { kind: "bom", code: list[0].bom, bom: list[0].bom, mos: list.map((x) => x.mo), held: list.filter((x) => x.onHold).map((x) => x.mo) };
  }
  return null;
}

/** What a row records on, on its day — one order when it names an MO, the BOM's orders when it names a
 *  BOM — the same on the popup and on Save (lib/domain/importGuard.ts). A panel is recorded whole. */
export function photoScope(t: PhotoTarget, dayISO: string, dept: string, item: string, line: PhotoLine = "TR"): DayScope {
  return { dayISO, dept, item: line === "LV" ? LV_ITEM : item, ...(t.kind === "mo" ? { mo: t.code, bom: t.bom } : { bom: t.bom, mos: t.mos }) };
}

/** How sure the row's code is, as its colour says: matched and read clearly
 *  (green), matched but hard to read (yellow), or matching no open order or
 *  BOM (red). */
export type PhotoMatch = "sure" | "unsure" | "none";
export function photoMatch(r: Pick<PhotoRow, "target" | "unsure">, orders: readonly PhotoOrder[]): PhotoMatch {
  if (!resolvePhotoTarget(r.target, orders)) return "none";
  return r.unsure ? "unsure" : "sure";
}

/** Why a row cannot be saved as it stands — null when it can. `depts`: the
 *  departments (stages) this person records. */
export function photoRowIssue(r: Pick<PhotoRow, "target" | "item" | "dept" | "qty">, orders: readonly PhotoOrder[], depts: readonly string[], line: PhotoLine = "TR"): string | null {
  if (!r.target.trim()) return "Type the MO or the BOM.";
  const t = resolvePhotoTarget(r.target, orders);
  if (!t) return `"${r.target.trim()}" matches no open order or BOM — type the right MO or BOM.`;
  if (t.held.length === t.mos.length) return t.kind === "mo" ? `${t.code} is on hold — nothing is recorded on it until it is released.` : `Every open order of ${t.code} is on hold.`;
  if (line === "TR" && !r.item) return "Pick the component.";
  if (!r.dept) return line === "LV" ? "Pick the stage." : "Pick the department.";
  if (!depts.includes(r.dept)) return line === "LV" ? "You do not record this stage." : "You do not record this department.";
  if (line === "TR" && r.item) {
    const rule = stageItemError(r.dept, r.item);
    if (rule) return rule;
  }
  if (!Number.isInteger(r.qty) || r.qty <= 0) return "Enter the pieces made (a whole number above 0).";
  return null;
}

/** The model's answer as the popup's rows: the code exactly as read (the MO,
 *  else the BOM) — coloured by whether it matches (photoMatch), changed by
 *  typing — its words matched to a component and a department or stage. */
export function photoRows(raw: readonly RawPhotoRow[], orders: readonly PhotoOrder[], line: PhotoLine = "TR", sheet = 0): PhotoRow[] {
  return raw.slice(0, PHOTO_MAX_ROWS).map((r, i) => {
    const writtenMo = String(r.mo ?? "").trim();
    const writtenBom = String(r.bom ?? "").trim();
    // the MO when it is one, else the BOM — as read, matched or not
    const byMo = writtenMo ? resolvePhotoTarget(writtenMo, orders) : null;
    const target = byMo ? byMo.code : writtenMo && !writtenBom ? writtenMo : (resolvePhotoTarget(writtenBom, orders)?.code ?? (writtenBom || writtenMo));
    return {
      key: `s${sheet}r${i}`,
      sheet,
      target,
      item: line === "LV" ? "" : photoItem(r.item),
      dept: photoDept(r.dept, line),
      qty: photoQty(r.qty),
      text: String(r.text ?? "").trim().slice(0, 200),
      unsure: r.sure === false,
    };
  });
}

/** One photo's read: a sheet with its rows — or why it could not be read. */
export interface PhotoSheet {
  rows: PhotoRow[];
  note: string;
  /** The sheet's own date, when it shows one. */
  sheetDate: string | null;
  truncated: boolean;
  error: string | null;
}

/** The department most of a sheet's rows name — what its header opens on,
 *  when the person records it; "" when none does. */
export function sheetDept(rows: readonly Pick<PhotoRow, "dept">[], depts: readonly string[]): string {
  const n = new Map<string, number>();
  for (const r of rows) if (r.dept && depts.includes(r.dept)) n.set(r.dept, (n.get(r.dept) ?? 0) + 1);
  const best = [...n.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
  if (best) return best;
  // a sheet naming a department the person does not record is not put on theirs
  const named = rows.some((r) => r.dept);
  return !named && depts.length === 1 ? depts[0] : "";
}

/** The instructions the model reads the photo by. */
export function photoReadPrompt(o: { orders: readonly PhotoOrder[]; depts: readonly string[]; dayISO: string; line?: PhotoLine }): string {
  const lv = o.line === "LV";
  const list = o.orders.map((x) => `${x.mo}\t${x.bom}\t${x.kva ?? ""}\t${x.required}`).join("\n");
  return [
    lv
      ? "You read a photo of an LV panel factory's daily production sheet (panels and meter boxes) and return what it says was made, line by line, as JSON in the format given."
      : "You read a photo of a transformer factory's daily production sheet and return what it says was made, line by line, as JSON in the format given.",
    lv
      ? "A panel passes these stages, in order: Punching (punch / تخريم), Bending (bend / ثني), Painting (paint / دهان). Leave item empty: a row is the whole panel."
      : "Each transformer has these components: CF (Core Frame), TC (Top Cover), TN (Tank), CB (Cable Box), AR (Arrester Bracket), MB (Mono Box).",
    lv ? null : "The departments, in order: Cut (also called Fab / Fabrication / قص), Welding (لحام), ShotBlast (SHB / shot blast / سفع), Painting (دهان). The core frame (CF) is never painted.",
    `The ${lv ? "stages" : "departments"} this person records: ${o.depts.join(", ")}. If the sheet names none, use the one the sheet's title or header implies.`,
    `Return one row per order (MO)${lv ? "" : ", component"} and ${lv ? "stage" : "department"}, with the pieces made — the figure the sheet records as produced, not the order quantity or a running total, unless the sheet gives only a total.`,
    lv ? null : "When a line lists several components, return a row for each component with a figure. Skip blank, zero, or crossed-out figures.",
    "Copy the MO exactly as written when you can read it; when the sheet gives only a BOM / product code, put it in bom (the code alone, without a figure beside it) and leave mo empty.",
    "Match what is written against the open orders below (MO, BOM, KVA, quantity) — prefer an exact code from this list when the writing clearly means it. Never invent an order that is not written.",
    "Set sure=false on any row where a digit, a code or the department is hard to read. In text, copy the line as it is written on the sheet.",
    "If the photo is not a production sheet or shows nothing to record, return no rows and say why in note.",
    `Today on the factory clock is ${o.dayISO}. If the sheet shows its own date, return it in sheetDate as YYYY-MM-DD.`,
    "",
    "Open orders (MO\tBOM\tKVA\tqty):",
    list || "(none)",
  ].filter((l): l is string => l !== null).join("\n");
}

/** The JSON the model answers in (structured outputs, `output_config.format`)
 *  — the read. Every object closed (additionalProperties false), as the API
 *  requires; no numeric or length limits, which it does not take. */
export function photoReadFormat(line: PhotoLine = "TR") {
  return {
    type: "json_schema" as const,
    schema: {
      type: "object",
      properties: {
        rows: {
          type: "array",
          description: "The production read off the photo: one row per order, component and department.",
          items: {
            type: "object",
            properties: {
              mo: { type: "string", description: "The order (MO) as written, or empty." },
              bom: { type: "string", description: "The BOM / product code as written, or empty." },
              item: line === "LV" ? { type: "string", description: "Empty — a row is the whole panel." } : { type: "string", enum: [...ITEMS] },
              dept: { type: "string", enum: [...photoDeptsOfLine(line)] },
              qty: { type: "integer", description: "Pieces made." },
              text: { type: "string", description: "The line as written on the sheet." },
              sure: { type: "boolean", description: "false when any figure or code is hard to read." },
            },
            required: ["item", "dept", "qty", "sure"],
            additionalProperties: false,
          },
        },
        sheetDate: { type: "string", description: "The sheet's own date, YYYY-MM-DD, or empty." },
        note: { type: "string", description: "Anything the person should know about the read, in one or two sentences." },
      },
      required: ["rows"],
      additionalProperties: false,
    },
  };
}

/** The read in a reply: the JSON of its text (the format above), or null
 *  when there is none to trust — refused, cut off, or not JSON. */
export function photoReadOutput(res: { stop_reason: string | null; content: readonly { type: string; text?: string }[] }): { rows?: unknown; sheetDate?: unknown; note?: unknown } | null {
  if (res.stop_reason === "refusal") return null;
  const text = res.content.flatMap((b) => (b.type === "text" && typeof b.text === "string" ? [b.text] : [])).join("");
  if (!text.trim()) return null;
  try {
    const v: unknown = JSON.parse(text);
    return v && typeof v === "object" && !Array.isArray(v) ? (v as { rows?: unknown; sheetDate?: unknown; note?: unknown }) : null;
  } catch {
    return null;
  }
}

/** The sheet's own date when it is a real YYYY-MM-DD no later than today, else null. */
export function photoSheetDate(v: unknown, todayISO: string): string | null {
  const s = String(v ?? "").trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return null;
  const d = new Date(`${s}T00:00:00Z`);
  if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== s) return null;
  return s <= todayISO ? s : null;
}

/** What the person reads when the read failed at the API — the cause in a
 *  few words, so a refusal of the request itself (a 400) is told apart from
 *  a busy moment, and can be reported as it is. `status`: the API's HTTP
 *  status, undefined when the call never got an answer. */
export function photoReadFailure(status: number | undefined, message: string): string {
  if (status === 401 || status === 403) return "The server's Claude API key was refused — the owner checks ANTHROPIC_API_KEY.";
  if (status === 413) return "The photos are too large for the AI — send fewer at once.";
  if (status === 429 || status === 529 || (status !== undefined && status >= 500)) return "The AI is busy just now — try again in a moment.";
  if (status === 400) {
    // the API's own sentence, without the JSON around it
    const said = /"message"\s*:\s*"([^"]+)"/.exec(message)?.[1] ?? message;
    return `The AI refused the request (${said.slice(0, 160)}) — send this to the admin.`;
  }
  if (status === undefined) return "The AI could not be reached — check the connection and try again.";
  return `The AI could not read the photo (error ${status}) — try again in a moment.`;
}

/** The most base64 one upload sends — the photos a phone shrank, with room for the JSON around them (the route takes 16 MB). */
export const PHOTO_MAX_PAYLOAD = 14_000_000;
