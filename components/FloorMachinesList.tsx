"use client";

import { Cog } from "lucide-react";
import { TableFrame, Th } from "@/components/DataTable";
import { EmptyState } from "@/components/primitives";
import { MoCode } from "@/components/ui";
import { stopDurationLabel } from "@/lib/domain/downtime";
import { FLOOR_ZONE_LABEL, type FloorZone } from "@/lib/domain/floor3d";
import { MACHINE_STATE_COLOR, MACHINE_STATE_HINT, MACHINE_STATE_LABEL, type FloorMachine } from "@/lib/domain/floorMachines";
import { formatQty } from "@/lib/domain/format";

// The machines beside the 3D Floor: what each is doing now as the plant's
// records say it (lib/domain/floorMachines.ts) — the stopped first — with the
// orders running on it, what was recorded done on it today and who the shift
// log put on it. An order's MO lights its pieces on the floor.

export function FloorMachinesList({ machines, zone, planned, order, onOrder, onFloor }: {
  machines: readonly FloorMachine[];
  /** The bay picked: only its machines are listed. */
  zone: FloorZone | null;
  /** Whether the machines are planned: without it only the stops are known. */
  planned: boolean;
  /** The order lit on the floor ("line|mo"), and what lights one. */
  order: string | null;
  onOrder: (key: string | null) => void;
  /** The orders ("line|mo") with a piece standing on the floor: only those can be lit. */
  onFloor: ReadonlySet<string>;
}) {
  const rows = machines.filter((m) => !zone || m.zone === zone);
  if (rows.length === 0) {
    return <EmptyState compact icon={Cog} title="No machines here" hint={zone ? "Machines & Lines lists no active machine in this bay." : "Machines & Lines lists no active machine."} />;
  }
  return (
    <>
      <TableFrame enlarge={false}>
        <table className="w-full text-sm" aria-label={zone ? `${FLOOR_ZONE_LABEL[zone]} — its machines now` : "The machines now"}>
          <thead>
            <tr>
              <Th label="Machine" />
              {!zone && <Th label="Bay" />}
              <Th label="Now" full="What the records say it is doing: a stop still open, a line marked running on it, or neither" />
              <Th label="On it" full="The orders marked running on it on the Machines worklist" />
              <Th label="Done" full="Pieces recorded done on it today" num />
              <Th label="Crew" full="People the shift log put on it today" num />
            </tr>
          </thead>
          <tbody>
            {rows.map((m) => (
              <tr key={m.code} className="border-t">
                <td className="px-2 py-1.5">
                  <span className="font-mono font-semibold">{m.code}</span>
                  <span className="block text-muted text-xs">{m.name}</span>
                </td>
                {!zone && <td className="px-2 py-1.5 whitespace-nowrap">{m.zone ? FLOOR_ZONE_LABEL[m.zone] : <span className="text-muted">—</span>}</td>}
                <td className="px-2 py-1.5">
                  {m.state ? (
                    <span className="inline-flex items-center gap-1.5 whitespace-nowrap" title={MACHINE_STATE_HINT[m.state]}>
                      <span className="model-swatch" style={{ background: MACHINE_STATE_COLOR[m.state] }} aria-hidden />
                      <span className={m.state === "down" ? "text-bad-fg font-semibold" : ""}>{MACHINE_STATE_LABEL[m.state]}</span>
                    </span>
                  ) : <span className="text-muted" title="No stop is open on it; with machine planning off nothing says whether it runs">—</span>}
                  {m.stop && <span className="block text-muted text-xs">{[stopDurationLabel(m.stop.hours), m.stop.reason].filter(Boolean).join(" · ")}</span>}
                </td>
                <td className="px-2 py-1.5">
                  {m.running.length === 0 ? <span className="text-muted">—</span> : (
                    <span className="flex flex-wrap gap-x-2">
                      {m.running.map((r) => {
                        const key = `${r.line}|${r.mo}`;
                        // a sheet job has no order, and an order with no finished piece standing has nothing to light
                        return r.mo && onFloor.has(key) ? (
                          <button key={r.label} type="button" className="font-mono font-semibold text-brand-ink hover:underline text-start" aria-pressed={key === order} onClick={() => onOrder(key === order ? null : key)} title="Light this order's pieces wherever they stand">
                            <MoCode mo={r.mo} />
                          </button>
                        ) : r.mo ? (
                          <span key={r.label} className="font-mono font-semibold" title="No finished piece of this order stands on the floor yet"><MoCode mo={r.mo} /></span>
                        ) : <span key={r.label}>{r.label}</span>;
                      })}
                    </span>
                  )}
                  {m.ral && <span className="block text-muted text-xs">RAL {m.ral}</span>}
                </td>
                <td className="px-2 py-1.5 text-right tabnum">{m.doneToday > 0 ? <b>{formatQty(m.doneToday)}</b> : <span className="text-muted">—</span>}</td>
                <td className="px-2 py-1.5 text-right tabnum">{m.crew ? m.crew : <span className="text-muted">—</span>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableFrame>
      {!planned && <p className="model-note no-print">Machine planning is off: only the stops recorded on a machine are known here.</p>}
    </>
  );
}
