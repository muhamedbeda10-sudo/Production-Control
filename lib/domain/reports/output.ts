// A report's definition as one output shows it (#943): the screen (and its print, the PDF) or the Excel file. A page,
// section, block or table column that names the other output in `show` is left out, and a section or page left with
// nothing in it goes too (a drill to a page the other output lacks stays a link to the app), so the screen and the file can hold a different content and layout. Pure.

import { queriesOf } from "./run";
import { sourceOf } from "./sources";
import type { ColumnSpec, ExcelNav, FilterSpec, Output, PageSpec, ReportSpec } from "./spec";

/** A column as the file writes it: without what is drawn on the screen alone (#1343). */
const forFile = (c: ColumnSpec): ColumnSpec => {
  if (!c.dots && !c.rules?.some((r) => r.kind === "bar" && r.show)) return c;
  const file = { ...c }, left = c.rules?.filter((r) => !(r.kind === "bar" && r.show));
  delete file.dots;
  if (left?.length) file.rules = left; else delete file.rules;
  return file;
};

const on = (out: Output) => (x: { show?: Output }) => !x.show || x.show === out;

export function specFor<S extends Pick<ReportSpec, "pages">>(spec: S, out: Output): S {
  const shows = on(out);
  const pages = spec.pages.filter(shows).flatMap((p) => {
    const sections = p.sections.filter(shows).flatMap((s) => {
      // a table whose columns all show on the other output goes too
      // a drawing is the Excel file's own (#999): never on the screen
      const blocks = s.blocks.filter((b) => shows(b) && !(out === "screen" && b.kind === "drawing")).flatMap((b): (typeof s.blocks)[number][] => {
        if (b.kind !== "table") return [b];
        const kept = b.columns.some((c) => c.show) ? b.columns.filter(shows) : b.columns, columns = out === "excel" ? kept.map(forFile) : kept;
        if (columns.length === b.columns.length && columns.every((c, i) => c === b.columns[i])) return [b];
        // a pivot names the columns that stand beside its own: one left out here is left out there too (#1395)
        const gone = new Set(b.columns.filter((c) => !columns.some((k) => k.field === c.field)).map((c) => c.field)), left = (fields?: string[]) => fields?.filter((f) => !gone.has(f));
        const after = left(b.pivot?.after), before = left(b.pivot?.before);
        const pivot = b.pivot && gone.size ? { ...b.pivot, ...(after ? { after } : {}), ...(before ? { before } : {}) } : b.pivot;
        return columns.length ? [{ ...b, columns, ...(pivot ? { pivot } : {}) }] : [];
      });
      return blocks.length || !s.blocks.length ? [{ ...s, blocks }] : [];
    });
    return sections.length || !p.sections.length ? [{ ...p, sections }] : [];
  });
  // the screen opens on its first page: one marked `screenLast` stands after the others there (#1254)
  return { ...spec, pages: out === "screen" ? [...pages.filter((p) => !p.screenLast), ...pages.filter((p) => p.screenLast)] : pages };
}

/** The pages of one of the report's variants (#948), in the report's order; null when it has none of that id. */
export function variantOf<S extends Pick<ReportSpec, "pages" | "variants">>(spec: S, id: string | undefined): S | null {
  if (!id) return spec;
  const v = spec.variants?.find((x) => x.id === id);
  return v ? { ...spec, pages: spec.pages.filter((p) => v.pages.includes(p.id)) } : null;
}

/** The Excel file's name (#948): the definition's pattern ({title} {day} {from} {to} {variant}, dates as its
 *  `dateFormat`), else the report's title and its day or period; never a character a file name may not hold. */
export function fileNameOf(nav: ExcelNav | undefined, a: { title: string; day: string; from: string; to: string; variant?: string }): string {
  const date = (d: string) => (nav?.dateFormat === "dd-mm-yyyy" ? d.split("-").reverse().join("-") : d);
  const safe = (s: string) => s.replace(/[^A-Za-z0-9._-]+/g, "-").replace(/^-|-$/g, "");
  const period = a.from !== a.to;
  const name = nav?.fileName
    ? nav.fileName.replace(/\{(title|day|from|to|variant)\}/g, (_m, k: string) =>
      k === "title" ? a.title : k === "variant" ? a.variant ?? "" : k === "day" && period ? `${date(a.from)}_${date(a.to)}` : date(k === "day" ? a.day : k === "from" ? a.from : a.to)) // {day} of a period file = its days (#1212)
    : `${safe(a.title)}${a.variant ? `_${a.variant}` : ""}_${period ? `${date(a.from)}_${date(a.to)}` : date(a.day)}`;
  return `${safe(name) || "report"}.xlsx`;
}

/** The report's filters that do something on one page (Beda 16-12: no filter a person would never pick there): the day
 *  or period always; shift and plan month when a source of the page takes them; line when one has a line; a slicer
 *  when one holds its field. The bar shows only these; a pick kept in the address still narrows what it did. */
export function pageFilters(filters: readonly FilterSpec[], page: Pick<PageSpec, "sections">): FilterSpec[] {
  const srcs = [...new Set(page.sections.flatMap((s) => s.blocks.flatMap(queriesOf)).map((q) => q.source))].flatMap((id) => sourceOf(id) ?? []);
  const holds = (field: string) => srcs.some((s) => s.columns.some((c) => c.id === field));
  return filters.filter((f) => {
    if (f.kind === "day" || f.kind === "period") return true;
    if (f.kind === "shift" || f.kind === "planMonth") return srcs.some((s) => s.takes.includes(f.kind as "shift" | "planMonth"));
    if (f.kind === "line") return holds("line");
    return !!f.field && holds(f.field);
  });
}
