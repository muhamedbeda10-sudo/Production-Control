"use client";

import { useRouter, usePathname, useSearchParams } from "next/navigation";
import { CLOSEOUT_BASES, CLOSEOUT_BASIS_LABEL, CLOSEOUT_COMPARES, CLOSEOUT_COMPARE_LABEL, type CloseoutBasis, type CloseoutBomOption, type CloseoutCompare } from "@/lib/domain/closeoutStats";
import { FilterSelect } from "@/components/FilterControls";
import { CalendarCheck, CalendarPlus } from "lucide-react";

const BASIS_ICON = { closed: CalendarCheck, logged: CalendarPlus } as const;

// The dashboard's period and basis pickers. They live apart from the charts
// so the log view, which shows the pickers' neighbours but no chart, never
// downloads the charting library.

/** Count by the day a row was closed (its status went to Done) or logged. */
export function CloseoutBasisPicker({ basis }: { basis: CloseoutBasis }) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const go = (b: CloseoutBasis) => {
    const p = new URLSearchParams(params.toString());
    p.set("basis", b);
    router.push(`${pathname}?${p}`);
  };
  return (
    <div className="seg" role="tablist" aria-label="Count by" title="Which day a row counts on: the day its status went to Done, or the day it was logged">
      {CLOSEOUT_BASES.map((b) => (
        <BasisButton key={b} basis={b} on={basis === b} onClick={() => go(b)} />
      ))}
    </div>
  );
}


function BasisButton({ basis, on, onClick }: { basis: CloseoutBasis; on: boolean; onClick: () => void }) {
  const Icon = BASIS_ICON[basis];
  return (
    <button type="button" role="tab" aria-selected={on} className={`seg-icon ${on ? "on" : ""}`} onClick={onClick} title={`Count by: ${CLOSEOUT_BASIS_LABEL[basis]}`} aria-label={CLOSEOUT_BASIS_LABEL[basis]}>
      <Icon size={16} aria-hidden />
    </button>
  );
}

/**
 * Narrow the whole dashboard to ONE BOM — every card, chart and table below
 * counts only its rows.
 *
 * A select rather than a row of buttons: a busy month touches a couple of
 * dozen BOMs, too many to lay out, and this is a "find the one I am chasing"
 * control. The options are the BOMs the PERIOD holds, so choosing one never
 * hides the others, and each carries its own row count — an empty period's
 * picker says so instead of pretending to be a filter.
 */
export function CloseoutBomPicker({ bom, boms }: { bom: string | null; boms: CloseoutBomOption[] }) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const go = (v: string) => {
    const p = new URLSearchParams(params.toString());
    if (v === "all") p.delete("bom"); else p.set("bom", v);
    router.push(`${pathname}?${p}`);
  };
  const total = boms.reduce((s, b) => s + b.rows, 0);
  return (
    <FilterSelect
      label="BOM"
      value={bom === null ? "all" : bom === "" ? "none" : bom}
      emptyValue="all"
      onChange={go}
      title="Count only one BOM's rows — the BOM of the closing, else the SOI's order, else the FG code's suffix (as the log shows it)"
      options={[
        { value: "all", label: `All${total > 0 ? ` (${total})` : ""}` },
        ...boms.map((b) => ({ value: b.bom || "none", label: `${b.bom || "No known BOM"} (${b.rows})` })),
      ]}
    />
  );
}

/** What the period's figures are compared with: the days just before it, or
 *  the same days a week, a month or a year earlier — or nothing. */
export function CloseoutComparePicker({ compare }: { compare: CloseoutCompare }) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const go = (v: string) => {
    const p = new URLSearchParams(params.toString());
    if (v === "prev") p.delete("compare"); else p.set("compare", v);
    router.push(`${pathname}?${p}`);
  };
  return (
    <FilterSelect
      label="Compare with"
      value={compare}
      emptyValue="prev"
      onChange={go}
      title="What the ▲▼ changes compare the period with"
      options={CLOSEOUT_COMPARES.map((c) => ({ value: c, label: CLOSEOUT_COMPARE_LABEL[c] }))}
    />
  );
}
