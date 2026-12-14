"use client";

import { usePathname, useSearchParams } from "next/navigation";
import { FileSpreadsheet } from "lucide-react";
import { Button } from "@/components/primitives";
import { ContextMenu, useContextMenu, type MenuEntry } from "@/components/ContextMenu";
import { REPORT_ABOUT, REPORT_KINDS, REPORT_TITLE } from "@/lib/domain/reportCopy";

// The Dashboard's Reports (#784, ADR 0102): the one way a report leaves the app. Picking a report downloads nothing: it
// opens its preview (/dashboard/reports) on the Dashboard's day and shift, with the way back to the Dashboard as it was
// (its day, shift, month and the orders table's filters, all in its address).

export function ReportsButton({ day, shift }: { day: string; shift: string }) {
  const path = usePathname(), search = useSearchParams();
  const { menu, open, close } = useContextMenu<null>();
  const back = `${path}${search.size ? `?${search}` : ""}`;
  const entries: MenuEntry[] = [
    { heading: "Preview, review, then export" },
    ...REPORT_KINDS.map((kind) => ({ key: kind, label: REPORT_TITLE[kind], icon: FileSpreadsheet, hint: REPORT_ABOUT[kind], href: `/dashboard/reports?${new URLSearchParams({ kind, day, shift, back })}` })),
  ];
  return (
    <>
      <Button variant="ghost" size="sm" icon={FileSpreadsheet} aria-haspopup="menu" aria-expanded={!!menu}
        title="Make a report: preview it, review its data, then export the Excel file"
        onClick={(e) => { const r = e.currentTarget.getBoundingClientRect(); open({ preventDefault() {}, clientX: r.right - 224, clientY: r.bottom + 4 }, null); }}>
        Reports
      </Button>
      {menu && <ContextMenu x={menu.x} y={menu.y} entries={entries} onClose={close} />}
    </>
  );
}
