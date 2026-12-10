"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { ProductSwatch } from "@/components/Badge";
import { productColor } from "@/lib/domain/productColors";
import { formatFigure } from "@/lib/domain/format";

// Figures per item that are also the list's filter: a row of cards between a
// list's bar and its table — a Floor page's pieces waiting per component. A card IS its filter: click one to
// narrow the list to it, click it again to show everything. Each wears its
// product's colour (lib/domain/productColors), the same one its rows carry.

/** The row of cards, as many to a line as fit. `slide` keeps them on ONE line
 *  on a phone, slid sideways — for a page whose list must start on the first
 *  screen (a Floor page's record boxes); without it a phone stacks them two
 *  to a line (.item-cards in globals.css). `label` names the group for a screen reader. */
export function ItemCards({ label, slide = false, className = "", children }: { label: string; slide?: boolean; className?: string; children: ReactNode }) {
  return (
    <div className={`item-cards ${slide ? "item-cards-slide" : ""} no-print ${className}`} role="group" aria-label={label}>
      {children}
    </div>
  );
}

/** One card: the item's name over its figure, and beside the figure the line
 *  that says more of it (`children`). `product` gives the card its colour — a
 *  swatch and the rule on top; the card over all the items has none. A card
 *  picked on a row that slides (a phone) is brought into sight: a filter
 *  kept from an earlier visit is never one the eye cannot find. */
export function ItemCard({ label, product, on, onClick, title, value, children }: {
  label: ReactNode;
  product?: string;
  /** Whether the list is narrowed to this card. */
  on: boolean;
  onClick: () => void;
  title: string;
  value: number;
  children?: ReactNode;
}) {
  const ref = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const card = ref.current;
    const row = card?.parentElement;
    if (!on || !card || !row || row.scrollWidth <= row.clientWidth) return;
    // the row alone moves — never the page, as scrollIntoView would
    const at = card.getBoundingClientRect();
    const frame = row.getBoundingClientRect();
    if (at.left < frame.left || at.right > frame.right) row.scrollLeft += at.left - frame.left - (frame.width - at.width) / 2;
  }, [on]);
  return (
    <button
      ref={ref} type="button" onClick={onClick} title={title} aria-pressed={on}
      className={`relative overflow-hidden h-16 text-start bg-surface border rounded-[10px] px-3 py-1.5 min-w-0 flex flex-col justify-center transition-colors hover:border-brand/60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink ${on ? "border-brand ring-2 ring-brand/30" : ""}`}
    >
      {/* the product's rule on top — an element of its own, so the picked card's ring is not painted over */}
      {product !== undefined && <span className="absolute inset-x-0 top-0 h-[3px]" style={{ background: productColor(product) }} aria-hidden />}
      <span className="flex items-center gap-1.5 text-[length:var(--fs-label)] font-bold text-muted uppercase tracking-wide min-w-0">
        {product !== undefined && <ProductSwatch product={product} />}
        <span className="truncate">{label}</span>
      </span>
      <span className="flex items-baseline gap-2 min-w-0">
        <span className="text-lg font-extrabold tabnum leading-tight">{formatFigure(value)}</span>
        {children && <span className="text-[length:var(--fs-sm)] text-muted tabnum truncate">{children}</span>}
      </span>
    </button>
  );
}
