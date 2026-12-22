// The papers of a day as Records shows them (#1257): each shop's departments by shift, off the engine's expected papers
// (Paper gaps). A department that hands in a paper a line (panels, meter boxes) is one row. No rule of its own. Pure.
import { deptOf, planStageOf, type ExpectedPaper, type PaperSlot } from "./engine";
import { SHOP_LINES, type ProductLine, type ShopLine } from "@/lib/domain/lines";
import { deptLabel, type PaperCell, type PaperGroup, type PaperRow } from "@/lib/domain/paperCells";

const TITLE: Record<ShopLine, string> = { TR: "Transformers", LV: "LV panels and meter boxes" };

const cellOf = (slots: readonly PaperSlot[]): PaperCell => {
  const due = slots.filter((s) => s.state !== "notExpected"), rows = slots.reduce((t, s) => t + s.rows, 0);
  const every = (state: PaperSlot["state"]) => due.length > 0 && due.every((s) => s.state === state);
  return { due: due.length, got: due.filter((s) => s.state !== "missing").length, rows, word: every("zero") ? "No production" : every("dayOff") ? "Day off" : "" };
};

export function paperGridOf(expected: readonly ExpectedPaper[]): PaperGroup[] {
  return SHOP_LINES.map((shop): PaperGroup => {
    const by = new Map<string, ExpectedPaper[]>();
    for (const p of expected) if (p.listed && (p.line === "TX" ? "TR" : "LV") === shop) (by.get(p.dept) ?? by.set(p.dept, []).get(p.dept)!).push(p);
    const rows = [...by].map(([dept, ps]): PaperRow => ({ dept, label: deptLabel(dept), day: cellOf(ps.map((p) => p.day)), night: cellOf(ps.map((p) => p.night)) })).filter((r) => r.day.due + r.night.due > 0);
    const sum = (k: "due" | "got") => rows.reduce((t, r) => t + r.day[k] + r.night[k], 0);
    return { shop, title: TITLE[shop], due: sum("due"), got: sum("got"), rows };
  }).filter((g) => g.rows.length > 0);
}

/** The department that hands in a Log row, as the engine places its paper; "" when its stage belongs to none. */
export function rowDept(r: { stage: string; machine: string; part: string; line: ProductLine }): string {
  const x = { stage: planStageOf(r.stage), machine: r.machine, part: r.part, press: /^press/i.test(r.stage.trim()) };
  return deptOf(x, r.line === "TR" ? "TX" : r.line);
}
