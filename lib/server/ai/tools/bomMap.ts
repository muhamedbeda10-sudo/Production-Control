import "server-only";
import { engineActiveBoms, engineBomMap } from "@/lib/server/bomMap";
import { canSeePath } from "@/lib/domain/tabs";
import { LINE_LABEL, PRODUCT_LINES, type ProductLine } from "@/lib/domain/lines";
import { traceHref } from "@/lib/domain/links";
import type { BomMap, MapPart } from "@/lib/tracking/bomMap";
import { capped } from "./result";
import type { ReadTool } from "./types";

// The BoM map (#536, ADR 0063) as the assistant reads it: the same two server functions Trace draws from, so "where is
// BoM X", "what holds MO Y back", "which parts are missing" have the screen's answer. Reading alone; a fix of a parts
// map line is the parts maps' own change.

const LINE = { type: "string", enum: [...PRODUCT_LINES], description: "TR transformers, LV panels (USS / PSS) or MB meter boxes; defaults to the line selected beside this chat." } as const;

/** The line asked, if this person sees its Plan Tracker. */
function lineOf(i: { line?: ProductLine }, ctx: { line?: ProductLine | null; hidden: ReadonlySet<string> }): ProductLine | string {
  const line = i.line ?? ctx.line ?? "TR";
  return canSeePath(ctx.hidden, "/tracker", line) ? line : `The ${LINE_LABEL[line]} Plan Tracker is not opened for this person.`;
}

export const getActiveBomsTool: ReadTool<{ line?: ProductLine; delayedOnly?: boolean }> = {
  kind: "read",
  name: "get_active_boms",
  title: "Reading the active BoMs",
  cacheable: true,
  access: "tracker.read",
  description:
    "Every BoM active on a line now (Trace's landing list): a BoM with an open MO on the line's plans, or on the weekly sheet in force (TR). Per BoM: open MOs, plan qty and complete units of those MOs, the earliest stage with work left (`at`), how many parts hold its next whole unit back (`missing`), Delayed MOs, the earliest due day, whether it is on the plan month in force / the weekly sheet, and whether it has a parts map. Sorted Delayed first, then missing parts, then the earliest due. Read it for 'which BoMs are stuck / late / missing parts'; one BoM's detail is get_bom_map.",
  schema: { type: "object", properties: { line: LINE, delayedOnly: { type: "boolean", description: "Only BoMs with a Delayed MO or a missing part." } }, additionalProperties: false },
  status: () => "Reading the active BoMs",
  async run(i, ctx) {
    const line = lineOf(i, ctx);
    if (!PRODUCT_LINES.includes(line as ProductLine)) return { ok: false, text: line };
    const got = await engineActiveBoms(line as ProductLine);
    if (!got) return { ok: false, text: "The production figures are not loaded yet: try again in a moment." };
    const boms = i.delayedOnly ? got.boms.filter((b) => b.delayed || b.missing) : got.boms;
    return {
      ok: true,
      text: JSON.stringify({ line, monthInForce: got.month, papersTo: got.countedTo, count: boms.length, ...capped(boms, (b) => b) }),
      links: [{ label: `Active BoMs (${line})`, href: `/trace?line=${line}` }],
    };
  },
};

/** A part in a few fields. */
const partOut = (p: MapPart) => ({
  part: p.no !== null ? `#${p.no}` : null, name: p.name, perUnit: p.perUnit, key: p.keyPart, state: p.state, papers: p.papers,
  stages: p.stages.map((s) => ({ stage: s.stage, needed: s.needed, done: s.done, left: s.left, nextUnitShort: s.next, missing: s.missing })),
  ...(p.line?.cut.length ? { cutParts: p.line.cut.map((c) => [c.name, c.size, c.thk, c.material, c.qty].filter((x) => x !== null && x !== "").join(" · ")) } : {}),
  ...(p.line ? {} : { onMap: false }),
});

/** The map in the model's words: MOs, components with their stage pipeline and waits, parts (only those left unless
 *  `all`), the last papers. */
function mapOut(m: BomMap, all: boolean) {
  return {
    line: m.line, bom: m.bom, mo: m.mo, state: m.state, planQty: m.plan, complete: m.complete, delayedMos: m.delayed, missingParts: m.missing, piecesLeft: m.left,
    hasPartsMap: m.hasMap, papersTo: m.countedTo,
    mos: m.mos.map((o) => ({ mo: o.mo, qty: o.qty, complete: o.complete, open: o.open, status: o.status, due: o.due, delayReason: o.delayReason || undefined, months: o.months, weekDays: o.week.length ? o.week.map((d) => `${d.iso} ${d.items.join("+")} ${d.req}`) : undefined })),
    components: m.components.map((c) => {
      const parts = all ? c.parts : c.parts.filter((p) => p.state !== "done");
      return {
        component: c.component, state: c.state,
        stages: c.stages.map((s) => ({ stage: s.stage, plan: s.plan, done: s.done, left: s.left, wait: s.wait })),
        parts: parts.map(partOut), ...(all ? {} : { partsDone: c.parts.length - parts.length }),
        ...(c.unrecorded.length ? { onMapNotRecordedYet: c.unrecorded.map((p) => `#${p.no ?? "?"} ${p.name}`) } : {}),
        ...(c.untaken.length ? { libraryCutPartsOnNoMapLine: c.untaken.map((p) => p.name) } : {}),
      };
    }),
    lastPapers: m.papers.filter((p) => p.kind === "paper").slice(0, 30).map((p) => ({ day: p.day, shift: p.shift, stage: p.stage, component: p.component, partsNo: p.partsNo || undefined, pieces: p.pieces, units: p.qty, machine: p.machine || undefined, mo: p.mo })),
  };
}

export const getBomMapTool: ReadTool<{ line?: ProductLine; bom?: string; mo?: string; all?: boolean }> = {
  kind: "read",
  name: "get_bom_map",
  title: "Reading the BoM's map",
  cacheable: true,
  access: "tracker.read",
  description:
    "One BoM (or one MO: give `mo`) followed down to each part, as Trace's Map tab draws it: its MOs (qty, complete, engine status Delayed / In Progress / Completed, due day, delay reason, the weekly sheet's days), each component with its stage pipeline (plan / done / left) and what each stage waits on (units ready from the stage before, or the stage and the parts holding its next unit back with the pieces short), each Parts # at every stage (needed, done, left, pieces short for the next unit, missing = holds it back), the library cut parts a part is cut from (TR), map lines no paper names yet, library cut parts on no map line, and the last papers (day, shift, stage, machine, pieces, MO). Parts already done are left out unless all=true. Use it for 'where is BoM X', 'what holds MO Y back', 'which parts of X are missing', 'what did the floor make of X'. Every figure is the engine's: quote them, never recompute.",
  schema: {
    type: "object",
    properties: {
      line: LINE,
      bom: { type: "string", maxLength: 80, description: "The BoM code (as on the plan)." },
      mo: { type: "string", maxLength: 60, description: "An MO: its map alone (its BoM is found from the plan)." },
      all: { type: "boolean", description: "Every part, the done ones too (default: only what is not done)." },
    },
    additionalProperties: false,
  },
  parse: (raw) => {
    const bom = typeof raw.bom === "string" ? raw.bom.trim() : "", mo = typeof raw.mo === "string" ? raw.mo.trim() : "";
    if (!bom && !mo) return "Give a BoM (bom) or an MO (mo).";
    return { line: raw.line as ProductLine | undefined, bom, mo, all: raw.all === true };
  },
  status: (i) => `Reading the map of ${i.mo || i.bom}`,
  async run(i, ctx) {
    const line = lineOf(i, ctx);
    if (!PRODUCT_LINES.includes(line as ProductLine)) return { ok: false, text: line };
    const m = await engineBomMap(line as ProductLine, i.bom ?? "", i.mo || null);
    if (!m) return { ok: true, text: `No ${line} order of the plans carries ${i.mo || i.bom} (the other lines are asked with their own line), or the figures are not loaded yet.` };
    return {
      ok: true,
      text: JSON.stringify(mapOut(m, !!i.all)),
      links: [{ label: `Map of ${m.mo ?? m.bom}`, href: traceHref(m.mo ? { mo: m.mo, line: m.line } : { bom: m.bom, line: m.line }) }],
    };
  },
};

export const BOM_MAP_TOOLS = [getActiveBomsTool, getBomMapTool] as const;
