import "server-only";
import type { ProductLine } from "@/lib/domain/lines";
import type { PageDay } from "@/lib/domain/pageDay";
import { photosFeed } from "@/lib/server/recordsPage";
import { todayPage, type MachineStop } from "@/lib/server/todayPage";
import type { RecordingPapers } from "@/lib/server/tracking";
import { rowMachine, type DayMachine } from "@/lib/tracking/dayMachines";
import { machineName } from "@/lib/tracking/machineDays";
import type { LogEntry } from "@/lib/tracking/recordingLog";

// One machine beside another page (ADR 0145): the machine of Today's own read, its rows, their papers and its stops.
export interface MachinePanelFeed { kind: "machine"; day: string; m: DayMachine; rows: LogEntry[]; waits: Record<number, string>; photos: Record<number, RecordingPapers>; stops: MachineStop[]; stopsUnread: boolean; floor: boolean }

export async function machinePanel(q: URLSearchParams, d: PageDay, sees: { lines: readonly ProductLine[]; floor: boolean }): Promise<MachinePanelFeed | null> {
  const key = (q.get("open") ?? "").slice(2).toLowerCase(), page = await todayPage(d, { ...sees, records: true }), m = page?.machines.find((x) => x.key.toLowerCase() === key);
  if (!page || !m) return null;
  const rows = [...page.feed.entries, ...page.feed.extra].filter((r) => !r.voided && rowMachine(r)?.toLowerCase() === key);
  return {
    kind: "machine", day: d.day, m, rows, waits: Object.fromEntries(rows.flatMap((r) => (page.feed.waits[r.id] ? [[r.id, page.feed.waits[r.id]]] : []))),
    photos: (await photosFeed(rows.map((r) => r.recording))).photos, stops: page.stops.filter((s) => machineName(s.machine).toLowerCase() === m.machine.toLowerCase()), stopsUnread: page.stopsUnread, floor: sees.floor,
  };
}
