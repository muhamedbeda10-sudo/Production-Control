// How a report definition is written (ADR 0107, #802): the words the API's catalogue hands a program before it proposes
// a report. The shapes are spec.ts's; the names a definition may use are the catalogue's (sources, links, forms). Pure.

import { CHART_FORMS, CHART_USE, NATIVE_FORMS } from "./charts";
import { CTX_VARS } from "./check";
import { LINK_TARGETS } from "./links";
import { REPORT_SOURCES } from "./sources";
import { DEFAULT_EXCEL_LOOK, LOOK_FONTS, LOOK_RANGES } from "./look";
import { ACCENTS, AGGS, BLOCK_KINDS, CONDITION_OPS, FILTER_KINDS, FORMATS, PERIOD_DEFAULTS, REPORT_LIMITS, REPORT_SPEC_V, SLUG_RE, TILE_ICONS, TONES } from "./spec";

export const SPEC_GUIDE = [
  `A report = { v: ${REPORT_SPEC_V}, title, about?, look?, filters: [{ kind, label?, default? }], pages: [{ id, title (≤ 31 characters: its Excel sheet's name), sections: [{ id?, title?, note?, span? (1-5 fifths of the width; 5 when none), cols? (1-3 blocks side by side), frame? (a card of its own), accent? (a colour bar before its heading), blocks: [...] }] }] }.`,
  `Look (every key optional; the defaults: ${JSON.stringify(DEFAULT_EXCEL_LOOK)}): look.excel = { font (${LOOK_FONTS.join(", ")}), ${Object.entries(LOOK_RANGES).map(([k, [a, b]]) => `${k} ${a}-${b}`).join(", ")}, brand, brandDark, headInk, band, zebra ("FFFFFF" = none) (colours RRGGBB), series [≤ 6 colours], lines { TR?, LV?, MB? } }. On screen and in the file: a section's accent, a tile's accent, tiles style "strip" | "cards", a chart's colors [accents], a table's density "compact" | "comfortable", a column's width (Excel characters), a notes block's shown (how many before "Show more"). Accents: ${ACCENTS.join(", ")} (line = the block's own line). The screen's colours are the design system's; the file's are the look's.`,
  `Filters (each in the address): day (one recorded day) or period (from-to, default a quick pick: ${PERIOD_DEFAULTS.join(", ")}; at most ${REPORT_LIMITS.periodDays} days), shift (default full | day | night), planMonth, line (rows with a line column only).`,
  `A query = { source, where?: [{ field, op (${CONDITION_OPS.join(", ")}), value? }], window? (the N days ending on the filter's last day, period sources), groupBy?: [fields], measures?: [{ id, agg (${AGGS.join(", ")}), field?, of?, to? (ratio = of ÷ to), label? }], sort?: [{ by, desc? }], limit? }. Without groupBy the source's rows come as they are.`,
  `Blocks: table { id?, title?, query, columns: [{ field, label?, format?, tone?, badge? {value: success|warning|danger|info|neutral}, link?, sub? (template), width?, empty? (template), hint?, meter?, screenOnly? }], density?, pivot? { rows, cols, value, format?, tone?, sub?, meter?, link?, colLabel? }, total?, search? [fields], searchParam?, filters? [{ field, label?, param? }], rowAction? "delayNote" (orders source), pageSize?, splitBy? (one table per value), empty? }; tiles { style?, items: [{ label, icon?, query, value (template), format?, tone?, sub?, alert? { when, text }, link?, hint?, accent? }] }; cards { query, title, sub?, icon? "line", link?, badge? { text, when?, link?, hint? }, stats? [{ label, value, format?, tone?, link?, hint? }], meters? [{ label, value, link?, hint? }], notes? [templates], links? [{ text, link, when? }] } (one card per row); meters { query, label, value (a 0-1 share field), text?, sub?, link?, tone? } (one per row); chart { id?, title?, form, query, x, y [fields], series?, each? (one small chart per value), targets? [{ value | field, label }], stacked?, horizontal?, labels?, curve?, unit?, height?, colors? [accents], link? (a tapped category), empty? }; notes { query, text (template, one line per row), lead? (template, bold before the text), badge? (the field naming each row's level; tone "level" colours it: Blocked red, Needs review amber), tone?, link?, empty?, shown? }; text { text }.`,
  `Templates: "{field}", "{field|fmt}" (a format), "{$filter}" (${CTX_VARS.join(", ")}), "[[ … ]]" dropped when a slot inside is empty. A "when" is a template ("{delayed}"; "!{delayed}" the opposite) that holds when it fills to something other than empty, 0, "false" or "no".`,
  `A link = { screen, ...params (templates) }: a screen of the app (${Object.keys(LINK_TARGETS).join(", ")}) or screen "report" with slug (+ page, hash, filter params) = a drill to a report's page. An empty param is kept (a filter left off).`,
  `Formats: ${FORMATS.join(", ")}. Tones: ${TONES.join(", ")} (pct = by share, sign = + green / − red, status = the MO status colours, level = Blocked red / Needs review amber / Ready green). Tile icons: ${TILE_ICONS.join(", ")}. Block kinds: ${BLOCK_KINDS.join(", ")}. Filter kinds: ${FILTER_KINDS.join(", ")}.`,
  `Chart forms: ${CHART_FORMS.map((f) => `${f} (${CHART_USE[f]})`).join("; ")}. In the Excel file ${NATIVE_FORMS.join(", ")} are Excel's own charts; the others are written as toned tables.`,
  `A slug: ${SLUG_RE.source}. Limits: ${Object.entries(REPORT_LIMITS).map(([k, v]) => `${k} ${v}`).join(", ")}.`,
].join("\n");

/** The catalogue as the API lists it: the guide, the sources with their columns and the screens a link may open. */
export function reportCatalog() {
  return {
    guide: SPEC_GUIDE,
    sources: REPORT_SOURCES.map((s) => ({ id: s.id, title: s.title, about: s.about, grain: s.grain, takes: s.takes, columns: s.columns })),
    links: LINK_TARGETS,
    chartForms: CHART_FORMS.map((f) => ({ form: f, use: CHART_USE[f], excel: NATIVE_FORMS.includes(f) ? "Excel chart" : "toned table" })),
  };
}
