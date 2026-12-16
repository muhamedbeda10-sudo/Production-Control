// A report's definition as one output shows it (#943): the screen (and its print, the PDF) or the Excel file. A page,
// section, block or table column that names the other output in `show` is left out, and a section or page left with
// nothing in it goes too (a drill to a page the other output lacks stays a link to the app), so the screen and the file can hold a different content and layout. Pure.

import type { Output, ReportSpec } from "./spec";

const on = (out: Output) => (x: { show?: Output }) => !x.show || x.show === out;

export function specFor<S extends Pick<ReportSpec, "pages">>(spec: S, out: Output): S {
  const shows = on(out);
  const pages = spec.pages.filter(shows).flatMap((p) => {
    const sections = p.sections.filter(shows).flatMap((s) => {
      // a table whose columns all show on the other output goes too
      const blocks = s.blocks.filter(shows).flatMap((b) => {
        if (b.kind !== "table" || !b.columns.some((c) => c.show)) return [b];
        const columns = b.columns.filter(shows);
        return columns.length ? [{ ...b, columns }] : [];
      });
      return blocks.length || !s.blocks.length ? [{ ...s, blocks }] : [];
    });
    return sections.length || !p.sections.length ? [{ ...p, sections }] : [];
  });
  return { ...spec, pages };
}
