import { Segmented } from "@/components/primitives";
import { LINE_LABEL, PRODUCT_LINES, hrefWithLine, type ProductLine } from "@/lib/domain/lines";

// The line in its own words, on every page (#1270): Transformers, LV panels, Meter boxes; no code and no mark to learn.
// (The Report keeps its own switch, components/LinePicker.)
export const LINE_NAME: Record<ProductLine, string> = { TR: "Transformers", LV: "LV panels", MB: "Meter boxes" };

/** The line switch of a page whose line is its address (`?line=`). */
export function LineLinks({ line, path, hrefOf }: { line: ProductLine; path: string; /** Its own way to carry the day. */ hrefOf?: (href: string) => string }) {
  return <Segmented label="Product line" value={line} options={PRODUCT_LINES.map((l) => { const h = hrefWithLine(path, l); return { value: l, label: LINE_LABEL[l], word: LINE_NAME[l], href: hrefOf ? hrefOf(h) : h }; })} />;
}

/** The line as a filter of a page that shows every line: "All lines" first unless `all` is false. */
export function LineFilter<L extends ProductLine>({ value, onChange, onHover, lines = PRODUCT_LINES as readonly ProductLine[] as readonly L[], labels, all = "All lines" }: {
  value: L | ""; onChange: (v: L | "") => void; lines?: readonly L[]; labels?: Partial<Record<L, string>>; all?: string | false;
  /** The mouse resting on a choice (its value) or leaving it (null): a screen fetches that page ahead. */
  onHover?: (v: L | "" | null) => void;
}) {
  return <Segmented label="Line" value={value} onChange={onChange} onHover={onHover} options={[...(all === false ? [] : [{ value: "" as const, label: all }]), ...lines.map((l) => ({ value: l, label: labels?.[l] ?? LINE_NAME[l] }))]} />;
}
