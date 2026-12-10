"use client";

import { usePathname, useSearchParams } from "next/navigation";
import { Users } from "lucide-react";
import { LINE_LABEL, PRODUCT_LINES, hrefWithLine, lineSwitchHref, type ProductLine } from "@/lib/domain/lines";
import { useActiveLine } from "@/components/LineContext";
import { LINE_ICON } from "@/components/icons";
import { useCanSee } from "@/components/TabAccess";
import { Segmented, type SegOption } from "@/components/primitives";

// The one way to pick a product line (TR · LV · MB), on every screen: a row
// of segments, each the line's icon in its own colour (--line-*-ink) and its
// short name, its full name in the tooltip (no tooltip on a touch screen, so
// the short name stays in sight). The lines come from PRODUCT_LINES, so a
// line added there shows up everywhere; a screen that serves fewer passes
// `lines` (Shifts: the two shops, SHOP_LINES).
//
// "route": the line is the page's address (?line=), each segment a link —
//   a bookmark or a link sent to a colleague opens the same line. Moving to
//   another line starts its screen fresh; only the Plan Tracker's view
//   (Monthly / Weekly) is kept (audit UI-1). A line whose screen here is
//   switched off for the account is not offered; one line left, no picker.
// "filter": the line narrows the rows of a screen that shows every line,
//   with "All" first unless `all={false}`.

type Line = ProductLine;

function LineIcon({ line }: { line: Line }) {
  const Icon = LINE_ICON[line];
  return <Icon size={16} aria-hidden />;
}

function RoutePicker({ lines = PRODUCT_LINES }: { lines?: readonly Line[] }) {
  const line = useActiveLine();
  const path = usePathname();
  const view = useSearchParams().get("view");
  const canSee = useCanSee();
  const offered = lines.filter((l) => l === line || canSee(hrefWithLine(path, l)));
  if (offered.length < 2) return null;
  return (
    <Segmented label="Product line" value={line} options={offered.map((l) => ({
      value: l, label: `${l}: ${LINE_LABEL[l]}`, title: LINE_LABEL[l], icon: <LineIcon line={l} />, word: l, className: `line-${l.toLowerCase()}`, href: lineSwitchHref(path, l, view),
    }))} />
  );
}

export type LineFilterProps<L extends Line> = {
  value: L | "";
  onChange: (v: L | "") => void;
  lines?: readonly L[];
  /** Each line's full name (tooltip, screen reader); LINE_LABEL by default. */
  labels?: Partial<Record<L, string>>;
  /** The "All" segment's tooltip, or false for none. */
  all?: string | false;
  /** The line's short name beside its icon (on by default). */
  word?: boolean;
  /** The mouse resting on a segment (its value, the lit one too) or leaving it (null): a screen fetches that page ahead. */
  onHover?: (v: L | "" | null) => void;
  /** What the row is, to a screen reader. */
  label?: string;
};

function FilterPicker<L extends Line>({ value, onChange, lines = PRODUCT_LINES as readonly Line[] as readonly L[], labels, all = "Every line", word = true, onHover, label = "Line" }: LineFilterProps<L>) {
  const nameOf = (l: L) => labels?.[l] ?? LINE_LABEL[l];
  const options: SegOption<L | "">[] = [
    ...(all !== false ? [{ value: "" as const, label: all, title: all, icon: word ? <Users size={16} aria-hidden /> : undefined, word: "All" }] : []),
    ...lines.map((l) => ({ value: l, label: `${l}: ${nameOf(l)}`, title: nameOf(l), icon: <LineIcon line={l} />, word: word ? l : undefined, className: `line-${l.toLowerCase()}` })),
  ];
  return <Segmented label={label} value={value} onChange={onChange} onHover={onHover} options={options} />;
}

export function LinePicker<L extends Line>(props: ({ mode: "route"; lines?: readonly Line[] }) | ({ mode: "filter" } & LineFilterProps<L>)) {
  return props.mode === "route" ? <RoutePicker lines={props.lines} /> : <FilterPicker {...props} />;
}
