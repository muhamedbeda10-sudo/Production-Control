// Production read off a photo: a department's sheet (handwritten or printed)
// photographed and read by the AI on the Plan Tracker, shown in a popup to
// correct, then recorded like a Floor page's line — one Daily log row an MO,
// component and department, behind that department's own key. The rules here
// need no database: what the model may answer, and how its answer becomes
// rows the person checks (lib/domain/photoOutput.test.ts).

import { DEPTS, ITEMS, stageItemError, type Dept, type Item } from "./constants";

/** The model that reads the photos — the most capable, whatever the chat runs on. */
export const PHOTO_READ_MODEL = "claude-opus-5-5";

/** At most this many photos in one read (one sheet over several pages). */
export const PHOTO_MAX_IMAGES = 4;
/** At most this many rows read off one go — a sheet longer than this is read in parts. */
export const PHOTO_MAX_ROWS = 200;
/** The media types the API reads. */
export const PHOTO_MEDIA_TYPES = ["image/jpeg", "image/png", "image/webp", "image/gif"] as const;
export type PhotoMediaType = (typeof PHOTO_MEDIA_TYPES)[number];
export const isPhotoMediaType = (v: unknown): v is PhotoMediaType => typeof v === "string" && (PHOTO_MEDIA_TYPES as readonly string[]).includes(v);

/** An open transformer order as the read is matched against. */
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
  mo: string;
  bom: string;
  item: Item | "";
  dept: Dept | "";
  qty: number;
  /** What the model saw on the sheet for this line, as written. */
  text: string;
  /** The model was not sure of a figure or a code on this line. */
  unsure: boolean;
  /** Why it cannot be saved as it stands; null when it can. */
  issue: string | null;
}

const DEPT_WORDS: Record<string, Dept> = {
  cut: "Cut", cutting: "Cut", fab: "Cut", fabrication: "Cut", fabricated: "Cut", "قص": "Cut", "تصنيع": "Cut", "تشكيل": "Cut",
  welding: "Welding", weld: "Welding", welded: "Welding", "لحام": "Welding",
  shotblast: "ShotBlast", "shot blast": "ShotBlast", "shot-blast": "ShotBlast", shb: "ShotBlast", sb: "ShotBlast", blast: "ShotBlast", sandblast: "ShotBlast", "سفع": "ShotBlast", "رمل": "ShotBlast", "صنفرة": "ShotBlast",
  painting: "Painting", paint: "Painting", painted: "Painting", "دهان": "Painting", "دهانات": "Painting", "بوية": "Painting",
};

/** A department as the model or the sheet names it — Fab, SHB, Paint, لحام … — or "" for none. */
export function photoDept(v: unknown): Dept | "" {
  const s = String(v ?? "").trim();
  if ((DEPTS as readonly string[]).includes(s)) return s as Dept;
  const k = s.toLowerCase().replace(/\s+/g, " ");
  return DEPT_WORDS[k] ?? DEPT_WORDS[k.replace(/[\s-]/g, "")] ?? "";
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

/** Why a row cannot be saved as it stands — null when it can. `depts`: the
 *  departments this person records. */
export function photoRowIssue(r: Pick<PhotoRow, "mo" | "item" | "dept" | "qty">, orders: readonly PhotoOrder[], depts: readonly string[]): string | null {
  if (!r.mo) return "Pick the MO.";
  const o = orders.find((x) => x.mo === r.mo);
  if (!o) return `${r.mo} is not an open order.`;
  if (o.onHold) return `${r.mo} is on hold — nothing is recorded on it until it is released.`;
  if (!r.item) return "Pick the component.";
  if (!r.dept) return "Pick the department.";
  if (!depts.includes(r.dept)) return "You do not record this department.";
  const rule = stageItemError(r.dept, r.item);
  if (rule) return rule;
  if (!Number.isInteger(r.qty) || r.qty <= 0) return "Enter the pieces made (a whole number above 0).";
  return null;
}

/** The model's answer as the popup's rows: each line's codes matched to the
 *  open orders, its words to a component and a department, and whatever is
 *  left wrong said on the row. A line naming a BOM alone goes on the BOM's
 *  first open order in the fill order — the person changes it in the popup. */
export function photoRows(raw: readonly RawPhotoRow[], orders: readonly PhotoOrder[], depts: readonly string[]): PhotoRow[] {
  return raw.slice(0, PHOTO_MAX_ROWS).map((r, i) => {
    const writtenMo = String(r.mo ?? "").trim();
    const writtenBom = String(r.bom ?? "").trim();
    let order = matchMo(writtenMo, orders);
    if (!order && !writtenMo && writtenBom) order = ordersOfBom(writtenBom, orders)[0] ?? null;
    const row: PhotoRow = {
      key: `r${i}`,
      mo: order?.mo ?? "",
      bom: order?.bom ?? writtenBom,
      item: photoItem(r.item),
      dept: photoDept(r.dept),
      qty: photoQty(r.qty),
      text: String(r.text ?? "").trim().slice(0, 200),
      unsure: r.sure === false,
      issue: null,
    };
    row.issue = photoRowIssue(row, orders, depts);
    // what was written, when no open order carries it — the person sees it
    if (!order && (writtenMo || writtenBom)) row.issue = `${writtenMo || writtenBom} matches no open order — pick the MO.`;
    return row;
  });
}

/** The instructions the model reads the photo by. */
export function photoReadPrompt(o: { orders: readonly PhotoOrder[]; depts: readonly string[]; dayISO: string }): string {
  const list = o.orders.map((x) => `${x.mo}\t${x.bom}\t${x.kva ?? ""}\t${x.required}`).join("\n");
  return [
    "You read a photo of a transformer factory's daily production sheet and return what it says was made, line by line, as JSON in the format given.",
    "Each transformer has these components: CF (Core Frame), TC (Top Cover), TN (Tank), CB (Cable Box), AR (Arrester Bracket), MB (Mono Box).",
    "The departments, in order: Cut (also called Fab / Fabrication / قص), Welding (لحام), ShotBlast (SHB / shot blast / سفع), Painting (دهان). The core frame (CF) is never painted.",
    `The departments this person records: ${o.depts.join(", ")}. If the sheet names no department, use the one the sheet's title or header implies.`,
    "Return one row per order (MO), component and department, with the pieces made — the figure the sheet records as produced, not the order quantity or a running total, unless the sheet gives only a total.",
    "When a line lists several components, return a row for each component with a figure. Skip blank, zero, or crossed-out figures.",
    "Copy the MO exactly as written when you can read it; when the sheet gives only a BOM / product code, put it in bom and leave mo empty.",
    "Match what is written against the open orders below (MO, BOM, KVA, quantity) — prefer an exact code from this list when the writing clearly means it. Never invent an order that is not written.",
    "Set sure=false on any row where a digit, a code or the department is hard to read. In text, copy the line as it is written on the sheet.",
    "If the photo is not a production sheet or shows nothing to record, return no rows and say why in note.",
    `Today on the factory clock is ${o.dayISO}. If the sheet shows its own date, return it in sheetDate as YYYY-MM-DD.`,
    "",
    "Open orders (MO\tBOM\tKVA\tqty):",
    list || "(none)",
  ].join("\n");
}

/** The JSON the model answers in (structured outputs, `output_config.format`)
 *  — the read. Every object closed (additionalProperties false), as the API
 *  requires; no numeric or length limits, which it does not take. */
export const PHOTO_READ_FORMAT = {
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
            item: { type: "string", enum: [...ITEMS] },
            dept: { type: "string", enum: [...DEPTS] },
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

/** The most base64 one read sends — four photos a phone shrank, with room for the JSON around them. */
export const PHOTO_MAX_PAYLOAD = 4_000_000;
