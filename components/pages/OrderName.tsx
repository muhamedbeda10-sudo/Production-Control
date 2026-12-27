"use client";

import type { ReactNode } from "react";
import { Link } from "hadi-ui";
import { LineSign } from "@/components/pages/PartSign";
import { formatFigure } from "@/lib/domain/format";
import { ordersHref } from "@/lib/domain/links";
import type { ProductLine } from "@/lib/domain/lines";
import { dayHref, type PageDay } from "@/lib/domain/pageDay";

// An order is named by what it makes (Beda 27-12): its BoM first and largest, its MO the small line under it. A panel or a
// box has no BoM of its own on the plan, so its FG stands there, as the plan writes it.

/** What an order's column sorts and is searched by: the orders of one BoM stand together. */
export const orderWords = (bom: string, mo: string) => (bom ? `${bom}, ${mo}` : mo);

/** How many rows of a list name each BoM. */
export const bomCounts = (rows: readonly { bom: string; mo: string }[]) => {
  const mos = new Map<string, Set<string>>();
  for (const r of rows) if (r.bom) mos.set(r.bom, (mos.get(r.bom) ?? new Set()).add(r.mo));
  return new Map([...mos].map(([bom, own]) => [bom, own.size]));
};

/** The other orders of the same BoM, all together. */
export function SameBom({ bom, line, count, d }: { bom: string; line: ProductLine; count: number | undefined; d: PageDay }) {
  if (!count || count < 2) return null;
  return <Link className="same-bom" href={dayHref(`${ordersHref("order", line)}&by=bom&find=${encodeURIComponent(bom)}`, d)}>{formatFigure(count)} orders of it</Link>;
}

/** An order in a table: `line` draws its line's sign, `children` stand under its two names. */
export function OrderName({ bom, mo, href, line, children }: { bom: string; mo: string; href?: string; line?: string; children?: ReactNode }) {
  const name = <b>{bom || mo}</b>;
  const words = <span className="new-two order-name"><span>{href ? <Link href={href}>{name}</Link> : name}</span>{bom && mo && <span className="hd-muted">{mo}</span>}{children}</span>;
  return line ? <span className="sign-two"><LineSign line={line} size={28} />{words}</span> : words;
}
