"use client";

import type { MouseEvent, ReactNode } from "react";
import { useRouter } from "next/navigation";
import { FileSpreadsheet, Printer, X } from "lucide-react";
import { Button, PageBar, SearchInput, Segmented, useMedia, useToast } from "hadi-ui";
import { useGo } from "@/components/pages/useAddress";
import { formatFigure } from "@/lib/domain/format";
import { LINE_NAME, PRODUCT_LINES, type ProductLine } from "@/lib/domain/lines";
import { SHIFT_WORD, type PageShift } from "@/lib/domain/pageDay";

const SHIFTS: readonly PageShift[] = ["full", "day", "night"];

export interface StripProps {
  /** Names the strip for a screen reader: "Orders". */ label: string;
  /** The page's views, a `ViewTabs`. */ views?: ReactNode;
  /** The lists inside the view that is open. */ sub?: ReactNode;
  /** The line, a `LineFilter`. */ line?: ReactNode;
  /** The shift in the address, on a page that counts by it. */ shift?: PageShift;
  /** The page's other filters: `Choice`, `Choices`, a period. */ filters?: ReactNode;
  find?: { label: string; placeholder: string; value: string; onChange: (v: string) => void };
  /** How many filters are on, the shift aside, and what takes them all off. */ on?: number; onClear?: () => void;
  /** Words of the address the server answers, taken out by Clear in one step with the shift. */ drops?: readonly string[];
  /** The page's own buttons, the main one last; Print and Excel come after them. */ actions?: ReactNode;
  /** `says` = what the press does, on the button's title. */ print?: { run: () => void; off?: boolean; says?: string };
  excel?: { run: () => unknown; off?: boolean; busy?: boolean; says?: string };
}

/** What stands on top of every page and view, one order for all (ADR 0147). The first line: the day (the frame puts it
 *  there), the views, then the buttons with Excel last. The second: what narrows the page, the line first, the shift, the
 *  page's own filters, what takes them off, and the search at the end. */
export function Strip({ label, views, sub, line, shift, filters, find, on = 0, onClear, drops = [], actions, print, excel }: StripProps) {
  const router = useRouter(), go = useGo(), toast = useToast(), small = useMedia("(max-width: 900px)"), shiftOn = shift !== undefined && shift !== "full", count = on + (shiftOn ? 1 : 0);
  const clear = (e: MouseEvent<HTMLElement>) => {
    // the button leaves with the last filter: the keyboard stays among them
    e.currentTarget.parentElement?.focus({ preventScroll: true });
    onClear?.();
    // what the server answers goes in one step, read after the page's own words are out of the address
    const q = new URLSearchParams(window.location.search), words = [...drops, ...(shiftOn ? ["shift"] : [])];
    if (!words.some((w) => q.has(w))) return;
    for (const w of words) q.delete(w);
    router.push(`${window.location.pathname}${q.size ? `?${q}` : ""}`);
  };
  // its writer comes with the press: after a release under an open page, or offline, it may not
  const toFile = async (run: () => unknown) => { try { await run(); } catch { toast("The Excel file did not come. Reload the page and press Excel again."); } };
  const files = <>
    {print && <Button className="strip-file" icon={<Printer size={16} aria-hidden />} aria-label="Print" title={print.says ?? "Print"} disabled={print.off} onClick={print.run}><span>Print</span></Button>}
    {excel && <Button className="strip-file" icon={<FileSpreadsheet size={16} aria-hidden />} aria-label="Excel" title={excel.says ?? "Excel"} busy={excel.busy} disabled={excel.off} onClick={() => void toFile(excel.run)}><span>Excel</span></Button>}
  </>, any = !!(print || excel);
  return (
    <div className="strip" data-own={actions ? "" : undefined}>
      <PageBar label={`${label}: views`} views={views} actions={(actions || (any && !small)) && <>{actions}{!small && files}</>} />
      {(sub || line || shift || filters || find || (small && any)) && (
        <div className="strip-filters" role="group" aria-label={`${label}: filters`}>
          <div className="strip-narrow" tabIndex={-1}>
            {sub && <div className="strip-sub">{sub}</div>}
            {line}
            {shift && <ShiftFilter shift={shift} onPick={(s) => go({ shift: s === "full" ? "" : s })} />}
            {filters}
            {count > 0 && <Button className="strip-clear" variant="quiet" icon={<X size={16} aria-hidden />} onClick={clear}>Clear {count > 1 ? `all ${formatFigure(count)}` : "it"}</Button>}
          </div>
          {(find || (small && any)) && <div className="strip-end">{find && <SearchInput {...find} />}{small && files}</div>}
        </div>
      )}
    </div>
  );
}

/** The line, one press each. "" stands for all of them, on a page that shows them together. */
export function LineFilter({ value, onPick, lines = PRODUCT_LINES, all = true }: { value: ProductLine | ""; onPick: (l: ProductLine | "") => void; lines?: readonly ProductLine[]; all?: boolean }) {
  const short = useMedia("(max-width: 1599px)");
  if (lines.length < 2) return null;
  return (
    <span className="strip-one" data-on={value && all ? "" : undefined}>
      <Segmented label="Line" value={value || "all"} onChange={(v) => onPick(v === "all" ? "" : (v as ProductLine))}
        options={[...(all ? [{ value: "all", label: "All lines" }] : []), ...lines.map((l) => ({ value: l, label: short ? l : LINE_NAME[l] }))]} />
    </span>
  );
}

/** The shift, one press each; coloured while it is not the one the page opens on. */
export function ShiftFilter({ shift, usual = "full", onPick }: { shift: PageShift; usual?: PageShift; onPick: (s: PageShift) => void }) {
  return (
    <span className="strip-one" data-on={shift === usual ? undefined : ""}>
      <Segmented label="Shift" value={shift} onChange={(v) => onPick(v as PageShift)} options={SHIFTS.map((s) => ({ value: s, label: s === "full" ? "Both shifts" : SHIFT_WORD[s] }))} />
    </span>
  );
}
