import { formatFigure } from "@/lib/domain/format";
import type { OrderPanel } from "@/lib/server/panel/order";
import { DONE_LABEL, plural, type NeedRow, type NeedStage } from "@/lib/tracking/orderNeeds";
import { holdOf, pushOf, stagesOf } from "@/lib/tracking/panelSays";
import type { GridRow } from "./draw";
import type { ShareContent } from "./sharePicture";

// An order's own words for its picture, out of the panel's read: the same on the panel and in the assistant's chat.

const COLUMN: Record<NeedStage, string> = { Cut: "Cut", Press: "Press", Bend: "Bend", Weld: "Weld", Blast: "Blast", Paint: "Paint", Delivered: "MTR" };
export const gridRowsOf = (rows: readonly NeedRow[], stages: readonly NeedStage[]): GridRow[] => rows.filter((r) => r.stages.length).map((r) => ({ key: r.key, name: r.name, need: r.need, cells: stages.map((s) => { const x = r.stages.find((y) => y.stage === s); return x ? Math.min(x.done, r.need) : null; }), hold: r.holds && r.holds !== "Delivered" ? stages.indexOf(r.holds) : null }));
export const columnsOf = (stages: readonly NeedStage[]) => stages.map((s) => COLUMN[s]);

/** The order the lists hold it as, and what is left of it at the stage that holds it. */
export function shareOf({ page, line, day }: OrderPanel): ShareContent {
  const f = page.figures, one = page.scope === "mo", needs = page.one?.needs ?? [], stages = stagesOf(needs), row = one && page.one?.rows.length === 1 ? page.one.rows[0] : null;
  const late = one ? page.late[page.name.toUpperCase()] : undefined, hold = f.left > 0 ? holdOf(needs, row) : null, push = pushOf(needs, f, row, !!late);
  const toDo = hold ? hold.row.need - (hold.row.stages.find((s) => s.stage === hold.stage)?.done ?? 0) : 0, open = page.one?.rows.length ?? 0;
  const kva = row?.kva && line === "TR" ? `${row.kva} kVA` : row?.kva, order = `Order ${page.name.replace(/^.*\/MO\//, "")}`;
  return {
    to: push.call, day, title: push.title,
    big: hold ? { n: toDo, words: `${plural(hold.row.name, toDo)} still to be ${DONE_LABEL[hold.stage]}` } : null,
    // the model first: the floor knows an order by it
    about: one ? [[page.bom, kva].filter(Boolean).join(", ") || order, ...(page.bom || kva ? [order] : [])] : [page.name, `${formatFigure(open)} ${open === 1 ? "order" : "orders"} together`],
    late: late ? `${formatFigure(late.daysLate)} ${late.daysLate === 1 ? "day" : "days"} late` : null, due: row?.due ?? null,
    columns: columnsOf(stages), rows: gridRowsOf(needs, stages),
  };
}
