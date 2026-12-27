"use client";

import { Link, SidePanel, type SidePanelProps } from "hadi-ui";
import { MachineCards, type MachineFacts } from "@/components/pages/panel/MachineBody";
import { useViewHref } from "@/components/pages/records/RecordsViews";
import { machineRowsAt } from "./machineRowsAt";
import "@/components/pages/panel/panel.css";

/** One machine on Today: the same cards that open beside any other page (ADR 0145), over the day's rows the page holds. */
export function MachinePanel({ steps, onClose, ...facts }: MachineFacts & { steps?: SidePanelProps["steps"]; onClose: () => void }) {
  const { m, day, floor } = facts, href = useViewHref(), from = m.days.at(-7)?.day ?? day;
  return (
    <SidePanel panelKey={`m${m.key}`} steps={steps} title={m.machine} sub={m.station ? "A station that writes no machine" : m.centre} onClose={onClose} actions={<>
      <Link href={href("rows", { ...machineRowsAt(m), from, to: day })}>{m.station ? `All ${m.station.stage.toLowerCase()} rows, 7 days` : "Its rows, 7 days"}</Link>
      {floor && !m.station && <Link href={href("stops", { q: m.machine, span: "7", shift: "" })}>Its stops</Link>}
    </>}>
      <div className="thing"><MachineCards {...facts} /></div>
    </SidePanel>
  );
}
