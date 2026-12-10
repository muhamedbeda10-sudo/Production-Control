import "server-only";
import { getMoMaterial, knownMaterialList } from "@/lib/server/moMaterial";
import { MO_MATERIAL_ITEMS, normCode, orderMaterialCheck } from "@/lib/domain/moMaterial";
import { MATERIAL_LINE } from "@/lib/domain/lines";
import { trackerHref } from "@/lib/domain/links";
import { seesMaterial } from "@/lib/domain/tabs";
import type { ReadTool } from "./types";

// The 🧱 on the monthly Plan Tracker for the assistant: an order's monthly plan of a
// component, its BOM as kept for it (the sheets and bars one unit takes),
// the figures per unit it takes now, and the quantities closed with the
// material they were closed with — the same loader as the popup.

/** Where the person sees the material: the 🧱 on the Plan Tracker and the Material tab (the chat shows those they see). */
const MATERIAL_LINKS = [
  { label: "Plan Tracker", href: trackerHref(0, undefined, MATERIAL_LINE) },
  { label: "Material", href: "/material" },
];

interface Input {
  mos: string[];
  items?: string[];
}

export const getMoMaterialTool: ReadTool<Input> = {
  kind: "read",
  name: "get_mo_material",
  title: "Reading an MO's material",
  description:
    "The transformers' material per order (the 🧱 on the monthly Plan Tracker — beside an MO, or on a BOM's row for all its MOs; the Material tab lists every closing): for each plan order (PF01/MO/…) and component (CF, TC, TN, CB, AR, MB — the mono box's part is FB-052), the monthly plan quantity (the order's quantity less OSP; 0 when N/A), the BOM kept for it (the MOs the part is made on, and per material code — sheets and bars — the quantity one unit takes; a sibling order of the same BOM code stands in when the order has none of its own; null when none is kept), " +
    "perUnit — the figures the order takes NOW, per material code and per unit (who set each and when; a code missing is not set; 0 means none used), closed — the units closed, and closings — each closed quantity with the material it was closed with, dated when it closed and kept as it was whatever the figures become later. " +
    "Several MOs of one BOM are listed in the plan's order. This is not production (not the recorded papers). The figures are set in the 🧱 by someone with \"Material — actual\"; the BOM is never read from them. " +
    "Each order also carries status — the 🧱's colour: ok (every BOM code has a figure, 0 included), partial (some BOM code blank), missing (nothing set) — missingFromBom (the BOM codes with no figure, with the BOM's per unit) and, per figure, onBom and vsBom (+0.12 = 12% over the BOM's per unit). " +
    "Read-only: the assistant changes no figure — the person sets or corrects them in the 🧱 (a substitute code included — find_material_codes finds its code); a figure far off the BOM (vsBom) is worth a question before it is changed.",
  schema: {
    type: "object",
    additionalProperties: false,
    required: ["mos"],
    properties: {
      mos: { type: "array", minItems: 1, maxItems: 50, items: { type: "string", minLength: 3, maxLength: 64 }, description: "The plan orders (PF01/MO/…) — one, or the MOs of one BOM." },
      items: { type: "array", maxItems: 6, items: { type: "string", enum: [...MO_MATERIAL_ITEMS] }, description: "The components (default: all six with a part)." },
    },
  },
  // the Material tab or the 🧱 on the Plan Tracker, as the 🧱's own actions (app/tracker/materialActions.ts)
  sees: seesMaterial,
  cacheable: true,
  parse: (raw) => raw as unknown as Input,
  status: (i) => `Reading the material of ${i?.mos?.length === 1 ? i.mos[0] : `${i?.mos?.length ?? 0} MOs`}`,
  async run(i) {
    const view = await getMoMaterial(i.mos, i.items?.length ? i.items : [...MO_MATERIAL_ITEMS]);
    return {
      ok: true,
      text: JSON.stringify({
        bom: view.bom,
        soi: view.soi,
        notTransformerOrders: view.unknown,
        components: view.items.map((it) => ({
          item: it.item,
          product: it.product,
          bom: it.bom && { bomOf: it.bom.fromMo, setAt: it.bom.setAtISO, setBy: it.bom.setBy, perUnit: it.bom.lines.map((l) => ({ code: l.code, name: l.name, uom: l.uom, qty: l.perUnit })) },
          orders: it.orders.map((o) => {
            const check = orderMaterialCheck(it.bom?.lines ?? [], o.spec);
            const vs = new Map(check.set.map((c) => [c.code, c]));
            return {
            mo: o.mo, monthlyPlan: o.planned, closed: o.closedQty,
            // the 🧱's colour, and what a fix fills in
            status: check.state, missingFromBom: check.missing,
            perUnit: o.spec.map((x) => ({ code: x.code, name: x.name || undefined, qty: x.perUnit, bomPerUnit: x.bomPerUnit, onBom: vs.get(normCode(x.code))?.onBom, vsBom: vs.get(normCode(x.code))?.vsBom ?? undefined, setBy: x.by, setAt: x.atISO })),
            closings: o.closings.map((e) => ({ at: e.atISO, closedMo: e.closedMo, units: e.units, closedWith: e.lines.map((l) => ({ code: l.code, qty: l.actual })), note: e.note ?? undefined })),
            };
          }),
        })),
        note: "Times are UTC ISO.",
      }),
      links: MATERIAL_LINKS,
    };
  },
};

// ------------------------------------------------------------ material codes

const CODES_MAX = 30;

/** The codes the 🧱 suggests when a material not on the BOM is typed in. */
export const findMaterialCodesTool: ReadTool<{ query: string }> = {
  kind: "read",
  name: "find_material_codes",
  title: "Finding a material's code",
  description:
    "The material codes the 🧱 suggests when one not on the BOM is typed in — every code a BOM or a figure set has carried, with its name — matched by code or name (\"stainless 5\", \"T-SSS\"; every word must match). Use it to tell the person which code to type for a substitute, so the code is one already on a BOM read or an entry (a code typed in by hand may be mistyped). Up to 30, best match first.",
  sees: seesMaterial,
  cacheable: true,
  schema: { type: "object", additionalProperties: false, required: ["query"], properties: { query: { type: "string", minLength: 1, maxLength: 60, description: "Words of the code or the name." } } },
  async run(i) {
    const q = i.query.trim().toLowerCase();
    const words = q.split(/\s+/).filter(Boolean);
    if (words.length === 0) return { ok: false, text: "Give a code or words of the material's name." };
    const all = await knownMaterialList();
    const hits = all
      .filter((c) => { const hay = `${c.code} ${c.name}`.toLowerCase(); return words.every((w) => hay.includes(w)); })
      .sort((a, b) => Number(!a.code.toLowerCase().startsWith(q)) - Number(!b.code.toLowerCase().startsWith(q)) || a.code.localeCompare(b.code));
    return { ok: true, text: JSON.stringify({ query: i.query, found: hits.length, codes: hits.slice(0, CODES_MAX) }), links: MATERIAL_LINKS };
  },
};

export const MO_MATERIAL_TOOLS = [getMoMaterialTool, findMaterialCodesTool] as const;
