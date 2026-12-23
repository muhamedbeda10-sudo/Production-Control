import type { ReactNode } from "react";
import Link from "next/link";
import { orderHref } from "@/lib/domain/links";
import type { ProductLine } from "@/lib/domain/lines";
import { PageBar, PageActions } from "@/components/PageBar";
import { Badge } from "@/components/Badge";

/**
 * The older page header, kept as an adapter so every page wears the ONE head:
 * its title (an emoji in front is dropped — the title is words, read to a
 * screen reader only), its sub, and whatever it held as actions on the right.
 * `label` (a traced code, a machine) is the record on screen, not a
 * page name: it stays in sight, first in the row.
 */
export function PageHeader({
  title,
  sub,
  label,
  children,
}: {
  title?: string;
  sub?: string;
  label?: ReactNode;
  children?: ReactNode;
}) {
  const clean = title ? title.replace(/^[^\p{L}\p{N}]+/u, "").trim() : "";
  return (
    <PageHead title={clean || label || ""} sub={sub} actions={children}>
      {label && <span className="font-bold ltr">{label}</span>}
    </PageHead>
  );
}

/** The head of a screen: its name, a few words beside it, its actions at the end of the row; its own filters (a picker,
 *  the line switch) in a row under it. Off the paper: the printed sheets carry their own masthead. */
export function PageHead({ title, sub, actions, children }: { title: ReactNode; sub?: ReactNode; actions?: ReactNode; children?: ReactNode }) {
  return (
    <>
      <div className="fl-bar mb-3 no-print">
        <h1>{title}</h1>
        {sub && <span className="fl-muted">{sub}</span>}
        {actions && <span className="fl-end"><PageActions>{actions}</PageActions></span>}
      </div>
      {children && <PageBar className="page-head no-print">{children}</PageBar>}
    </>
  );
}

/** Red→amber→green scale for a 0..1 fraction (workbook semantics, ATC-green
 *  endpoint): the class of one of five status washes (`.pct-0` … `.pct-4` in
 *  globals.css), each on the theme's own ok / warn / bad tokens so the cell
 *  reads in light and dark alike. Quarter steps — red below 25%, red→amber,
 *  amber, amber→green, and green only at 100%. No fraction → no class, so
 *  the cell keeps its row's colours. */
export function pctClass(fraction: number | null): string {
  if (fraction === null || Number.isNaN(fraction)) return "";
  const f = Math.max(0, Math.min(1, fraction));
  return f >= 1 ? "pct-4" : `pct-${Math.floor(f * 4)}`;
}

/** The SOI of an order, as it reads on every screen that names one: the MO's
 *  own SOI, or — for a row that covers a whole BOM — the SOIs of its orders.
 *  Renders an em-dash rather than nothing, so a missing SOI is visibly missing
 *  instead of looking like a layout bug.
 *
 *  Several SOIs behind one row CASCADE: the cell shows the first and a "+N"
 *  badge, and opens into a vertical list on click. A joined strip of sixteen
 *  codes made the column wider than the rest of the table put together, and
 *  repeated on every line of the BOM. Native <details>, so it works in server
 *  and client components alike and needs no state. */
/** An order's MO, kept on one line. */
export function MoCode({ mo, className = "" }: { mo: string; className?: string }) {
  return <span className={`ltr whitespace-nowrap ${className}`}>{mo}</span>;
}

/**
 * An order's MO, a code (BOM) or a sales order (SOI) as the link every log
 * and list shows it with: it opens the line's Plan Tracker searched for it,
 * every saved filter off (orderHref, app/orders/find). Give ONE of the
 * three; `line` is the line of the screen it is on (an MO finds its own).
 * In a row that opens on a click, the caller keeps the click from the row.
 */
export function OrderLink({ mo, bom, soi, line, className = "", children }: {
  mo?: string | null;
  bom?: string | null;
  soi?: string | null;
  line?: ProductLine;
  className?: string;
  children?: ReactNode;
}) {
  const text = mo || bom || soi;
  if (!text) return null;
  const what = mo ? "the order" : bom ? "the code's orders" : "the SOI's orders";
  return (
    <Link href={orderHref({ mo, bom, soi, line })} className={`ltr whitespace-nowrap text-brand-ink hover:underline ${className}`} title={`Open ${what} in Orders`}>
      {children ?? text}
    </Link>
  );
}

/** A row's SOI. With `link`, each SOI opens its orders on the Plan Tracker
 *  (OrderLink) — on `line` when it has orders there. */
export function Soi({
  soi,
  className = "",
  link = false,
  line,
}: {
  soi: string | null | undefined;
  className?: string;
  link?: boolean;
  line?: ProductLine;
}) {
  const v = (soi ?? "").trim();
  if (!v) return <span className={`text-muted ${className}`}>—</span>;
  const parts = v.split("·").map((p) => p.trim()).filter(Boolean);
  const part = (p: string) => (link ? <OrderLink soi={p} line={line} /> : p);
  if (parts.length <= 1) {
    return (
      <span className={`ltr text-xs font-semibold whitespace-nowrap ${className}`} title={link ? undefined : `SOI ${v}`}>
        {part(parts[0] ?? v)}
      </span>
    );
  }
  return (
    <details className={`soi-cascade ltr text-xs font-semibold ${className}`} title={link ? undefined : `${parts.length} orders on this line — click to open`}>
      <summary className="cursor-pointer whitespace-nowrap select-none" title={link ? `${parts.length} orders on this line — click +${parts.length - 1} to open` : undefined}>
        {part(parts[0])}
        <Badge className="ml-1">+{parts.length - 1}</Badge>
      </summary>
      <div className="mt-1 flex flex-col gap-0.5">
        {parts.map((p) => (
          <span key={p} className="whitespace-nowrap">{part(p)}</span>
        ))}
      </div>
    </details>
  );
}

/**
 * What a save form shows when the server action threw before answering (the
 * connection dropped, the deploy rolled over): the write may or may not have
 * landed, so the person checks before saving again instead of doubling it.
 */
export const SAVE_UNCONFIRMED = "Could not confirm the save — refresh and check the records before trying again.";

