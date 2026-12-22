import { Segmented } from "@/components/primitives";
import { LINE_LABEL, PRODUCT_LINES, hrefWithLine, type ProductLine } from "@/lib/domain/lines";

const LINE_NAME: Record<ProductLine, string> = { TR: "Transformers", LV: "LV panels", MB: "Meter boxes" };

/** The line switch of a page whose line is its address (`?line=`): Transformers, LV panels, Meter boxes. */
export function LineLinks({ line, path, hrefOf }: { line: ProductLine; path: string; /** Its own way to carry the day. */ hrefOf?: (href: string) => string }) {
  return <Segmented label="Product line" value={line} options={PRODUCT_LINES.map((l) => { const h = hrefWithLine(path, l); return { value: l, label: LINE_LABEL[l], word: LINE_NAME[l], href: hrefOf ? hrefOf(h) : h }; })} />;
}
