// The one gate of a report definition (ADR 0107, #802): what the API hands in is read as untrusted JSON, every key
// known, every name from the catalogues (sources and their columns, formats, tones, chart forms, link targets, filters),
// every text's slots a field the block's query has or a filter, and every size under REPORT_LIMITS. What passes is the
// definition rebuilt from the known keys only, so nothing else is ever stored or read. Pure; no zod in the domain.

import { PRODUCT_LINES, type ProductLine } from "@/lib/domain/lines";
import { CHART_FORMS } from "./charts";
import { EXCEL_ALIGNS, EXCEL_GRIDS, EXCEL_HEADS, EXCEL_ZEROS, LOOK_COLORS, LOOK_FONTS, LOOK_RANGES } from "./look";
import { badParams, isLinkTarget, LINK_TARGETS } from "./links";
import { specFor } from "./output";
import { sourceOf } from "./sources";
import { EXCEL_FORMS, ROW_ACTIONS, type RowAction,
  ACCENTS, AGGS, BLOCK_KINDS, CONDITION_OPS, FILTER_KINDS, FORMATS, ICON_SETS, OUTPUTS, NEWEST_DAY, PERIOD_DEFAULTS, REPORT_KINDS, REPORT_LIMITS as L, REPORT_SPEC_V, RESERVED_SLUGS, RULE_KINDS, SCHEDULE_EVERY, SEND_TO, SLUG_RE, TILE_ICONS, TONES, WEEKDAYS,
  type Block, type FilterKind, type PresetSpec, type ScheduleSpec, type CellRule, type ColumnSpec, type Condition, type FilterSpec, type LinkSpec, type Measure, type PageSpec, type Query, type ReportLook, type ReportSpec, type SectionSpec, type SheetSpec, type ExcelNav, type PrintSpec, type VariantSpec, PAPERS, OPEN_CELLS, DATE_FORMATS,
  SHAPES, SPARK_KINDS, XL_ALIGNS, XL_BORDERS, XL_VALIGNS, type ShapeSpec, type SparkSpec, type XlColor, type XlStyle, COLUMN_SIGNS,
} from "./spec";
import { slotsOf } from "./template";

type Raw = Record<string, unknown>;
const isObj = (v: unknown): v is Raw => typeof v === "object" && v !== null && !Array.isArray(v);
const BADGE_TONES = ["success", "warning", "danger", "info", "neutral"] as const;
/** The filter words a text may read: {$day} … */
/** The address words a report's own filters use (a field filter names another). */
const RESERVED_PARAMS = ["day", "from", "to", "shift", "month", "line", "page", "q", "x", "fig", "mc"];
/** A pivot's row fields: an old plan tab heads each order with its 22 cells (#900). */
const PIVOT_ROWS = 24;
export const CTX_VARS = ["day", "from", "to", "shift", "shiftLabel", "month", "trackerMonth", "today", "line", "slug", "page"] as const;

export type CheckResult = { ok: true; spec: ReportSpec } | { ok: false; errors: string[] };

/** A definition as stored, or what is wrong with it (each finding names where). */
export function checkReportSpec(raw: unknown): CheckResult {
  const errors: string[] = [];
  const err = (at: string, what: string) => { if (errors.length < 40) errors.push(`${at}: ${what}`); };
  let size = 0;
  try { size = JSON.stringify(raw)?.length ?? 0; } catch { return { ok: false, errors: ["The definition is not JSON."] }; }
  if (size > L.specBytes) return { ok: false, errors: [`The definition is ${size} characters; at most ${L.specBytes}.`] };
  if (!isObj(raw)) return { ok: false, errors: ["A definition is one JSON object."] };

  const unknownKeys = (o: Raw, at: string, known: readonly string[]) => { for (const k of Object.keys(o)) if (!known.includes(k)) err(at, `unknown key "${k}"`); };
  const text = (v: unknown, at: string, max: number = L.text, required = false): string | undefined => {
    if (v === undefined || v === null) { if (required) err(at, "is required"); return undefined; }
    if (typeof v !== "string") { err(at, "must be text"); return undefined; }
    if (v.length > max) err(at, `is longer than ${max} characters`);
    if (required && !v.trim()) err(at, "is empty");
    return v;
  };
  const oneOf = <T extends string>(v: unknown, list: readonly T[], at: string, required = false): T | undefined => {
    if (v === undefined) { if (required) err(at, `is required (one of ${list.join(", ")})`); return undefined; }
    if (typeof v !== "string" || !(list as readonly string[]).includes(v)) { err(at, `must be one of ${list.join(", ")}`); return undefined; }
    return v as T;
  };
  const bool = (v: unknown, at: string): boolean | undefined => {
    if (v === undefined) return undefined;
    if (typeof v !== "boolean") err(at, "must be true or false");
    return v === true;
  };
  const int = (v: unknown, at: string, min: number, max: number): number | undefined => {
    if (v === undefined) return undefined;
    if (typeof v !== "number" || !Number.isInteger(v) || v < min || v > max) { err(at, `must be a whole number ${min}–${max}`); return undefined; }
    return v;
  };
  const list = (v: unknown, at: string, max: number, required = false): unknown[] => {
    if (v === undefined) { if (required) err(at, "is required"); return []; }
    if (!Array.isArray(v)) { err(at, "must be a list"); return []; }
    if (v.length > max) err(at, `holds ${v.length}; at most ${max}`);
    return v.slice(0, max);
  };
  const strings = (v: unknown, at: string, max: number): string[] => list(v, at, max).flatMap((x, i) => (typeof x === "string" ? [x] : (err(`${at}[${i}]`, "must be text"), [])));
  /** A text's slots: each a field the rows have or a filter word. */
  const slots = (t: string | undefined, fields: ReadonlySet<string>, at: string) => {
    if (!t) return;
    for (const s of slotsOf(t)) {
      if (s.name.startsWith("$")) { if (!(CTX_VARS as readonly string[]).includes(s.name.slice(1))) err(at, `{${s.name}} is no filter (${CTX_VARS.map((v) => `$${v}`).join(", ")})`); }
      else if (!fields.has(s.name)) err(at, `{${s.name}} is no field of this block's rows`);
      if (s.format && !(FORMATS as readonly string[]).includes(s.format)) err(at, `{${s.name}|${s.format}}: no such format`);
    }
  };
  const fieldIn = (f: unknown, fields: ReadonlySet<string>, at: string, required = true): string | undefined => {
    if (f === undefined && !required) return undefined;
    if (typeof f !== "string" || !fields.has(f)) { err(at, `"${String(f)}" is no field of this block's rows (${[...fields].slice(0, 30).join(", ")})`); return undefined; }
    return f;
  };
  const link = (v: unknown, fields: ReadonlySet<string>, at: string): LinkSpec | undefined => {
    if (v === undefined) return undefined;
    if (!isObj(v)) { err(at, "must be an object {screen, …}"); return undefined; }
    if (typeof v.screen !== "string" || !isLinkTarget(v.screen)) { err(at, `"screen" must be one of ${Object.keys(LINK_TARGETS).join(", ")}`); return undefined; }
    const out: LinkSpec = { screen: v.screen };
    for (const [k, p] of Object.entries(v)) {
      if (k === "screen") continue;
      if (typeof p !== "string" || p.length > 200) { err(`${at}.${k}`, "must be text of at most 200 characters"); continue; }
      slots(p, fields, `${at}.${k}`);
      out[k] = p;
    }
    if (v.screen === "row" && (typeof v.field !== "string" || !fields.has(v.field))) err(at, "a row link names the field that holds the address");
    const own: readonly string[] = LINK_TARGETS[v.screen].params;
    for (const k of badParams(out)) err(at, `the ${v.screen} screen takes no "${k}" (${own.join(", ") || "none"})`);
    return out;
  };

  // ---- the query: its source, and the fields its rows have after it
  const query = (v: unknown, at: string): { q: Query; fields: Set<string> } | null => {
    if (!isObj(v)) { err(at, "must be an object {source, …}"); return null; }
    unknownKeys(v, at, ["source", "where", "window", "groupBy", "measures", "sort", "limit"]);
    const src = typeof v.source === "string" ? sourceOf(v.source) : null;
    if (!src) { err(`${at}.source`, `must be a report source (get_report_catalog): "${String(v.source)}" is none`); return null; }
    const cols = new Set(src.columns.map((c) => c.id));
    const q: Query = { source: src.id };
    const where = list(v.where, `${at}.where`, L.where).flatMap((c, i): Condition[] => {
      const a = `${at}.where[${i}]`;
      if (!isObj(c)) { err(a, "must be {field, op, value?}"); return []; }
      unknownKeys(c, a, ["field", "op", "value"]);
      const field = fieldIn(c.field, cols, `${a}.field`), op = oneOf(c.op, CONDITION_OPS, `${a}.op`, true);
      const val = c.value;
      const okVal = val === undefined || typeof val === "string" || typeof val === "number" || typeof val === "boolean"
        || (Array.isArray(val) && val.length <= 50 && val.every((x) => typeof x === "string" || typeof x === "number"));
      if (!okVal) err(`${a}.value`, "must be text, a number, true / false or a list of up to 50");
      if (typeof val === "string") slots(val, new Set(), `${a}.value`);
      return field && op && okVal ? [{ field, op, ...(val !== undefined ? { value: val as Condition["value"] } : {}) }] : [];
    });
    if (where.length) q.where = where;
    const window = v.window === "month" ? "month" : int(v.window, `${at}.window`, 1, L.window);
    if (window !== undefined) { if (src.grain !== "period") err(`${at}.window`, `the ${src.id} source is not read by period`); else q.window = window; }
    const groupBy = strings(v.groupBy, `${at}.groupBy`, L.groupBy).filter((f, i) => fieldIn(f, cols, `${at}.groupBy[${i}]`));
    const measures = list(v.measures, `${at}.measures`, L.measures).flatMap((m, i): Measure[] => {
      const a = `${at}.measures[${i}]`;
      if (!isObj(m)) { err(a, "must be {id, agg, field?}"); return []; }
      unknownKeys(m, a, ["id", "agg", "field", "of", "to", "label", "format"]);
      const id = typeof m.id === "string" && /^[A-Za-z][A-Za-z0-9]{0,30}$/.test(m.id) ? m.id : (err(`${a}.id`, "must be a short word (letters and digits)"), "");
      const agg = oneOf(m.agg, AGGS, `${a}.agg`, true);
      const out: Measure = { id, agg: agg ?? "sum" };
      if (agg === "ratio") {
        for (const k of ["of", "to"] as const) if (typeof m[k] !== "string") err(`${a}.${k}`, "a ratio names two measures of this query");
        out.of = String(m.of); out.to = String(m.to);
      } else if (m.field !== undefined || agg !== "count") {
        const f = fieldIn(m.field, cols, `${a}.field`);
        if (f) out.field = f;
      }
      const label = text(m.label, `${a}.label`, L.title);
      if (label) out.label = label;
      const mf = oneOf(m.format, FORMATS, `${a}.format`); if (mf) out.format = mf;
      return id && agg ? [out] : [];
    });
    for (const m of measures) if (m.agg === "ratio") for (const r of [m.of, m.to]) if (!measures.some((x) => x.id === r && x.agg !== "ratio")) err(`${at}.measures.${m.id}`, `"${r}" is no measure of this query`);
    if (groupBy.length && !measures.length) err(`${at}.groupBy`, "a grouped query needs its measures");
    if (groupBy.length) q.groupBy = groupBy;
    if (measures.length) q.measures = measures;
    const fields = measures.length ? new Set([...groupBy, ...measures.map((m) => m.id)]) : cols;
    const sort = list(v.sort, `${at}.sort`, 4).flatMap((s, i) => {
      if (!isObj(s)) { err(`${at}.sort[${i}]`, "must be {by, desc?}"); return []; }
      unknownKeys(s, `${at}.sort[${i}]`, ["by", "desc"]);
      const by = fieldIn(s.by, fields, `${at}.sort[${i}].by`);
      return by ? [{ by, ...(bool(s.desc, `${at}.sort[${i}].desc`) ? { desc: true } : {}) }] : [];
    });
    if (sort.length) q.sort = sort;
    const limit = int(v.limit, `${at}.limit`, 1, L.limit);
    if (limit) q.limit = limit;
    return { q, fields };
  };

  const format = (v: unknown, at: string) => oneOf(v, FORMATS, at);
  const tone = (v: unknown, at: string) => oneOf(v, TONES, at);
  /** An Excel-only colour (#999): an accent or #RRGGBB ("none" where `none`). */
  const xlColor = (v: unknown, at: string, none = false): XlColor | "none" | undefined => {
    if (v === undefined) return undefined;
    if (typeof v === "string" && (/^#[0-9A-Fa-f]{6}$/.test(v) || (ACCENTS as readonly string[]).includes(v) || (none && v === "none"))) return v as XlColor | "none";
    err(at, `must be #RRGGBB or one of ${ACCENTS.join(", ")}${none ? ", none" : ""}`); return undefined;
  };
  const xlStyle = (v: unknown, at: string): XlStyle | undefined => {
    if (v === undefined) return undefined;
    if (!isObj(v)) { err(at, "must be {fill?, color?, bold?, italic?, underline?, size?, align?, wrap?, border?, borderColor?}"); return undefined; }
    unknownKeys(v, at, ["fill", "color", "bold", "italic", "underline", "size", "align", "wrap", "border", "borderColor"]);
    const out: XlStyle = {};
    const fill = xlColor(v.fill, `${at}.fill`); if (fill && fill !== "none") out.fill = fill;
    const color = xlColor(v.color, `${at}.color`); if (color && color !== "none") out.color = color;
    for (const k of ["bold", "italic", "underline", "wrap"] as const) if (bool(v[k], `${at}.${k}`)) out[k] = true;
    const size = int(v.size, `${at}.size`, 6, 36); if (size) out.size = size;
    const align = oneOf(v.align, XL_ALIGNS, `${at}.align`); if (align) out.align = align;
    const border = oneOf(v.border, XL_BORDERS, `${at}.border`); if (border) out.border = border;
    const bc = xlColor(v.borderColor, `${at}.borderColor`); if (bc && bc !== "none") out.borderColor = bc;
    return out;
  };
  /** The pages a shape's click opens (checked once the pages are known). */
  const gos: { at: string; page: string }[] = [];

  const column = (c: unknown, fields: Set<string>, at: string): ColumnSpec | null => {
    if (!isObj(c)) { err(at, "must be {field, label?, …}"); return null; }
    unknownKeys(c, at, ["field", "label", "format", "tone", "badge", "link", "pick", "sub", "width", "empty", "hint", "meter", "screenOnly", "show", "group", "rules", "xl", "folded", "dots", "sign"]);
    const field = fieldIn(c.field, fields, `${at}.field`);
    if (!field) return null;
    const out: ColumnSpec = { field };
    const label = text(c.label, `${at}.label`, L.title); if (label !== undefined) out.label = label;
    const f = format(c.format, `${at}.format`); if (f) out.format = f;
    const t = tone(c.tone, `${at}.tone`); if (t) out.tone = t;
    if (c.badge !== undefined) {
      if (!isObj(c.badge)) err(`${at}.badge`, "must be {value: tone}");
      else out.badge = Object.fromEntries(Object.entries(c.badge).slice(0, 20).flatMap(([k, b]) => {
        const bt = oneOf(b, BADGE_TONES, `${at}.badge.${k}`);
        return bt ? [[k, bt]] : [];
      }));
    }
    const l = link(c.link, fields, `${at}.link`); if (l) out.link = l;
    const sub = text(c.sub, `${at}.sub`, 300); slots(sub, fields, `${at}.sub`); if (sub) out.sub = sub;
    const width = int(c.width, `${at}.width`, 4, 80); if (width) out.width = width;
    const empty = text(c.empty, `${at}.empty`, 200); slots(empty, fields, `${at}.empty`); if (empty) out.empty = empty;
    const hint = text(c.hint, `${at}.hint`, 400); if (hint) out.hint = hint;
    if (bool(c.meter, `${at}.meter`)) out.meter = true;
    if (bool(c.screenOnly, `${at}.screenOnly`)) out.screenOnly = true;
    const show = oneOf(c.show, OUTPUTS, `${at}.show`); if (show) out.show = show;
    const group = text(c.group, `${at}.group`, 60); if (group) out.group = group;
    const pk = pickOf(c.pick, `${at}.pick`); if (pk) out.pick = pk;
    const rules = list(c.rules, `${at}.rules`, 4).flatMap((r, i) => rule(r, fields, `${at}.rules[${i}]`) ?? []); if (rules.length) out.rules = rules;
    const xl = xlStyle(c.xl, `${at}.xl`); if (xl && Object.keys(xl).length) out.xl = xl;
    if (bool(c.folded, `${at}.folded`)) out.folded = true;
    const dots = list(c.dots, `${at}.dots`, 4).flatMap((d, i) => {
      const a = `${at}.dots[${i}]`;
      if (!isObj(d)) { err(a, "must be {field, accent}"); return []; }
      unknownKeys(d, a, ["field", "accent"]);
      const df = fieldIn(d.field, fields, `${a}.field`), accent = oneOf(d.accent, ACCENTS, `${a}.accent`, true);
      return df && accent ? [{ field: df, accent }] : [];
    });
    if (dots.length) out.dots = dots;
    const sign = oneOf(c.sign, COLUMN_SIGNS, `${at}.sign`); if (sign) out.sign = sign;
    return out;
  };

  /** A cross-filter's slicer (#832): the param of one of the report's field filters. */
  const pickOf = (v: unknown, at: string): string | undefined => {
    if (v === undefined) return undefined;
    if (typeof v === "string" && params.has(v)) return v;
    err(at, `must be the param of one of the report's field filters (${[...params].join(", ") || "it has none"})`);
    return undefined;
  };

  /** A column's colouring rule (#828). */
  const rule = (r: unknown, fields: Set<string>, at: string): CellRule | null => {
    if (!isObj(r)) { err(at, "must be {kind, …}"); return null; }
    const kind = oneOf(r.kind, RULE_KINDS, `${at}.kind`, true);
    switch (kind) {
      case "bar": { unknownKeys(r, at, ["kind", "accent", "show"]); const a = oneOf(r.accent, ACCENTS, `${at}.accent`), show = oneOf(r.show, ["screen"] as const, `${at}.show`); return { kind, ...(a ? { accent: a } : {}), ...(show ? { show } : {}) }; }
      case "scale": {
        unknownKeys(r, at, ["kind", "low", "high"]);
        const low = oneOf(r.low, ACCENTS, `${at}.low`), high = oneOf(r.high, ACCENTS, `${at}.high`);
        return { kind, ...(low ? { low } : {}), ...(high ? { high } : {}) };
      }
      case "icons": {
        unknownKeys(r, at, ["kind", "set", "reverse"]);
        const set = oneOf(r.set, ICON_SETS, `${at}.set`);
        return { kind, ...(set ? { set } : {}), ...(bool(r.reverse, `${at}.reverse`) ? { reverse: true } : {}) };
      }
      case "when": {
        unknownKeys(r, at, ["kind", "op", "value", "accent", "field"]);
        const op = oneOf(r.op, CONDITION_OPS, `${at}.op`, true), accent = oneOf(r.accent, ACCENTS, `${at}.accent`, true);
        const field = fieldIn(r.field, fields, `${at}.field`, false);
        const val = r.value;
        const okVal = val === undefined || typeof val === "string" || typeof val === "number"
          || (Array.isArray(val) && val.length <= 50 && val.every((x) => typeof x === "string" || typeof x === "number"));
        if (!okVal) err(`${at}.value`, "must be text, a number or a list of up to 50");
        return op && accent && okVal ? { kind, op, accent, ...(val !== undefined ? { value: val as string | number | (string | number)[] } : {}), ...(field ? { field } : {}) } : null;
      }
      case "top": {
        unknownKeys(r, at, ["kind", "n", "bottom", "percent", "accent"]);
        const accent = oneOf(r.accent, ACCENTS, `${at}.accent`, true), n = int(r.n, `${at}.n`, 1, 100);
        return accent ? { kind, accent, ...(n ? { n } : {}), ...(bool(r.bottom, `${at}.bottom`) ? { bottom: true } : {}), ...(bool(r.percent, `${at}.percent`) ? { percent: true } : {}) } : null;
      }
      default: return null;
    }
  };

  const ids = new Set<string>();
  const blockId = (v: unknown, at: string): string | undefined => {
    if (v === undefined) return undefined;
    if (typeof v !== "string" || !/^[a-z][a-z0-9-]{0,30}$/.test(v)) { err(at, "must be a short id (lower-case letters, digits, -)"); return undefined; }
    if (ids.has(v)) err(at, `"${v}" is used twice`);
    ids.add(v);
    return v;
  };

  /** A block, its tab when it names one (#828: the blocks of a section shown a tab at a time) and where it shows (#943). */
  const block = (v: unknown, at: string): Block | null => {
    if (!isObj(v) || (v.tab === undefined && v.show === undefined)) return blockBody(v, at);
    const { tab: t, show: w, ...rest } = v;
    const tab = t === undefined ? undefined : text(t, `${at}.tab`, 40, true);
    const show = oneOf(w, OUTPUTS, `${at}.show`);
    const b = blockBody(rest, at);
    return b ? { ...b, ...(tab ? { tab } : {}), ...(show ? { show } : {}) } : null;
  };
  const blockBody = (v: unknown, at: string): Block | null => {
    if (!isObj(v)) { err(at, "must be an object {kind, …}"); return null; }
    const kind = oneOf(v.kind, BLOCK_KINDS, `${at}.kind`, true);
    switch (kind) {
      case "text": {
        unknownKeys(v, at, ["kind", "text"]);
        const t = text(v.text, `${at}.text`, L.text, true); slots(t, new Set(), `${at}.text`);
        return t ? { kind, text: t } : null;
      }
      case "tiles": {
        unknownKeys(v, at, ["kind", "items", "style"]);
        const style = oneOf(v.style, ["strip", "cards"] as const, `${at}.style`);
        const items = list(v.items, `${at}.items`, L.tiles, true).flatMap((t, i) => {
          const a = `${at}.items[${i}]`;
          if (!isObj(t)) { err(a, "must be a tile"); return []; }
          unknownKeys(t, a, ["label", "icon", "query", "value", "format", "tone", "sub", "alert", "link", "hint", "accent", "compare", "spark"]);
          const q = query(t.query, `${a}.query`); if (!q) return [];
          const label = text(t.label, `${a}.label`, L.title, true) ?? "";
          slots(label, q.fields, `${a}.label`);
          const value = fieldIn(t.value, q.fields, `${a}.value`) ?? "";
          const tile: Extract<Block, { kind: "tiles" }>["items"][number] = { label, query: q.q, value };
          const icon = oneOf(t.icon, TILE_ICONS, `${a}.icon`); if (icon) tile.icon = icon;
          const f = format(t.format, `${a}.format`); if (f) tile.format = f;
          const tn = tone(t.tone, `${a}.tone`); if (tn) tile.tone = tn;
          const sub = text(t.sub, `${a}.sub`, 300); slots(sub, q.fields, `${a}.sub`); if (sub) tile.sub = sub;
          if (t.alert !== undefined) {
            if (!isObj(t.alert)) err(`${a}.alert`, "must be {when, text}");
            else {
              const when = text(t.alert.when, `${a}.alert.when`, 100, true), at2 = text(t.alert.text, `${a}.alert.text`, 300, true);
              slots(when, q.fields, `${a}.alert.when`); slots(at2, q.fields, `${a}.alert.text`);
              if (when && at2) tile.alert = { when, text: at2 };
            }
          }
          const l = link(t.link, q.fields, `${a}.link`); if (l) tile.link = l;
          const hint = text(t.hint, `${a}.hint`, 400); if (hint) tile.hint = hint;
          const accent = oneOf(t.accent, ACCENTS, `${a}.accent`); if (accent) tile.accent = accent;
          if (t.compare !== undefined) {
            const c = t.compare, ca = `${a}.compare`;
            if (!isObj(c)) err(ca, "must be {offset?, label?, better?}");
            else {
              unknownKeys(c, ca, ["offset", "label", "better"]);
              const offset = int(c.offset, `${ca}.offset`, -L.window, -1), label = text(c.label, `${ca}.label`, 40);
              const better = oneOf(c.better, ["up", "down"] as const, `${ca}.better`);
              tile.compare = { ...(offset && offset !== -1 ? { offset } : {}), ...(label ? { label } : {}), ...(better ? { better } : {}) };
            }
          }
          if (t.spark !== undefined) {
            const sp = t.spark, sa = `${a}.spark`;
            if (sp === true) tile.spark = {};
            else if (!isObj(sp)) err(sa, "must be true or {points?, accent?}");
            else {
              unknownKeys(sp, sa, ["points", "accent"]);
              const points = int(sp.points, `${sa}.points`, 3, L.sparkPoints), ac = oneOf(sp.accent, ACCENTS, `${sa}.accent`);
              tile.spark = { ...(points ? { points } : {}), ...(ac ? { accent: ac } : {}) };
            }
          }
          return [tile];
        });
        return { kind, items, ...(style && style !== "strip" ? { style } : {}) };
      }
      case "table": {
        unknownKeys(v, at, ["kind", "id", "title", "query", "columns", "pivot", "total", "search", "searchParam", "filters", "rowAction", "pageSize", "density", "splitBy", "empty", "groupRows", "columnFilters"]);
        const q = query(v.query, `${at}.query`); if (!q) return null;
        const out: Extract<Block, { kind: "table" }> = { kind, query: q.q, columns: [] };
        const id = blockId(v.id, `${at}.id`); if (id) out.id = id;
        const title = text(v.title, `${at}.title`, L.title); slots(title, new Set(), `${at}.title`); if (title) out.title = title;
        out.columns = list(v.columns, `${at}.columns`, L.columns, !v.pivot).flatMap((c, i) => column(c, q.fields, `${at}.columns[${i}]`) ?? []);
        if (v.pivot !== undefined) {
          const p = v.pivot, a = `${at}.pivot`;
          if (!isObj(p)) err(a, "must be {rows, cols, value, …}");
          else {
            unknownKeys(p, a, ["rows", "cols", "value", "format", "formatField", "tone", "sub", "meter", "link", "colLabel", "after", "before", "rules", "group", "values", "nest", "rowTotal", "spark"]);
            const rows = strings(p.rows, `${a}.rows`, PIVOT_ROWS).filter((f, i) => fieldIn(f, q.fields, `${a}.rows[${i}]`));
            const after = p.after === undefined ? [] : strings(p.after, `${a}.after`, 4).filter((f, i) => fieldIn(f, q.fields, `${a}.after[${i}]`));
            const before = p.before === undefined ? [] : strings(p.before, `${a}.before`, 4).filter((f, i) => fieldIn(f, q.fields, `${a}.before[${i}]`));
            before.forEach((f, i) => { if (after.includes(f) || rows.includes(f) || before.indexOf(f) < i) err(`${a}.before[${i}]`, `${f} stands in the table already: name it once, in rows, before or after`); });
            const cols = fieldIn(p.cols, q.fields, `${a}.cols`), value = fieldIn(p.value, q.fields, `${a}.value`);
            if (!rows.length) err(`${a}.rows`, "names at least one field");
            if (rows.length && cols && value) {
              out.pivot = { rows, cols, value, ...(after.length ? { after } : {}), ...(before.length ? { before } : {}) };
              const f = format(p.format, `${a}.format`); if (f) out.pivot.format = f;
              const ff = fieldIn(p.formatField, q.fields, `${a}.formatField`, false); if (ff) out.pivot.formatField = ff;
              const tn = tone(p.tone, `${a}.tone`); if (tn) out.pivot.tone = tn;
              const sub = text(p.sub, `${a}.sub`, 300); slots(sub, q.fields, `${a}.sub`); if (sub) out.pivot.sub = sub;
              if (bool(p.meter, `${a}.meter`)) out.pivot.meter = true;
              const l = link(p.link, q.fields, `${a}.link`); if (l) out.pivot.link = l;
              const pr = list(p.rules, `${a}.rules`, 4).flatMap((r, i) => rule(r, q.fields, `${a}.rules[${i}]`) ?? []); if (pr.length) out.pivot.rules = pr;
              const g = fieldIn(p.group, q.fields, `${a}.group`, false); if (g) out.pivot.group = g;
              const vals = list(p.values, `${a}.values`, 4).flatMap((x, i) => {
                const va = `${a}.values[${i}]`;
                if (!isObj(x)) { err(va, "must be {field, label}"); return []; }
                unknownKeys(x, va, ["field", "label", "badge", "width", "rules", "xl"]);
                const label = text(x.label, `${va}.label`, 60, true), c = column(x, q.fields, va);
                return c && label ? [{ field: c.field, label, ...(c.badge ? { badge: c.badge } : {}), ...(c.width ? { width: c.width } : {}), ...(c.rules ? { rules: c.rules } : {}), ...(c.xl ? { xl: c.xl } : {}) }] : [];
              });
              if (p.spark !== undefined) {
                const sa = `${a}.spark`, sp = p.spark;
                if (!isObj(sp)) err(sa, "must be {kind?, color?, label?, markers?}");
                else {
                  unknownKeys(sp, sa, ["kind", "color", "label", "markers"]);
                  const spark: SparkSpec = {};
                  const k = oneOf(sp.kind, SPARK_KINDS, `${sa}.kind`); if (k) spark.kind = k;
                  const c = xlColor(sp.color, `${sa}.color`); if (c && c !== "none") spark.color = c;
                  const lb = text(sp.label, `${sa}.label`, 40); if (lb) spark.label = lb;
                  if (bool(sp.markers, `${sa}.markers`)) spark.markers = true;
                  out.pivot.spark = spark;
                }
              }
              if (vals.length) {
                if (g) err(`${a}.values`, "a pivot takes values or group, not both");
                else if (vals[0].field !== value) err(`${a}.values`, "its first field is the pivot's value");
                else out.pivot.values = vals;
              }
              const rt = text(p.rowTotal, `${a}.rowTotal`, 40); if (rt) out.pivot.rowTotal = rt;
              if (bool(p.nest, `${a}.nest`)) { if (out.pivot.values) out.pivot.nest = true; else err(`${a}.nest`, "nests values: give values"); }
            }
          }
        }
        if (v.total !== undefined) {
          if (v.total === true || v.total === false) { if (v.total) out.total = true; }
          else { const t = strings(v.total, `${at}.total`, L.columns); if (t.length) out.total = t; }
        }
        const search = strings(v.search, `${at}.search`, 8).filter((f, i) => fieldIn(f, q.fields, `${at}.search[${i}]`)); if (search.length) out.search = search;
        if (v.searchParam !== undefined) { if (typeof v.searchParam === "string" && /^[a-z][A-Za-z0-9]{0,15}$/.test(v.searchParam)) out.searchParam = v.searchParam; else err(`${at}.searchParam`, "must be a short word"); }
        const filters = list(v.filters, `${at}.filters`, 6).flatMap((f, i) => {
          const a = `${at}.filters[${i}]`;
          if (!isObj(f)) { err(a, "must be {field, label?, param?}"); return []; }
          unknownKeys(f, a, ["field", "label", "param"]);
          const field = fieldIn(f.field, q.fields, `${a}.field`); if (!field) return [];
          const one: { field: string; label?: string; param?: string } = { field };
          const label = text(f.label, `${a}.label`, L.title); if (label) one.label = label;
          if (f.param !== undefined) { if (typeof f.param === "string" && /^[a-z][A-Za-z0-9]{0,15}$/.test(f.param)) one.param = f.param; else err(`${a}.param`, "must be a short word"); }
          return [one];
        });
        if (filters.length) out.filters = filters;
        if (v.rowAction !== undefined) {
          const act = oneOf(v.rowAction, Object.keys(ROW_ACTIONS) as RowAction[], `${at}.rowAction`);
          if (act && (q.q.source !== ROW_ACTIONS[act] || q.q.measures)) err(`${at}.rowAction`, `${act} is typed on the ${ROW_ACTIONS[act]} source's own rows`);
          else if (act) out.rowAction = act;
        }
        const ps = int(v.pageSize, `${at}.pageSize`, 5, L.pageSize); if (ps) out.pageSize = ps;
        const split = fieldIn(v.splitBy, q.fields, `${at}.splitBy`, false); if (split) out.splitBy = split;
        const density = oneOf(v.density, ["compact", "comfortable"] as const, `${at}.density`); if (density === "compact") out.density = density;
        const empty = text(v.empty, `${at}.empty`, 200); if (empty) out.empty = empty;
        if (v.groupRows !== undefined) {
          const g = v.groupRows, a = `${at}.groupRows`;
          if (!isObj(g)) err(a, "must be {by, open?, total?, band?}");
          else {
            unknownKeys(g, a, ["by", "open", "total", "band"]);
            const by = fieldIn(g.by, q.fields, `${a}.by`);
            if (by && out.pivot) err(a, "a pivot's rows are grouped already");
            else if (by) out.groupRows = { by, ...(bool(g.open, `${a}.open`) ? { open: true } : {}), ...(bool(g.total, `${a}.total`) ? { total: true } : {}), ...(bool(g.band, `${a}.band`) ? { band: true } : {}) };
          }
        }
        if (bool(v.columnFilters, `${at}.columnFilters`)) out.columnFilters = true;
        if (!out.columns.length && !out.pivot) err(at, "a table needs its columns or a pivot");
        return out;
      }
      case "cards": {
        unknownKeys(v, at, ["kind", "query", "title", "sub", "icon", "link", "badge", "stats", "meters", "notes", "links"]);
        const q = query(v.query, `${at}.query`); if (!q) return null;
        const f = q.fields;
        const title = text(v.title, `${at}.title`, L.title, true) ?? ""; slots(title, f, `${at}.title`);
        const out: Extract<Block, { kind: "cards" }> = { kind, query: q.q, title };
        const sub = text(v.sub, `${at}.sub`, 300); slots(sub, f, `${at}.sub`); if (sub) out.sub = sub;
        if (v.icon !== undefined) { if (v.icon === "line") out.icon = "line"; else err(`${at}.icon`, 'the one card icon is "line"'); }
        const l = link(v.link, f, `${at}.link`); if (l) out.link = l;
        if (v.badge !== undefined) {
          const b = v.badge, a = `${at}.badge`;
          if (!isObj(b)) err(a, "must be {text, when?, link?, hint?}");
          else {
            unknownKeys(b, a, ["text", "when", "link", "hint"]);
            const t = text(b.text, `${a}.text`, 200, true); slots(t, f, `${a}.text`);
            const when = text(b.when, `${a}.when`, 100); slots(when, f, `${a}.when`);
            const bl = link(b.link, f, `${a}.link`), hint = text(b.hint, `${a}.hint`, 300); slots(hint, f, `${a}.hint`);
            if (t) out.badge = { text: t, ...(when ? { when } : {}), ...(bl ? { link: bl } : {}), ...(hint ? { hint } : {}) };
          }
        }
        out.stats = list(v.stats, `${at}.stats`, L.cardStats).flatMap((s, i) => {
          const a = `${at}.stats[${i}]`;
          if (!isObj(s)) { err(a, "must be {label, value, …}"); return []; }
          unknownKeys(s, a, ["label", "value", "format", "tone", "link", "hint"]);
          const label = text(s.label, `${a}.label`, L.title, true), value = fieldIn(s.value, f, `${a}.value`);
          if (!label || !value) return [];
          const st: NonNullable<typeof out.stats>[number] = { label, value };
          const fm = format(s.format, `${a}.format`); if (fm) st.format = fm;
          const tn = tone(s.tone, `${a}.tone`); if (tn) st.tone = tn;
          const sl = link(s.link, f, `${a}.link`); if (sl) st.link = sl;
          const hint = text(s.hint, `${a}.hint`, 300); if (hint) st.hint = hint;
          return [st];
        });
        out.meters = list(v.meters, `${at}.meters`, 4).flatMap((m, i) => {
          const a = `${at}.meters[${i}]`;
          if (!isObj(m)) { err(a, "must be {label, value, …}"); return []; }
          unknownKeys(m, a, ["label", "value", "link", "hint"]);
          const label = text(m.label, `${a}.label`, L.title, true), value = fieldIn(m.value, f, `${a}.value`);
          if (!label || !value) return [];
          const ml = link(m.link, f, `${a}.link`), hint = text(m.hint, `${a}.hint`, 300);
          return [{ label, value, ...(ml ? { link: ml } : {}), ...(hint ? { hint } : {}) }];
        });
        out.notes = strings(v.notes, `${at}.notes`, 4);
        out.notes.forEach((n, i) => slots(n, f, `${at}.notes[${i}]`));
        out.links = list(v.links, `${at}.links`, 4).flatMap((x, i) => {
          const a = `${at}.links[${i}]`;
          if (!isObj(x)) { err(a, "must be {text, link, when?}"); return []; }
          unknownKeys(x, a, ["text", "link", "when"]);
          const t = text(x.text, `${a}.text`, 200, true); slots(t, f, `${a}.text`);
          const xl = link(x.link, f, `${a}.link`), when = text(x.when, `${a}.when`, 100); slots(when, f, `${a}.when`);
          return t && xl ? [{ text: t, link: xl, ...(when ? { when } : {}) }] : [];
        });
        return out;
      }
      case "meters": {
        unknownKeys(v, at, ["kind", "query", "label", "value", "text", "sub", "link", "tone", "each"]);
        const q = query(v.query, `${at}.query`); if (!q) return null;
        const label = text(v.label, `${at}.label`, L.title, true) ?? ""; slots(label, q.fields, `${at}.label`);
        const value = fieldIn(v.value, q.fields, `${at}.value`) ?? "";
        const out: Extract<Block, { kind: "meters" }> = { kind, query: q.q, label, value };
        const each = fieldIn(v.each, q.fields, `${at}.each`, false); if (each) out.each = each;
        for (const k of ["text", "sub"] as const) { const t = text(v[k], `${at}.${k}`, 300); slots(t, q.fields, `${at}.${k}`); if (t) out[k] = t; }
        const l = link(v.link, q.fields, `${at}.link`); if (l) out.link = l;
        const tn = tone(v.tone, `${at}.tone`); if (tn) out.tone = tn;
        return out;
      }
      case "notes": {
        unknownKeys(v, at, ["kind", "query", "text", "lead", "badge", "tone", "link", "empty", "shown"]);
        const q = query(v.query, `${at}.query`); if (!q) return null;
        const t = text(v.text, `${at}.text`, 400, true) ?? ""; slots(t, q.fields, `${at}.text`);
        const out: Extract<Block, { kind: "notes" }> = { kind, query: q.q, text: t };
        const lead = text(v.lead, `${at}.lead`, 200); if (lead) { slots(lead, q.fields, `${at}.lead`); out.lead = lead; }
        const badge = fieldIn(v.badge, q.fields, `${at}.badge`, false); if (badge) out.badge = badge;
        const tn = tone(v.tone, `${at}.tone`); if (tn) out.tone = tn;
        const l = link(v.link, q.fields, `${at}.link`); if (l) out.link = l;
        const empty = text(v.empty, `${at}.empty`, 200); if (empty) out.empty = empty;
        const shown = int(v.shown, `${at}.shown`, 1, 50); if (shown) out.shown = shown;
        return out;
      }
      case "chart": {
        unknownKeys(v, at, ["kind", "id", "title", "form", "query", "x", "y", "series", "each", "targets", "stacked", "horizontal", "labels", "curve", "unit", "height", "colors", "link", "pick", "empty", "xl"]);
        const q = query(v.query, `${at}.query`); if (!q) return null;
        const form = oneOf(v.form, CHART_FORMS, `${at}.form`, true);
        const x = fieldIn(v.x, q.fields, `${at}.x`), y = strings(v.y, `${at}.y`, 6).filter((f, i) => fieldIn(f, q.fields, `${at}.y[${i}]`));
        if (!y.length) err(`${at}.y`, "names at least one value");
        if (!form || !x || !y.length) return null;
        const out: Extract<Block, { kind: "chart" }> = { kind, form, query: q.q, x, y };
        const id = blockId(v.id, `${at}.id`); if (id) out.id = id;
        const title = text(v.title, `${at}.title`, L.title); slots(title, new Set(), `${at}.title`); if (title) out.title = title;
        const series = fieldIn(v.series, q.fields, `${at}.series`, false); if (series) out.series = series;
        const each = fieldIn(v.each, q.fields, `${at}.each`, false); if (each) out.each = each;
        const targets = list(v.targets, `${at}.targets`, L.targets).flatMap((t, i): { value?: number; field?: string; avg?: true; label: string }[] => {
          const a = `${at}.targets[${i}]`;
          if (!isObj(t)) { err(a, "must be {value | field | avg, label}"); return []; }
          unknownKeys(t, a, ["value", "field", "avg", "label"]);
          const label = text(t.label, `${a}.label`, 40, true) ?? "";
          if (t.avg !== undefined) {
            if (t.avg !== true || t.value !== undefined || t.field !== undefined) { err(a, "avg must be true, without value or field"); return []; }
            return [{ avg: true, label }];
          }
          if (typeof t.value === "number") return [{ value: t.value, label }];
          const field = fieldIn(t.field, q.fields, `${a}.field`);
          return field ? [{ field, label }] : [];
        });
        if (targets.length) out.targets = targets;
        if (v.stacked !== undefined) { if (v.stacked === "percent" || typeof v.stacked === "boolean") { if (v.stacked) out.stacked = v.stacked; } else err(`${at}.stacked`, 'must be true, false or "percent"'); }
        if (bool(v.horizontal, `${at}.horizontal`)) out.horizontal = true;
        const lb = bool(v.labels, `${at}.labels`); if (lb !== undefined) out.labels = lb;
        const curve = oneOf(v.curve, ["smooth", "linear", "step"] as const, `${at}.curve`); if (curve) out.curve = curve;
        const unit = text(v.unit, `${at}.unit`, 20); if (unit) out.unit = unit;
        const h = int(v.height, `${at}.height`, 120, 800); if (h) out.height = h;
        const colors = list(v.colors, `${at}.colors`, 6).flatMap((c, i) => oneOf(c, ACCENTS, `${at}.colors[${i}]`) ?? []); if (colors.length) out.colors = colors;
        const l = link(v.link, q.fields, `${at}.link`); if (l) out.link = l;
        const pk = pickOf(v.pick, `${at}.pick`); if (pk) out.pick = pk;
        const empty = text(v.empty, `${at}.empty`, 200); if (empty) out.empty = empty;
        if (v.xl !== undefined) {
          if (!isObj(v.xl)) err(`${at}.xl`, "must be {cols?, rows?}");
          else {
            unknownKeys(v.xl, `${at}.xl`, ["cols", "rows"]);
            const cols = int(v.xl.cols, `${at}.xl.cols`, 3, 30), rows = int(v.xl.rows, `${at}.xl.rows`, 6, 60);
            if (cols || rows) out.xl = { ...(cols ? { cols } : {}), ...(rows ? { rows } : {}) };
          }
        }
        return out;
      }
      case "drawing": {
        unknownKeys(v, at, ["kind", "id", "title", "query", "rows", "items"]);
        const q = v.query === undefined ? null : query(v.query, `${at}.query`);
        const fields = q?.fields ?? new Set<string>();
        const rows = int(v.rows, `${at}.rows`, 1, 60);
        if (rows === undefined) err(`${at}.rows`, "is required (the rows it takes, 1–60)");
        const items = list(v.items, `${at}.items`, L.shapes, true).flatMap((x, i): ShapeSpec[] => {
          const a = `${at}.items[${i}]`;
          if (!isObj(x)) { err(a, "must be {shape, at, …}"); return []; }
          unknownKeys(x, a, ["shape", "at", "fill", "line", "lineWidth", "shadow", "rotate", "text", "size", "bold", "italic", "color", "align", "valign", "go"]);
          const shape = oneOf(x.shape, SHAPES, `${a}.shape`, true);
          let place: ShapeSpec["at"] | undefined;
          if (!isObj(x.at)) err(`${a}.at`, "must be {col, row, cols, rows} (0-based cells under the block)");
          else {
            unknownKeys(x.at, `${a}.at`, ["col", "row", "cols", "rows"]);
            const col = int(x.at.col, `${a}.at.col`, 0, 40), row = int(x.at.row, `${a}.at.row`, 0, 59), cols = int(x.at.cols, `${a}.at.cols`, 1, 40), rs = int(x.at.rows, `${a}.at.rows`, 1, 60);
            if ([col, row, cols, rs].some((n) => n === undefined)) err(`${a}.at`, "needs col, row, cols and rows");
            else { place = { col: col!, row: row!, cols: cols!, rows: rs! }; if (rows !== undefined && row! + rs! > rows) err(`${a}.at`, `reaches row ${row! + rs!}; the drawing takes ${rows}`); }
          }
          if (!shape || !place) return [];
          const out: ShapeSpec = { shape, at: place };
          const fill = xlColor(x.fill, `${a}.fill`, true); if (fill) out.fill = fill;
          const line = xlColor(x.line, `${a}.line`, true); if (line) out.line = line;
          if (x.lineWidth !== undefined) { if (typeof x.lineWidth === "number" && x.lineWidth >= 0.25 && x.lineWidth <= 6) out.lineWidth = x.lineWidth; else err(`${a}.lineWidth`, "must be 0.25–6 (points)"); }
          if (bool(x.shadow, `${a}.shadow`)) out.shadow = true;
          const rot = int(x.rotate, `${a}.rotate`, -360, 360); if (rot) out.rotate = rot;
          const t = text(x.text, `${a}.text`, 400); slots(t, fields, `${a}.text`); if (t) out.text = t;
          const size = int(x.size, `${a}.size`, 6, 72); if (size) out.size = size;
          if (bool(x.bold, `${a}.bold`)) out.bold = true;
          if (bool(x.italic, `${a}.italic`)) out.italic = true;
          const color = xlColor(x.color, `${a}.color`); if (color && color !== "none") out.color = color;
          const align = oneOf(x.align, XL_ALIGNS, `${a}.align`); if (align) out.align = align;
          const valign = oneOf(x.valign, XL_VALIGNS, `${a}.valign`); if (valign) out.valign = valign;
          if (x.go !== undefined) { if (typeof x.go === "string" && x.go) { out.go = x.go; gos.push({ at: `${a}.go`, page: x.go }); } else err(`${a}.go`, "must be a page's id"); }
          return [out];
        });
        if (rows === undefined || !items.length) return null;
        const out: Extract<Block, { kind: "drawing" }> = { kind, rows, items, ...(q ? { query: q.q } : {}) };
        const id = blockId(v.id, `${at}.id`); if (id) out.id = id;
        const title = text(v.title, `${at}.title`, L.title); slots(title, new Set(), `${at}.title`); if (title) out.title = title;
        return out;
      }
      case "search": {
        unknownKeys(v, at, ["kind", "title"]);
        const title = text(v.title, `${at}.title`, L.title); slots(title, new Set(), `${at}.title`);
        return { kind, ...(title ? { title } : {}) };
      }
      case "tree": {
        unknownKeys(v, at, ["kind", "id", "title", "query", "levels", "open", "empty"]);
        const q = query(v.query, `${at}.query`); if (!q) return null;
        const f = q.fields;
        const levels = list(v.levels, `${at}.levels`, 4, true).flatMap((l, i): Extract<Block, { kind: "tree" }>["levels"] => {
          const a = `${at}.levels[${i}]`;
          if (!isObj(l)) { err(a, "must be {by, title?, …}"); return []; }
          unknownKeys(l, a, ["by", "title", "sub", "badge", "tone", "link", "stats"]);
          const by = fieldIn(l.by, f, `${a}.by`); if (!by) return [];
          const out: Extract<Block, { kind: "tree" }>["levels"][number] = { by };
          const title = text(l.title, `${a}.title`, 200); slots(title, f, `${a}.title`); if (title) out.title = title;
          const sub = text(l.sub, `${a}.sub`, 300); slots(sub, f, `${a}.sub`); if (sub) out.sub = sub;
          const badge = fieldIn(l.badge, f, `${a}.badge`, false); if (badge) out.badge = badge;
          const tn = tone(l.tone, `${a}.tone`); if (tn) out.tone = tn;
          const lk = link(l.link, f, `${a}.link`); if (lk) out.link = lk;
          const stats = list(l.stats, `${a}.stats`, 3).flatMap((x, j) => {
            const b = `${a}.stats[${j}]`;
            if (!isObj(x)) { err(b, "must be {label, value, format?}"); return []; }
            unknownKeys(x, b, ["label", "value", "format"]);
            const label = text(x.label, `${b}.label`, 40, true), value = fieldIn(x.value, f, `${b}.value`), fm = format(x.format, `${b}.format`);
            return label && value ? [{ label, value, ...(fm ? { format: fm } : {}) }] : [];
          });
          if (stats.length) out.stats = stats;
          return [out];
        });
        if (!levels.length) { err(`${at}.levels`, "is required (1 to 4 levels)"); return null; }
        const out: Extract<Block, { kind: "tree" }> = { kind, query: q.q, levels };
        const id = blockId(v.id, `${at}.id`); if (id) out.id = id;
        const title = text(v.title, `${at}.title`, L.title); slots(title, new Set(), `${at}.title`); if (title) out.title = title;
        const open = int(v.open, `${at}.open`, 0, 4); if (open !== undefined) out.open = open;
        const empty = text(v.empty, `${at}.empty`, 200); if (empty) out.empty = empty;
        return out;
      }
      default:
        return null;
    }
  };

  // ---- the look (#823): the Excel file's font, sizes and colours, each over its default
  const hex = (v: unknown, at: string): string | undefined => {
    if (v === undefined) return undefined;
    if (typeof v !== "string" || !/^[0-9A-Fa-f]{6}$/.test(v)) { err(at, "must be a colour RRGGBB (6 hex digits, e.g. 1A8150)"); return undefined; }
    return v.toUpperCase();
  };
  function lookOf(v: unknown): ReportLook | undefined {
    if (v === undefined) return undefined;
    if (!isObj(v)) { err("look", "must be {excel}"); return undefined; }
    unknownKeys(v, "look", ["excel"]);
    if (v.excel === undefined) return undefined;
    if (!isObj(v.excel)) { err("look.excel", "must be an object"); return undefined; }
    const x = v.excel, at = "look.excel", out: NonNullable<ReportLook["excel"]> = {};
    unknownKeys(x, at, ["font", ...Object.keys(LOOK_RANGES), ...LOOK_COLORS, "series", "lines", "bands", "grid", "heads", "zero", "titleAlign"]);
    const font = oneOf(x.font, LOOK_FONTS, `${at}.font`); if (font) out.font = font;
    if (typeof x.bands === "boolean") out.bands = x.bands; else bool(x.bands, `${at}.bands`);
    const grid = oneOf(x.grid, EXCEL_GRIDS, `${at}.grid`); if (grid) out.grid = grid;
    const heads = oneOf(x.heads, EXCEL_HEADS, `${at}.heads`); if (heads) out.heads = heads;
    const zero = oneOf(x.zero, EXCEL_ZEROS, `${at}.zero`); if (zero) out.zero = zero;
    const titleAlign = oneOf(x.titleAlign, EXCEL_ALIGNS, `${at}.titleAlign`); if (titleAlign) out.titleAlign = titleAlign;
    for (const [k, [lo, hi]] of Object.entries(LOOK_RANGES) as [keyof typeof LOOK_RANGES, readonly [number, number]][]) { const n = int(x[k], `${at}.${k}`, lo, hi); if (n !== undefined) out[k] = n; }
    for (const k of LOOK_COLORS) { const c = hex(x[k], `${at}.${k}`); if (c) out[k] = c; }
    const series = list(x.series, `${at}.series`, 8).flatMap((c, i) => hex(c, `${at}.series[${i}]`) ?? []); if (series.length) out.series = series;
    if (x.lines !== undefined) {
      if (!isObj(x.lines)) err(`${at}.lines`, "must be {TR?, LV?, MB?}");
      else {
        unknownKeys(x.lines, `${at}.lines`, ["TR", "LV", "MB"]);
        const lines: Partial<Record<ProductLine, string>> = {};
        for (const k of PRODUCT_LINES) { const c = hex(x.lines[k], `${at}.lines.${k}`); if (c) lines[k] = c; }
        if (Object.keys(lines).length) out.lines = lines;
      }
    }
    return Object.keys(out).length ? { excel: out } : undefined;
  }

  /** A page's sheet in the Excel file (#948). */
  function sheetOf(v: unknown, at: string): SheetSpec | undefined {
    if (v === undefined) return undefined;
    if (!isObj(v)) { err(at, "must be {name?, into?, order?, color?, hidden?, freeze?, print?}"); return undefined; }
    unknownKeys(v, at, ["name", "into", "order", "color", "hidden", "freeze", "print"]);
    const out: SheetSpec = {};
    const name = sheetText(v.name, `${at}.name`); if (name) out.name = name;
    if (v.into !== undefined) { if (typeof v.into === "string" && v.into) out.into = v.into; else err(`${at}.into`, "must be a page's id"); }
    const order = int(v.order, `${at}.order`, 1, 99); if (order !== undefined) out.order = order;
    const color = hex(v.color, `${at}.color`); if (color) out.color = color;
    if (bool(v.hidden, `${at}.hidden`)) out.hidden = true;
    if (v.freeze !== undefined) {
      if (!isObj(v.freeze)) err(`${at}.freeze`, "must be {rows?, cols?}");
      else {
        unknownKeys(v.freeze, `${at}.freeze`, ["rows", "cols"]);
        const rows = int(v.freeze.rows, `${at}.freeze.rows`, 0, 30), cols = int(v.freeze.cols, `${at}.freeze.cols`, 0, 10);
        out.freeze = { ...(rows !== undefined ? { rows } : {}), ...(cols !== undefined ? { cols } : {}) };
      }
    }
    if (out.hidden && out.into) err(`${at}.hidden`, "a page written on another's sheet shows with it: hide that page's sheet");
    const print = printOf(v.print, `${at}.print`); if (print) out.print = print;
    return Object.keys(out).length ? out : undefined;
  }
  /** A sheet's print (#948). */
  function printOf(v: unknown, at: string): PrintSpec | undefined {
    if (v === undefined) return undefined;
    if (!isObj(v)) { err(at, "must be {paper?, orientation?, fitWide?, fitTall?, header?, footer?}"); return undefined; }
    unknownKeys(v, at, ["paper", "orientation", "fitWide", "fitTall", "header", "footer"]);
    const out: PrintSpec = {};
    const paper = oneOf(v.paper, PAPERS, `${at}.paper`); if (paper) out.paper = paper;
    const o = oneOf(v.orientation, ["landscape", "portrait"] as const, `${at}.orientation`); if (o) out.orientation = o;
    const fw = int(v.fitWide, `${at}.fitWide`, 0, 5); if (fw !== undefined) out.fitWide = fw;
    const ft = int(v.fitTall, `${at}.fitTall`, 0, 50); if (ft !== undefined) out.fitTall = ft;
    for (const k of ["header", "footer"] as const) {
      const t = text(v[k], `${at}.${k}`, 200);
      const bad = t?.match(/\{(?!(title|sheet|date|page|pages)\})[^}]*\}/);
      if (bad) err(`${at}.${k}`, `"${bad[0]}" is none of {title} {sheet} {date} {page} {pages}`); else if (t !== undefined) out[k] = t;
    }
    return Object.keys(out).length ? out : undefined;
  }
  /** An Excel sheet's name: at most 31 characters, none of \ / ? * [ ] : */
  function sheetText(v: unknown, at: string): string | undefined {
    const t = text(v, at, 31);
    if (t && /[\\/?*[\]:]/.test(t)) { err(at, "an Excel sheet's name may not hold \\ / ? * [ ] :"); return undefined; }
    return t;
  }

  /** How the Excel file is walked (#948). */
  function navOf(v: unknown): ExcelNav | undefined {
    if (v === undefined) return undefined;
    if (!isObj(v)) { err("excelNav", "must be {index?, back?}"); return undefined; }
    unknownKeys(v, "excelNav", ["index", "back", "print", "period", "shift", "protect", "fileName", "dateFormat"]);
    const out: ExcelNav = {};
    const index = sheetText(v.index, "excelNav.index"); if (index) out.index = index;
    if (v.back !== undefined) out.back = bool(v.back, "excelNav.back") ?? false;
    const print = printOf(v.print, "excelNav.print"); if (print) out.print = print;
    if (bool(v.period, "excelNav.period")) out.period = true;
    if (bool(v.shift, "excelNav.shift")) out.shift = true;
    if (v.protect !== undefined) {
      if (!isObj(v.protect)) err("excelNav.protect", "must be {edit?}");
      else {
        unknownKeys(v.protect, "excelNav.protect", ["edit"]);
        const edit = strings(v.protect.edit, "excelNav.protect.edit", OPEN_CELLS.length).flatMap((e, i) => oneOf(e, OPEN_CELLS, `excelNav.protect.edit[${i}]`) ?? []);
        out.protect = edit.length ? { edit } : {};
      }
    }
    const fileName = text(v.fileName, "excelNav.fileName", 120);
    if (fileName) {
      const bad = fileName.match(/\{(?!(title|day|from|to|variant)\})[^}]*\}/);
      if (bad) err("excelNav.fileName", `"${bad[0]}" is none of {title} {day} {from} {to} {variant}`);
      else if (/[\\/:*?"<>|]/.test(fileName)) err("excelNav.fileName", "a file name may not hold \\ / : * ? \" < > |");
      else out.fileName = fileName;
    }
    const df = oneOf(v.dateFormat, DATE_FORMATS, "excelNav.dateFormat"); if (df) out.dateFormat = df;
    return Object.keys(out).length ? out : undefined;
  }

  // ---- the definition
  unknownKeys(raw, "definition", ["v", "title", "about", "audience", "kind", "look", "excelNav", "form", "variants", "filters", "pages", "presets", "schedules"]);
  if (raw.v !== REPORT_SPEC_V) err("v", `must be ${REPORT_SPEC_V}`);
  const title = text(raw.title, "title", L.title, true) ?? "";
  const about = text(raw.about, "about", L.text);
  const audience = text(raw.audience, "audience", L.title * 2);
  const kind = oneOf(raw.kind, REPORT_KINDS, "kind");
  const look = lookOf(raw.look), excelNav = navOf(raw.excelNav);
  const kinds = new Set<string>(), params = new Set<string>();
  const filters = list(raw.filters, "filters", FILTER_KINDS.length + 5).flatMap((f, i): FilterSpec[] => {
    const a = `filters[${i}]`;
    if (!isObj(f)) { err(a, "must be {kind, label?, default?}"); return []; }
    unknownKeys(f, a, ["kind", "label", "default", "field", "source", "param"]);
    const kind = oneOf(f.kind, FILTER_KINDS, `${a}.kind`, true); if (!kind) return [];
    if (kind !== "field" && kinds.has(kind)) err(a, `${kind} is offered twice`);
    kinds.add(kind);
    const out: FilterSpec = { kind };
    if (kind === "field") {
      // a slicer (#828): a field of a source, its choices that source's values; in the address as its param
      const src = typeof f.source === "string" ? sourceOf(f.source) : null;
      if (!src) { err(`${a}.source`, `must be a report source: "${String(f.source)}" is none`); return []; }
      const field = fieldIn(f.field, new Set(src.columns.map((c) => c.id)), `${a}.field`); if (!field) return [];
      const param = f.param === undefined ? field : typeof f.param === "string" && /^[a-z][A-Za-z0-9]{0,15}$/.test(f.param) ? f.param : (err(`${a}.param`, "must be a short word"), "");
      if (RESERVED_PARAMS.includes(param)) err(`${a}.param`, `"${param}" is a filter of the report's own (${RESERVED_PARAMS.join(", ")}): name another param`);
      if (params.has(param)) err(`${a}.param`, `"${param}" is used twice`);
      params.add(param);
      out.field = field; out.source = src.id; if (f.param !== undefined) out.param = param;
    } else for (const k of ["field", "source", "param"]) if (f[k] !== undefined) err(`${a}.${k}`, "only a field filter names a field");
    const label = text(f.label, `${a}.label`, 40); if (label) out.label = label;
    if (f.default !== undefined) {
      if (kind === "period") { const d = oneOf(f.default, [...PERIOD_DEFAULTS, NEWEST_DAY] as const, `${a}.default`); if (d) out.default = d; }
      else if (kind === "shift") { const d = oneOf(f.default, ["full", "day", "night"] as const, `${a}.default`); if (d) out.default = d; }
      else err(`${a}.default`, `a ${kind} filter has no default`);
    }
    return [out];
  });
  if (kinds.has("day") && kinds.has("period")) err("filters", "a report reads one day or a period, not both");
  const form = oneOf(raw.form, EXCEL_FORMS, "form");
  if (form && !kinds.has("day")) err("form", "the form is of one day: offer the day filter");
  if (excelNav?.shift && !kinds.has("shift")) err("excelNav.shift", "a Shift cell needs a shift filter");
  const pageIds = new Set<string>();
  let blocks = 0;
  const pages = list(raw.pages, "pages", L.pages, true).flatMap((p, i): PageSpec[] => {
    const a = `pages[${i}]`;
    if (!isObj(p)) { err(a, "must be {id, title, sections}"); return []; }
    unknownKeys(p, a, ["id", "title", "show", "screenLast", "sheet", "sections"]);
    const id = typeof p.id === "string" && /^[a-z][a-z0-9-]{0,30}$/.test(p.id) ? p.id : (err(`${a}.id`, "must be a short id (lower-case letters, digits, -)"), "");
    if (id && pageIds.has(id)) err(`${a}.id`, `"${id}" is used twice`);
    pageIds.add(id);
    const pt = text(p.title, `${a}.title`, 31, true) ?? ""; // an Excel sheet's name is at most 31 characters
    if (/[\\/?*[\]:]/.test(pt)) err(`${a}.title`, "an Excel sheet's name may not hold \\ / ? * [ ] :");
    const sections = list(p.sections, `${a}.sections`, L.sections, true).flatMap((s, j): SectionSpec[] => {
      const b = `${a}.sections[${j}]`;
      if (!isObj(s)) { err(b, "must be {title?, blocks}"); return []; }
      unknownKeys(s, b, ["id", "title", "note", "span", "cols", "frame", "accent", "show", "blocks"]);
      const out: SectionSpec = { blocks: [] };
      const sid = blockId(s.id, `${b}.id`); if (sid) out.id = sid;
      const st = text(s.title, `${b}.title`, L.title); slots(st, new Set(), `${b}.title`); if (st) out.title = st;
      const note = text(s.note, `${b}.note`, 400); slots(note, new Set(), `${b}.note`); if (note) out.note = note;
      const span = int(s.span, `${b}.span`, 1, 5); if (span && span < 5) out.span = span;
      const cols = int(s.cols, `${b}.cols`, 1, 3); if (cols && cols > 1) out.cols = cols;
      if (bool(s.frame, `${b}.frame`)) out.frame = true;
      const accent = oneOf(s.accent, ACCENTS, `${b}.accent`); if (accent) out.accent = accent;
      const show = oneOf(s.show, OUTPUTS, `${b}.show`); if (show) out.show = show;
      out.blocks = list(s.blocks, `${b}.blocks`, L.blocks, true).flatMap((x, k) => { blocks++; return block(x, `${b}.blocks[${k}]`) ?? []; });
      return [out];
    });
    const show = oneOf(p.show, OUTPUTS, `${a}.show`);
    const sheet = sheetOf(p.sheet, `${a}.sheet`);
    return id && pt ? [{ id, title: pt, ...(show ? { show } : {}), ...(p.screenLast === true ? { screenLast: true } : {}), ...(sheet ? { sheet } : {}), sections }] : [];
  });
  // a page written on another's sheet: that page is there, and keeps a sheet of its own
  for (const [i, p] of pages.entries()) {
    const into = p.sheet?.into;
    if (!into) continue;
    const to = pages.find((x) => x.id === into);
    if (!to || to === p) err(`pages[${i}].sheet.into`, `"${into}" is no other page of the report`);
    else if (to.sheet?.into) err(`pages[${i}].sheet.into`, `"${into}" is itself written on another sheet`);
  }
  // a file shows one sheet at least
  const inFile = pages.filter((p) => p.show !== "screen" && !p.sheet?.into);
  if (inFile.length && inFile.every((p) => p.sheet?.hidden)) err("pages", "every sheet of the Excel file is hidden: one at least shows");
  for (const g of gos) if (!pageIds.has(g.page)) err(g.at, `"${g.page}" is no page of the report`);
  for (const o of OUTPUTS) if (pages.length && !specFor({ pages }, o).pages.length) err("pages", `none shows in ${o === "screen" ? "the screen" : "the Excel file"}`);
  if (blocks > L.blocks * 3) err("pages", `holds ${blocks} blocks; at most ${L.blocks * 3}`);
  // saved filter sets and the file's schedules (#832): only the filters the report offers, its pages and its slicers
  const names = new Set<string>();
  const presets = list(raw.presets, "presets", L.presets).flatMap((x, i): PresetSpec[] => {
    const a = `presets[${i}]`;
    if (!isObj(x)) { err(a, "must be {name, period?, shift?, line?, month?, page?, picks?}"); return []; }
    unknownKeys(x, a, ["name", "period", "shift", "line", "month", "page", "picks"]);
    const name = text(x.name, `${a}.name`, 40, true) ?? "";
    if (name && names.has(name)) err(`${a}.name`, `"${name}" is used twice`);
    names.add(name);
    const out: PresetSpec = { name };
    const offer = (k: FilterKind, key: string) => { if (x[key] !== undefined && !kinds.has(k)) err(`${a}.${key}`, `the report has no ${k} filter`); };
    offer("period", "period"); offer("shift", "shift"); offer("line", "line"); offer("planMonth", "month");
    const period = oneOf(x.period, PERIOD_DEFAULTS, `${a}.period`); if (period) out.period = period;
    const shift = oneOf(x.shift, ["full", "day", "night"] as const, `${a}.shift`); if (shift) out.shift = shift;
    const line = oneOf(x.line, PRODUCT_LINES, `${a}.line`); if (line) out.line = line;
    const month = text(x.month, `${a}.month`, 20); if (month) out.month = month;
    if (x.page !== undefined) { if (typeof x.page === "string" && pageIds.has(x.page)) out.page = x.page; else err(`${a}.page`, "must be one of the report's page ids"); }
    if (x.picks !== undefined) {
      if (!isObj(x.picks)) err(`${a}.picks`, "must be {param: value}");
      else {
        const picks: Record<string, string> = {};
        for (const [k, v] of Object.entries(x.picks)) {
          if (!params.has(k)) err(`${a}.picks.${k}`, "is no slicer of the report");
          else if (typeof v !== "string" || !v || v.length > 200) err(`${a}.picks.${k}`, "must be a text of up to 200");
          else picks[k] = v;
        }
        if (Object.keys(picks).length) out.picks = picks;
      }
    }
    return name ? [out] : [];
  });
  // the file's variants (#948): each a pick of the report's pages
  const variantIds = new Set<string>();
  const variants = list(raw.variants, "variants", 10).flatMap((x, i): VariantSpec[] => {
    const a = `variants[${i}]`;
    if (!isObj(x)) { err(a, "must be {id, name, pages}"); return []; }
    unknownKeys(x, a, ["id", "name", "pages"]);
    const id = typeof x.id === "string" && /^[a-z][a-z0-9-]{0,30}$/.test(x.id) ? x.id : (err(`${a}.id`, "must be a short id (lower-case letters, digits, -)"), "");
    if (id && variantIds.has(id)) err(`${a}.id`, `"${id}" is used twice`);
    variantIds.add(id);
    const name = text(x.name, `${a}.name`, 60, true) ?? "";
    const ps = strings(x.pages, `${a}.pages`, L.pages);
    for (const [j, pid] of ps.entries()) if (!pageIds.has(pid)) err(`${a}.pages[${j}]`, `"${pid}" is no page of the report`);
    if (!ps.length) err(`${a}.pages`, "names at least one page");
    return id && name && ps.length ? [{ id, name, pages: ps }] : [];
  });
  const schedules = list(raw.schedules, "schedules", L.schedules).flatMap((x, i): ScheduleSpec[] => {
    const a = `schedules[${i}]`;
    if (!isObj(x)) { err(a, "must be {every, at, to, weekday?, monthDay?, period?, preset?, note?}"); return []; }
    unknownKeys(x, a, ["every", "at", "weekday", "monthDay", "period", "preset", "to", "note", "variant"]);
    const every = oneOf(x.every, SCHEDULE_EVERY, `${a}.every`, true);
    const at = typeof x.at === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(x.at) ? x.at : (err(`${a}.at`, "must be a Riyadh time HH:MM"), "");
    const to = strings(x.to, `${a}.to`, SEND_TO.length).filter((t, j) => oneOf(t, SEND_TO, `${a}.to[${j}]`)) as ScheduleSpec["to"];
    if (!to.length) err(`${a}.to`, `names where it goes: ${SEND_TO.join(", ")}`);
    if (!every || !at || !to.length) return [];
    const out: ScheduleSpec = { every, at, to };
    const wd = oneOf(x.weekday, WEEKDAYS, `${a}.weekday`); if (wd) out.weekday = wd;
    if (every === "week" && !wd) err(`${a}.weekday`, "a weekly file names its weekday");
    const md = int(x.monthDay, `${a}.monthDay`, 1, 28); if (md) out.monthDay = md;
    if (every === "month" && !md) err(`${a}.monthDay`, "a monthly file names its day (1 to 28)");
    const period = oneOf(x.period, PERIOD_DEFAULTS, `${a}.period`); if (period) out.period = period;
    if (x.preset !== undefined) { if (typeof x.preset === "string" && names.has(x.preset)) out.preset = x.preset; else err(`${a}.preset`, "must be the name of one of the report's presets"); }
    const note = text(x.note, `${a}.note`, 200); if (note) out.note = note;
    if (x.variant !== undefined) { if (typeof x.variant === "string" && variants.some((v) => v.id === x.variant)) out.variant = x.variant; else err(`${a}.variant`, "must be the id of one of the report's variants"); }
    return [out];
  });
  // a day source on a period report reads its last day; a period source on a day report its one day (or its window)
  if (errors.length) return { ok: false, errors };
  return { ok: true, spec: { v: REPORT_SPEC_V, title, ...(about ? { about } : {}), ...(audience?.trim() ? { audience: audience.trim() } : {}), ...(kind ? { kind } : {}), ...(look ? { look } : {}), ...(excelNav ? { excelNav } : {}), ...(form ? { form } : {}), ...(variants.length ? { variants } : {}), filters, pages, ...(presets.length ? { presets } : {}), ...(schedules.length ? { schedules } : {}) } };
}

/** A report's address word and title as the API hands them in. */
export function checkSlug(slug: unknown): string | null {
  if (typeof slug !== "string" || !SLUG_RE.test(slug)) return "The report's word is 2–40 lower-case letters, digits or -, e.g. production-report.";
  if (RESERVED_SLUGS.includes(slug)) return `"${slug}" is a screen of Reports' own: name the report another word.`;
  return null;
}
