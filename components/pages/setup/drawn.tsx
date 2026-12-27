import type { ReactNode } from "react";
import { ArrowRight, Check } from "lucide-react";
import type { Grouping } from "hadi-ui";
import { LINE_DRAWN, LINE_HUE, PartSign, partDrawing, workDrawing, type PartDrawing } from "@/components/pages/PartSign";
import { componentName } from "@/lib/domain/componentName";
import { screenLineOf, type ProductLine } from "@/lib/domain/lines";
import type { LibraryRowView, LibraryView } from "@/lib/server/planLibrary";

// How Setup's tables are drawn (#1343): the part, the machine, the station and the line before their names, and the rows
// under what they belong to. No rule stands here: a route is read off its own rows.

/** A plan line's or a paper's line: TX and TR are one, a panel's kind is LV; null for a paper of every line. */
const lineOf = (v: string): ProductLine | null => (v === "TR" ? "TR" : v === "All" ? null : screenLineOf(v));

const small = (of: PartDrawing | null): ReactNode => (of ? <PartSign of={of} size={24} /> : null);
/** In a column: a name with no drawing keeps the place, so the names stand in one line. */
const placed = (of: PartDrawing | null): ReactNode => small(of) ?? <span aria-hidden className="no-sign" />;
const at = (view: LibraryView, header: RegExp) => view.columns.findIndex((c) => header.test(c.header));

/** The drawing before a cell, by what its column holds; undefined for a column with none. */
export function markOf(view: LibraryView, i: number): ((r: LibraryRowView) => ReactNode) | undefined {
  const header = view.columns[i].header, centre = at(view, /^Work centre/);
  if (/^Component/.test(header)) return (r) => placed(partDrawing(r.cells[i]));
  if (/^(Plan line|Line)$/.test(header)) return (r) => { const l = lineOf(r.cells[i]); return placed(l && LINE_DRAWN[l]); };
  if (/^Machine as papers/.test(header)) return (r) => placed(workDrawing(r.cells[i], r.cells[centre] ?? ""));
  if (/^Stage/.test(header) || (view.table === "depts" && header === "Department")) return (r) => placed(workDrawing("", "", r.cells[i]));
  return undefined;
}

/** Yes with its tick, no kept quiet: what is on is found at a look. */
export const YesNo = ({ yes }: { yes: boolean }) => (yes ? <span className="yes-tick"><Check size={16} aria-hidden />Yes</span> : <span className="hd-muted">No</span>);

/** The steps of a component's route in order, the step it is finished at in bold. */
function Route({ steps }: { steps: { stage: string; finish: boolean }[] }) {
  return <span className="route">{steps.map((s, n) => <span key={n} data-finish={s.finish || undefined}>{n > 0 && <ArrowRight size={14} aria-hidden />}{small(workDrawing("", "", s.stage))}{s.finish ? <b>{s.stage}</b> : s.stage}</span>)}</span>;
}

const count = (n: number, one: string) => `${n} ${n === 1 ? one : `${one}s`}`;
/** The columns whose words are the group's own, so each of its rows does not say them again. */
const GROUPS: Record<string, { by: RegExp[]; noun: string }> = {
  routing: { by: [/^Plan line$/, /^Component$/], noun: "step" }, components: { by: [/^Plan line$/], noun: "component" },
  mtrItems: { by: [/^Component/], noun: "name" }, forms: { by: [/^Line$/], noun: "form" }, formCodes: { by: [/^Form$/], noun: "code" },
};

/** The rows of a table under what they belong to: a route under its component, a name under what it counts as. */
export function groupsOf(view: LibraryView, /** Something is looked for: what holds it opens. */ found: boolean, /** The row open beside the list: its group stands open. */ openKey: string): { by: Grouping<LibraryRowView>; /** Said by the group. */ said: Set<number> } | null {
  const g = GROUPS[view.table];
  if (!g) return null;
  const by = g.by.map((h) => at(view, h)), line = at(view, /^(Plan line|Line)$/), part = at(view, /^Component/), partNo = at(view, /^Parts #/), step = at(view, /^Step$/), stage = at(view, /^Stage/), finish = at(view, /^Finished here/);
  const routes = view.table === "routing", key = (r: LibraryRowView) => by.map((i) => (i === part ? componentName(r.cells[i]) : r.cells[i])).join(", ");
  const lineIn = (r: LibraryRowView | undefined) => (r && by.includes(line) ? lineOf(r.cells[line]) : null);
  return {
    said: new Set(by),
    by: {
      key, closed: (_, rows) => !found && !rows.some((r) => r.key === openKey) && (routes || view.table === "formCodes" || view.table === "mtrItems"),
      hue: (_, rows) => { const l = lineIn(rows[0]); return l ? LINE_HUE[l] : undefined; },
      head: (name, rows) => {
        const r = rows[0], l = lineIn(r), sign = by.includes(part) ? partDrawing(r.cells[part]) : l && LINE_DRAWN[l];
        // the whole route, also while a search shows some of its steps
        const whole = routes ? view.rows.filter((x) => key(x) === name).filter((x) => x.cells[partNo] === "0" || !x.cells[partNo]).sort((a, b) => Number(a.cells[step]) - Number(b.cells[step])) : [];
        const own = routes ? new Set(view.rows.filter((x) => key(x) === name && Number(x.cells[partNo]) > 0).map((x) => x.cells[partNo])).size : 0;
        return <span className="group-says">{sign ? <PartSign of={sign} size={30} /> : null}<b>{name}</b>
          {whole.length ? <><Route steps={whole.map((x) => ({ stage: x.cells[stage], finish: x.cells[finish] === "yes" }))} />{own > 0 && <span>{count(own, "part")} with steps of {own === 1 ? "its" : "their"} own</span>}</> : <span>{count(rows.length, g.noun)}</span>}</span>;
      },
    },
  };
}
