// The production report as the assistant reads it (lib/server/ai/tools/productionReport.ts): pure, so the screen lock
// (screenLock.ts) pins it like the screens.
import { shownText } from "./days";
import { delayedExtras } from "./paperChecks";
import type { Cell, Grid, TrackOutput } from "./engine";
import { PRODUCT_LINES, screenLineOf, type ProductLine } from "@/lib/domain/lines";

/** Each plan's name, as the assistant names it. */
const PLAN_NAME = { TX: "Transformers", LV: "LV panels (USS / PSS)", MB: "Meter boxes" } as const;
const PLANS = ["TX", "LV", "MB"] as const;

export const PARTS = ["dashboard", "delayed", "machines", "departments"] as const;
export type Part = (typeof PARTS)[number];

/** A view's rows as the screen shows its cells (a link is its shown text), trailing blanks off, blank rows dropped. */
export function shownRows(rows: Grid): string[][] {
  return rows.flatMap((r) => {
    const c = r.map(shownText);
    while (c.length && c[c.length - 1] === "") c.pop();
    return c.length ? [c] : [];
  });
}

/** The Dashboard from the engine's own numbers (not its laid-out tiles): per line the plan to date and the report day's
 *  complete units against the target, then the report day itself (pieces per stage, machines, log, supply, workers). */
export function dashboardOf(out: TrackOutput) {
  const { day, today } = out.result.dashboard;
  const lines = PLANS.map((key) => {
    const l = day.lines[key], line = PLAN_NAME[key];
    return l.none ? { line, orders: 0 } : {
      line, plannedUnits: l.req, doneUnits: l.dn, remainingUnits: l.left,
      achievement: l.req ? `${Math.round(((l.ach ?? l.dn ?? 0) / l.req) * 100)}%` : "0%",
      mos: l.nMO, openMos: l.open, delayedMos: l.del, notLateMos: l.prog, finishedMos: l.done,
      reportDay: { completeUnits: l.mk, targetPerDay: l.tg },
    };
  });
  const stages = Object.fromEntries(Object.entries(today.pcs).map(([st, n]) => [st, { pieces: n, day: today.pcsByShift[st]?.[0], night: today.pcsByShift[st]?.[1] }]));
  return {
    title: out.dash.top, lines,
    reportDay: { stages, machinesWorked: today.machines, logEntries: today.entries, logEntriesWithIssues: today.issues, suppliedToArea2: today.supplied, workersPresent: today.att },
  };
}

/** The Daily report's rows without the attendance beside them (body cells 13-20): for someone whose Shifts screen is
 *  hidden — attendance is that screen's data. A row left with nothing but its kind goes. */
export function withoutAttendance(rows: Grid): Grid {
  return rows.map((r) => r.slice(0, 13)).filter((r) => r.slice(1).some((c) => c !== "" && c !== null && c !== undefined));
}

/** Whether the reader sees a line's Plan Tracker (all lines when not given). */
export type SeesLine = (line: ProductLine) => boolean;

/** A row that lays a list out (section, header, blank, none, totals) rather than one record of it. */
const LAYOUT = new Set(["S", "H", "E", "N", "T", "Z", "M"]);
const isRecord = (r: readonly Cell[]) => !LAYOUT.has(String(r[0] ?? "").toUpperCase());
/** A record whose line cell (at `col`) names a line the reader does not see goes; layout rows and lineless records stay. */
const onLines = (rows: Grid, col: number, sees: SeesLine): Grid =>
  rows.filter((r) => { const l = isRecord(r) ? screenLineOf(r[col]) : null; return !l || sees(l); });

const num = (c: Cell | undefined) => (typeof c === "number" ? c : 0);
const blankZero = (n: number): Cell => n || "";

/** The Delayed MOs on the reader's lines: the list (line cell 3; up to its first blank row — the FOR REVIEW log rows
 *  under it carry no line), the TX supplied with no painting record (the transformers' alone) and the stages recorded
 *  below a later one (line cell 3), each list saying "none" when nothing of it is left. */
function delayedOn(out: TrackOutput, sees: SeesLine) {
  const p = out.result.papers, end = out.dl.rows.findIndex((r) => r[0] === "E");
  const list = onLines(end < 0 ? out.dl.rows : out.dl.rows.slice(0, end), 3, sees), n = list.filter(isRecord).length;
  if (!n && !list.some((r) => r[0] === "N")) list.push(["N", "No delayed MOs"]);
  const below = onLines(p.belowRows, 3, sees);
  const belowLeft = below.length && !below.some(isRecord) ? [["S", "RECORDED BELOW A LATER STAGE"], ["N", "No stage is recorded below a later one"]] : below.length ? [["S", "RECORDED BELOW A LATER STAGE"], ...below.slice(1)] : [];
  const extras = [sees("TR") ? p.supplied : [], belowLeft].flatMap((x) => (x.length ? [["E"], ...x] : []));
  return { count: n, title: `${n} delayed MOs`, rows: [...list, ...extras] };
}

/** The Daily report's departments on the reader's lines: each line's block (its section title names the line — the
 *  departments and that line's attendance beside them) is left out whole for a line the reader does not see. */
function departmentsOn(body: Grid, sees: SeesLine): Grid {
  let line: ProductLine | null = null;
  return body.filter((r) => {
    if (/^S/i.test(String(r[0] ?? ""))) {
      const t = String(r[1] ?? "").toUpperCase();
      line = t.startsWith("TRANSFORMERS") ? "TR" : /^(LV PANELS|METER BOXES)/.test(t) ? "LV" : null;
    }
    return !line || sees(line);
  });
}

/** The machine logs on the reader's lines (line cell 2): each stage's machines with their rows on those lines, the
 *  machine's and the stage's totals and the counts in the titles taken again from what is left. */
function machinesOn(out: TrackOutput, sees: SeesLine) {
  const rows: Grid = [], tot = [0, 0], worked = new Set<string>();
  let sec: { title: string; head: Cell[]; recs: Cell[][] } | null = null;
  const close = () => {
    if (!sec?.recs.length) return;
    const byMachine = new Map<string, Cell[][]>(), sd = [0, 0];
    for (const r of sec.recs) byMachine.set(String(r[1]), [...(byMachine.get(String(r[1])) ?? []), r]);
    const body: Grid = [];
    for (const [m, rs] of byMachine) {
      const md = [0, 0];
      rs.forEach((r, j) => { md[0] += num(r[7]); md[1] += num(r[8]); body.push([j === 0 ? "P" : "Q", j === 0 ? m : "", ...r.slice(2)]); });
      if (rs.length > 1) body.push(["M", "", "", "", "", "", m + "  total", md[0], md[1], md[0] + md[1], ""]);
      sd[0] += md[0]; sd[1] += md[1]; worked.add(m);
    }
    tot[0] += sd[0]; tot[1] += sd[1];
    const title = sec.title.replace(/^(.*?   ·   )\d+ machines?(   ·   )\d+ pcs/, (_, a: string, b: string) => `${a}${byMachine.size} machine${byMachine.size === 1 ? "" : "s"}${b}${sd[0] + sd[1]} pcs`);
    const stage = title.split("   ·   ")[0].toLowerCase();
    rows.push(["S", title], ...(sec.head.length ? [sec.head] : []), ...body, ["Z", "Total " + stage, "", "", "", "", "", sd[0], sd[1], sd[0] + sd[1], ""], ["E"]);
  };
  let machine = "";
  for (const r of out.mc.rows) {
    const tag = String(r[0] ?? "").toUpperCase();
    if (tag === "S") { close(); sec = { title: String(r[1]), head: [], recs: [] }; }
    else if (tag === "H" && sec) sec.head = r;
    else if ((tag === "P" || tag === "Q") && sec) {
      if (tag === "P") machine = String(r[1]);
      const l = screenLineOf(r[2]);
      if (!l || sees(l)) sec.recs.push([tag, machine, ...r.slice(2, 7), blankZero(num(r[7])), blankZero(num(r[8])), num(r[9]), ""]);
    }
  }
  close();
  if (!rows.length) rows.push(["N", "No machine output recorded on this date on the lines this account sees"], ["E"]);
  const title = String(out.mc.top).replace(/^\d+/, String(worked.size)).replace(/Day \d+ pcs/, `Day ${tot[0]} pcs`).replace(/Night \d+ pcs/, `Night ${tot[1]} pcs`);
  return { title, rows };
}

/** The parts asked for, in PARTS order. `attendance: false` (Shifts hidden from the reader) leaves the workers out of
 *  the dashboard and the attendance out of the departments' table; `seesLine` (the reader's Plan Trackers, audit SCR-3)
 *  keeps the dashboard's lines, the Delayed MOs, the machine logs and the departments to the lines the reader sees. */
export function reportParts(out: TrackOutput, want: ReadonlySet<Part>, { attendance = true, seesLine }: { attendance?: boolean; seesLine?: SeesLine } = {}): Partial<Record<Part, unknown>> {
  const view = (rows: Grid, top: unknown) => ({ title: (typeof top === "string" && top) || undefined, rows: shownRows(rows) });
  // every line seen: the screens' own rows, as the screen lock pins them
  const sees = seesLine && !PRODUCT_LINES.every(seesLine) ? seesLine : null;
  const read: Record<Part, () => unknown> = {
    dashboard: () => {
      const d = dashboardOf(out);
      // the report day's pieces, machines, log and supply are every line's at once: only for whom sees every line
      if (sees) return { title: d.title, lines: d.lines.filter((_, i) => sees(screenLineOf(PLANS[i])!)) };
      const reportDay: Partial<typeof d.reportDay> = { ...d.reportDay };
      if (!attendance) delete reportDay.workersPresent;
      return { ...d, reportDay };
    },
    // the Delayed MOs tab + what Paper gaps lists (D208)
    delayed: () => {
      if (!sees) return { count: out.dl.n, ...view([...out.dl.rows, ...delayedExtras(out)], out.dl.top) };
      const d = delayedOn(out, sees);
      return { count: d.count, ...view(d.rows, d.title) };
    },
    machines: () => (sees ? ((m) => view(m.rows, m.title))(machinesOn(out, sees)) : view(out.mc.rows, out.mc.top)),
    departments: () => {
      const body = sees ? departmentsOn(out.dr.body, sees) : out.dr.body;
      return shownRows(attendance ? body : withoutAttendance(body));
    },
  };
  return Object.fromEntries(PARTS.filter((p) => want.has(p)).map((p) => [p, read[p]()]));
}
