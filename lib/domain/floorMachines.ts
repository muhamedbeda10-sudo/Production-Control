// The MACHINES on the 3D Floor (/floor): what each machine of the plan is
// doing now, as the plant's own records say it — a stop recorded and not yet
// ended (Shifts → downtime) makes it STOPPED; a line marked running on it by
// whoever plans the machines (the Machines worklist) makes it RUNNING; with
// neither it has NO JOB. No sensor says any of this: a state is what was
// recorded, and with machine planning off only the stops are known. With it,
// who the shift log put on each machine today, what was recorded done on it
// today, and the people each department has in today. Pure —
// lib/server/floorMachines.ts reads the rows, components/Floor3D.tsx lights
// each machine's lamp.

import type { FloorZone } from "./floor3d";
import type { ProductLine } from "./lines";

export const MACHINE_STATES = ["running", "idle", "down"] as const;
export type MachineState = (typeof MACHINE_STATES)[number];

export const MACHINE_STATE_LABEL: Record<MachineState, string> = { running: "Running", idle: "No job", down: "Stopped" };
/** What a state means, for the hover over it. */
export const MACHINE_STATE_HINT: Record<MachineState, string> = {
  running: "A line is marked running on it on the Machines worklist",
  idle: "No line is marked running on it, and no stop is open",
  down: "A stop is recorded on it and not ended yet",
};
/** Each state's colour on the floor (theme tokens, app/globals.css). */
export const MACHINE_STATE_COLOR: Record<MachineState, string> = { running: "var(--floor-fresh)", idle: "var(--floor-machine-dark)", down: "var(--floor-late)" };

/** A job running on a machine: an order's (its MO and line — what lights its pieces on the floor), or a
 *  sheet job typed in from outside the plan (no order: `mo` null), under the name the floor knows it by. */
export interface FloorJob {
  mo: string | null;
  line: ProductLine | null;
  label: string;
}

/** What of today an account sees on the 3D Floor, by the screens hidden from it: the machines with the
 *  Machines worklist; the stops on them, their crews and the bays' people — the shift log's — with Shifts. */
export function floorTodaySeen(hidden: ReadonlySet<string>): { machines: boolean; shifts: boolean } {
  return { machines: !hidden.has("worklist.machines"), shifts: !hidden.has("shifts") };
}

/** A machine as the plant's records have it now. */
export interface FloorMachineInput {
  code: string;
  name: string;
  dept: string;
  center: string;
  /** The jobs marked running on it that are still open — a line of one job on several sheets is given once a
   *  sheet — each with the RAL paint its order's plan names, where it names one. */
  running: readonly (FloorJob & { ral?: string | null })[];
  /** The stop open on it now: its hours so far and why — null while it has none, or while the stops are not read. */
  stop: { hours: number; reason: string | null } | null;
  /** How many people the shift log put on it today — null while the shift log is not read. */
  crew: number | null;
  /** The pieces recorded done on it today. */
  doneToday: number;
}

export interface FloorMachine extends FloorMachineInput {
  running: readonly FloorJob[];
  /** The RAL paint a paint line is on now: its first running order's — null on any other machine. */
  ral: string | null;
  /** What it is doing — null where the records do not say (machine planning off, and no stop). */
  state: MachineState | null;
  /** The bay it stands in — null for one that stands in none of the floor's. */
  zone: FloorZone | null;
}

/** What a machine is doing: stopped while a stop is open on it; else, where
 *  the machines are planned, running with a line marked on it and with no job
 *  without one; else unknown. */
export function machineState(m: Pick<FloorMachineInput, "running" | "stop">, planned: boolean): MachineState | null {
  if (m.stop) return "down";
  if (!planned) return null;
  return m.running.length > 0 ? "running" : "idle";
}

/** The bay a department's people, or one of its machines, belong to: fabrication's bending centre and
 *  the panels' bending are the bending corner, the panels' punching is fabrication, their painting the
 *  paint block. */
export function zoneOfDept(dept: string, center: string | null = null): FloorZone | null {
  if (dept === "Bending" || (dept === "Cut" && center === "Bending")) return "Bending";
  if (dept === "Cut" || dept === "Punching") return "Cut";
  if (dept === "Painting" || dept === "PaintingLV") return "Painting";
  return dept === "Welding" || dept === "ShotBlast" ? dept : null;
}

/** The machines with their states and bays, the stopped first, then the running, in the order given —
 *  each job once on its machine, however many of its sheets or parts run there. */
export function floorMachines(inputs: readonly FloorMachineInput[], planned: boolean): FloorMachine[] {
  const rank = (s: MachineState | null) => (s === "down" ? 0 : s === "running" ? 1 : 2);
  const once = (jobs: readonly FloorJob[]) => jobs.filter((j, i) => jobs.findIndex((x) => x.label === j.label && x.mo === j.mo) === i);
  return inputs
    .map((m, i) => ({
      m: {
        ...m,
        running: once(m.running).map(({ mo, line, label }) => ({ mo, line, label })),
        // what a paint line is painting now — no other machine paints
        ral: m.dept === "Painting" ? m.running.map((j) => j.ral).find(Boolean) ?? null : null,
        state: machineState(m, planned), zone: zoneOfDept(m.dept, m.center),
      },
      i,
    }))
    .sort((a, b) => rank(a.m.state) - rank(b.m.state) || a.i - b.i)
    .map((x) => x.m);
}

/** Each machine's state by its code — what lights the lamps on the floor. */
export function machineStates(machines: readonly FloorMachine[]): Record<string, MachineState | null> {
  return Object.fromEntries(machines.map((m) => [m.code, m.state]));
}

/** The people in today, a bay: the day's rows of the shift log by the bay their department (and centre)
 *  belongs to — those present counted. A bay none of whose departments has a row yet is not known (null):
 *  a roster is saved a department at a time, and one not saved yet is not a bay with nobody in. */
export function crewByZone(rows: readonly { dept: string; center: string | null; present: boolean; people: number }[]): Record<FloorZone, number | null> {
  const out: Record<FloorZone, number | null> = { Cut: null, Bending: null, Welding: null, ShotBlast: null, Painting: null };
  for (const r of rows) {
    const zone = zoneOfDept(r.dept, r.center);
    if (zone) out[zone] = (out[zone] ?? 0) + (r.present ? r.people : 0);
  }
  return out;
}
