import "server-only";
import { prisma } from "@/lib/db";
import { hasPerm } from "@/lib/server/auth";
import { getMoMaterial, knownMaterialList, restoreMoMaterial, type MoMaterialFigureBefore } from "@/lib/server/moMaterial";
import { removeMoMaterialEntryAction, setMoMaterialAction } from "@/app/tracker/materialActions";
import { MO_MATERIAL_ITEMS, extraCodeError, fmtQty, normCode, orderMaterialCheck, specError, specLinesOf } from "@/lib/domain/moMaterial";
import { MATERIAL_ACTUAL_PERM, MATERIAL_REMOVE_PERM } from "@/lib/domain/permissions";
import { MATERIAL_LINE } from "@/lib/domain/lines";
import { trackerHref } from "@/lib/domain/links";
import type { ReadTool, WriteTool } from "./types";

// The 🧱 on the monthly Plan Tracker for the assistant: an order's monthly plan of a
// component, its BOM as kept for it (the sheets and bars one unit takes),
// the figures per unit it takes now, and the quantities closed with the
// material they were closed with — the same loader as the popup.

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
    "Several MOs of one BOM are listed in the plan's order. This is not production (not the Daily log). The figures are set in the 🧱 by someone with \"Material — actual\" (set_mo_material); the BOM is never read from them. " +
    "Each order also carries status — the 🧱's colour: ok (every BOM code has a figure, 0 included), partial (some BOM code blank), missing (nothing set) — missingFromBom (the BOM codes with no figure, with the BOM's per unit) and, per figure, onBom and vsBom (+0.12 = 12% over the BOM's per unit). " +
    "To fix the material: fill_mo_material_from_bom puts the BOM's own figure on every blank BOM code; set_mo_material sets or corrects figures (a substitute code included — find_material_codes finds its code); a figure far off the BOM (vsBom) is worth a question before it is changed.",
  schema: {
    type: "object",
    additionalProperties: false,
    required: ["mos"],
    properties: {
      mos: { type: "array", minItems: 1, maxItems: 50, items: { type: "string", minLength: 3, maxLength: 64 }, description: "The plan orders (PF01/MO/…) — one, or the MOs of one BOM." },
      items: { type: "array", maxItems: 6, items: { type: "string", enum: [...MO_MATERIAL_ITEMS] }, description: "The components (default: all six with a part)." },
    },
  },
  tabs: ["tracker"],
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
      links: [
        { label: "Plan Tracker", href: trackerHref(0, undefined, MATERIAL_LINE) },
        { label: "Material", href: "/material" },
      ],
    };
  },
};

const NO_RIGHT = "Setting material needs \"Material — actual\" — the owner ticks it on Users & Permissions.";

// ------------------------------------------------------------ set the figures

interface SetInput {
  mos: string[];
  item: string;
  perUnit?: { code: string; qty: number }[];
  clear?: string[];
}

/** What a save would be: the MOs named and, for each code named or cleared,
 *  the figure they have now against the new one. */
async function planSet(i: SetInput) {
  const view = await getMoMaterial(i.mos, [i.item]);
  const it = view.items.find((x) => x.item === i.item);
  if (!it) return { error: `${i.item} has no material part of its own for these MOs.` } as const;
  const asked = new Set(i.mos.map(normCode));
  const known = it.orders.filter((o) => asked.has(normCode(o.mo)));
  const missing = i.mos.filter((mo) => !known.some((o) => normCode(o.mo) === normCode(mo)));
  if (missing.length) return { error: `Not a transformer order of this BOM in the registry: ${missing.join(", ")}.` } as const;
  const typed = [
    ...(i.perUnit ?? []).map((p) => ({ code: normCode(p.code), value: p.qty as number | null })),
    ...(i.clear ?? []).map((c) => ({ code: normCode(c), value: null })),
  ];
  const err = specError(typed);
  if (err) return { error: err } as const;
  const lines = specLinesOf({ bomLines: it.bom?.lines ?? [], orders: known }, typed.map((t) => ({ code: t.code, name: "" })));
  // as the 🧱: only a code typed in that is neither on the BOM nor set before must look like a material code
  const badCode = typed.map((t) => (lines.some((l) => l.code === t.code && (l.onBom || l.set)) ? null : extraCodeError(t.code))).find(Boolean);
  if (badCode) return { error: badCode } as const;
  const now = (code: string) => { const l = lines.find((x) => x.code === code); return !l ? "—" : l.mixed ? "mixed" : l.value === null ? "—" : fmtQty(l.value); };
  // a code neither on the BOM nor set before: its name, as the 🧱 keeps one typed in — and
  // whether the app has ever seen it
  const fresh = typed.filter((t) => t.value !== null && !lines.some((l) => l.code === t.code && (l.onBom || l.set)));
  const knownCodes = fresh.length ? new Map((await knownMaterialList()).map((c) => [normCode(c.code), c.name])) : new Map<string, string>();
  const names = Object.fromEntries(fresh.filter((t) => knownCodes.get(t.code)).map((t) => [t.code, knownCodes.get(t.code)!]));
  const unseen = fresh.filter((t) => !knownCodes.has(t.code)).map((t) => t.code);
  return { it, known, typed, now, names, unseen } as const;
}

export const setMoMaterialTool: WriteTool<SetInput> = {
  kind: "write",
  name: "set_mo_material",
  title: "Set the material of orders",
  description:
    "Set the material a component takes PER UNIT on the MOs named — what the 🧱's Save does (needs the person's \"Material — actual\" key): every code in perUnit takes that figure on every MO named, a code in clear loses its figure (not set), and every other code stays as it is. " +
    "One MO, or all the MOs of a BOM at once; to give some MOs other figures, call it once per group. What is already closed keeps the material it was closed with (closings in get_mo_material). A code not on the BOM (a substitute) may be set too. Read get_mo_material first. Undoable: the figures it changed are put back.",
  area: "material",
  risk: "high",
  tabs: ["tracker"],
  schema: {
    type: "object",
    additionalProperties: false,
    required: ["mos", "item"],
    properties: {
      mos: { type: "array", minItems: 1, maxItems: 50, items: { type: "string", minLength: 3, maxLength: 64 }, description: "The MOs (PF01/MO/…) of ONE BOM that take these figures — the others are left as they are." },
      item: { type: "string", enum: [...MO_MATERIAL_ITEMS], description: "The component: CF core frame, TC top cover, TN tank, CB cable box, AR arrester, MB mono box." },
      perUnit: { type: "array", maxItems: 60, items: { type: "object", additionalProperties: false, required: ["code", "qty"], properties: { code: { type: "string", minLength: 3, maxLength: 64, description: "The material code, e.g. C-SHR-005." }, qty: { type: "number", minimum: 0, maximum: 100000, description: "What ONE unit takes (0 = none used)." } } }, description: "The figures per unit the person gave." },
      clear: { type: "array", maxItems: 60, items: { type: "string", minLength: 3, maxLength: 64 }, description: "Material codes whose figure is taken off (not set)." },
    },
  },
  async describe(i, ctx) {
    if (!hasPerm(ctx.user, MATERIAL_ACTUAL_PERM)) return { error: NO_RIGHT };
    const p = await planSet(i);
    if ("error" in p) return { error: p.error as string };
    return {
      title: `${p.it.product}: material per unit on ${p.known.length === 1 ? p.known[0].mo : `${p.known.length} MOs`}`,
      summary: `Set the material of ${p.it.product} on ${p.known.map((o) => o.mo).join(", ")}: ${p.typed.map((t) => `${t.code} ${t.value === null ? "cleared" : `${fmtQty(t.value)}/unit`}`).join(", ")}. What is closed already keeps its material.${p.unseen.length ? ` ${p.unseen.join(", ")} is on no BOM nor entry yet.` : ""}`,
      changes: p.typed.map((t) => ({ label: `${t.code} per unit`, before: p.now(t.code), after: t.value === null ? "not set" : fmtQty(t.value) })),
      snapshot: p.known.map((o) => ({ mo: o.mo, perUnit: o.spec.map((x) => [x.code, x.perUnit]) })),
    };
  },
  async execute(i) {
    const p = await planSet(i);
    if ("error" in p) return { ok: false, error: p.error as string };
    const r = await setMoMaterialAction({ mos: p.known.map((o) => o.mo), item: i.item, lines: p.typed, names: p.names });
    if (!r.ok) return { ok: false, error: r.error };
    return {
      ok: true,
      message: r.changed === 0 ? "Those figures were set already — nothing changed." : `Set ${p.it.product} on ${r.mos.length === 1 ? r.mos[0] : `${r.mos.length} MOs`}.`,
      // the undo puts back exactly what the save changed, as it read it under the lock
      ...(r.changed > 0 ? { undo: { tool: "undo_set_mo_material", input: { item: i.item, before: JSON.stringify(r.before) } } } : {}),
    };
  },
};

/** The undo of set_mo_material: the figures it changed, put back. */
export const undoSetMoMaterialTool: WriteTool<{ item: string; before: string }> = {
  kind: "write",
  name: "undo_set_mo_material",
  title: "Put the material figures back",
  description: "Puts back the figures a set_mo_material changed — its undo.",
  internal: true,
  area: "material",
  risk: "high",
  schema: { type: "object", additionalProperties: false, required: ["item", "before"], properties: { item: { type: "string", enum: [...MO_MATERIAL_ITEMS] }, before: { type: "string", maxLength: 100_000 } } },
  async describe(i, ctx) {
    if (!hasPerm(ctx.user, MATERIAL_ACTUAL_PERM)) return { error: NO_RIGHT };
    const before = parseBefore(i.before);
    if (!before) return { error: "Nothing to put back." };
    return {
      title: `Put back ${before.length} material figure${before.length === 1 ? "" : "s"}`,
      summary: `Put back ${before.map((b) => `${b.mo} ${b.code} ${b.perUnit === null ? "not set" : fmtQty(b.perUnit)}`).join(", ")}.`,
      changes: before.map((b) => ({ label: `${b.mo} ${b.code}`, before: "now", after: b.perUnit === null ? "not set" : fmtQty(b.perUnit) })),
      snapshot: before,
    };
  },
  async execute(i, ctx) {
    if (!hasPerm(ctx.user, MATERIAL_ACTUAL_PERM)) return { ok: false, error: NO_RIGHT };
    const before = parseBefore(i.before);
    if (!before) return { ok: false, error: "Nothing to put back." };
    await restoreMoMaterial(i.item, before, ctx.user);
    return { ok: true, message: "The figures are put back." };
  },
};

/** set_mo_material's undo input, checked — every line or nothing. */
export function parseBefore(raw: string): MoMaterialFigureBefore[] | null {
  try {
    const v = JSON.parse(raw) as unknown;
    if (!Array.isArray(v) || v.length === 0 || v.length > 2000) return null;
    const out = v.flatMap((x) => {
      const o = (x ?? {}) as { mo?: unknown; code?: unknown; perUnit?: unknown; name?: unknown; bomPerUnit?: unknown };
      if (typeof o.mo !== "string" || typeof o.code !== "string") return [];
      if (o.perUnit !== null && (typeof o.perUnit !== "number" || !Number.isFinite(o.perUnit) || o.perUnit < 0)) return [];
      const bomPerUnit = typeof o.bomPerUnit === "number" && Number.isFinite(o.bomPerUnit) && o.bomPerUnit >= 0 ? o.bomPerUnit : 0;
      return [{ mo: o.mo.slice(0, 64), code: o.code.slice(0, 64), perUnit: o.perUnit as number | null, name: typeof o.name === "string" ? o.name.slice(0, 120) : "", bomPerUnit }];
    });
    return out.length === v.length ? out : null;
  } catch {
    return null;
  }
}

// ------------------------------------------------------------ remove old entries

const NO_REMOVE_RIGHT = "Removing a material entry needs \"Material — remove an entry\" — the owner ticks it on Users & Permissions.";

interface RemoveInput {
  ids: number[];
}

export const removeMoMaterialTool: WriteTool<RemoveInput> = {
  kind: "write",
  name: "remove_mo_material",
  title: "Remove old material entries",
  description: "Remove entries typed by hand before the figures per order (the Material tab, Source: typed — their ids from it): each is kept, marked removed with who removed it. A closed quantity is never removed. Needs \"Material — remove an entry\". To change the figures, use set_mo_material.",
  area: "material",
  risk: "destructive",
  tabs: ["tracker"],
  schema: { type: "object", additionalProperties: false, required: ["ids"], properties: { ids: { type: "array", minItems: 1, maxItems: 50, items: { type: "integer", minimum: 1 }, description: "The entries' ids." } } },
  async describe(i, ctx) {
    if (!hasPerm(ctx.user, MATERIAL_REMOVE_PERM)) return { error: NO_REMOVE_RIGHT };
    const rows = await prisma.moMaterialEntry.findMany({ where: { id: { in: [...i.ids] } }, select: { id: true, mo: true, item: true, units: true, voidedAt: true, source: true } });
    const gone = i.ids.filter((id) => !rows.some((r) => r.id === id && !r.voidedAt && r.source === "typed"));
    if (gone.length) return { error: `No live typed entry ${gone.join(", ")} — a closing is never removed.` };
    return {
      title: `Remove ${rows.length} material entr${rows.length === 1 ? "y" : "ies"}`,
      summary: `Remove ${rows.map((r) => `${r.mo} ${r.item} ×${fmtQty(r.units)}`).join(", ")} — kept, marked removed.`,
      changes: rows.map((r) => ({ label: `${r.mo} ${r.item}`, before: `${fmtQty(r.units)} units`, after: "removed" })),
      snapshot: rows.map((r) => ({ id: r.id, units: r.units })),
    };
  },
  async execute(i) {
    for (const id of i.ids) {
      const r = await removeMoMaterialEntryAction(id);
      if (!r.ok) return { ok: false, error: r.error };
    }
    return { ok: true, message: `Removed ${i.ids.length} entr${i.ids.length === 1 ? "y" : "ies"}.` };
  },
};

// ------------------------------------------------------------ fill the blanks from the BOM

interface FillInput {
  mos: string[];
  item: string;
}

/** Each order named with the BOM codes it has no figure for — grouped by
 *  the same blanks, as one save each (a save gives every MO named the same
 *  figures, so an order with that code set already is never in it). */
async function planFill(i: FillInput) {
  const view = await getMoMaterial(i.mos, [i.item]);
  const it = view.items.find((x) => x.item === i.item);
  if (!it) return { error: `${i.item} has no material part of its own for these MOs.` } as const;
  const asked = new Set(i.mos.map(normCode));
  const known = it.orders.filter((o) => asked.has(normCode(o.mo)));
  const missingMos = i.mos.filter((mo) => !known.some((o) => normCode(o.mo) === normCode(mo)));
  if (missingMos.length) return { error: `Not a transformer order of this BOM in the registry: ${missingMos.join(", ")}.` } as const;
  if (!it.bom || it.bom.lines.length === 0) return { error: `${it.product} has no BOM kept — set the figures with set_mo_material.` } as const;
  const groups = new Map<string, { mos: string[]; lines: { code: string; value: number }[] }>();
  for (const o of known) {
    const blanks = orderMaterialCheck(it.bom.lines, o.spec).missing;
    if (blanks.length === 0) continue;
    const key = blanks.map((b) => b.code).join("|");
    const g = groups.get(key) ?? { mos: [], lines: blanks.map((b) => ({ code: b.code, value: b.bomPerUnit })) };
    g.mos.push(o.mo);
    groups.set(key, g);
  }
  if (groups.size === 0) return { error: `Every BOM code of ${it.product} has a figure on ${known.length === 1 ? known[0].mo : "these MOs"} already — nothing blank to fill.` } as const;
  return { it, known, groups: [...groups.values()] } as const;
}

export const fillMoMaterialFromBomTool: WriteTool<FillInput> = {
  kind: "write",
  name: "fill_mo_material_from_bom",
  title: "Fill the blank material from the BOM",
  description:
    "Fix a yellow or red 🧱: on every MO named, each code of the component's BOM that has NO figure yet takes the BOM's own figure per unit (get_mo_material's missingFromBom) — a figure already set, 0 included, stays as it is, and a code not on the BOM is not touched. Needs \"Material — actual\". What is closed already keeps its material. When the person says what was really used, set those figures with set_mo_material instead. Undoable: the figures it set are taken off again.",
  area: "material",
  risk: "high",
  tabs: ["tracker"],
  schema: {
    type: "object",
    additionalProperties: false,
    required: ["mos", "item"],
    properties: {
      mos: { type: "array", minItems: 1, maxItems: 50, items: { type: "string", minLength: 3, maxLength: 64 }, description: "The MOs (PF01/MO/…) of ONE BOM to fill." },
      item: { type: "string", enum: [...MO_MATERIAL_ITEMS], description: "The component: CF core frame, TC top cover, TN tank, CB cable box, AR arrester, MB mono box." },
    },
  },
  async describe(i, ctx) {
    if (!hasPerm(ctx.user, MATERIAL_ACTUAL_PERM)) return { error: NO_RIGHT };
    const p = await planFill(i);
    if ("error" in p) return { error: p.error as string };
    const mos = p.groups.flatMap((g) => g.mos);
    return {
      title: `${p.it.product}: fill the blank material from the BOM on ${mos.length === 1 ? mos[0] : `${mos.length} MOs`}`,
      summary: `Give ${p.it.product} on ${mos.join(", ")} the BOM's figure for every BOM code still blank: ${p.groups.map((g) => g.lines.map((l) => `${l.code} ${fmtQty(l.value)}/unit`).join(", ") + (p.groups.length > 1 ? ` (${g.mos.join(", ")})` : "")).join("; ")}. Figures already set stay.`,
      changes: p.groups.flatMap((g) => g.lines.map((l) => ({ label: `${l.code} per unit${p.groups.length > 1 || g.mos.length < p.known.length ? ` · ${g.mos.join(", ")}` : ""}`, before: "not set", after: fmtQty(l.value) }))),
      snapshot: p.known.map((o) => ({ mo: o.mo, perUnit: o.spec.map((x) => [x.code, x.perUnit]) })),
    };
  },
  async execute(i, ctx) {
    const p = await planFill(i);
    if ("error" in p) return { ok: false, error: p.error as string };
    const before: MoMaterialFigureBefore[] = [];
    let changed = 0;
    for (const g of p.groups) {
      const r = await setMoMaterialAction({ mos: g.mos, item: i.item, lines: g.lines });
      if (!r.ok) {
        // a failed change keeps no undo: what was filled before the refusal is put back at once
        if (before.length) await restoreMoMaterial(i.item, before, ctx.user);
        return { ok: false, error: before.length ? `${r.error} — nothing was filled (the MOs done before it were put back).` : r.error };
      }
      before.push(...r.before);
      changed += r.changed;
    }
    const mos = p.groups.flatMap((g) => g.mos);
    return {
      ok: true,
      message: changed === 0 ? "Those figures were set already — nothing changed." : `Filled ${p.it.product}'s blank BOM codes on ${mos.length === 1 ? mos[0] : `${mos.length} MOs`}.`,
      ...(changed > 0 ? { undo: { tool: "undo_set_mo_material", input: { item: i.item, before: JSON.stringify(before) } } } : {}),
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
    "The material codes the 🧱 suggests when one not on the BOM is typed in — every code a BOM or a figure set has carried, with its name — matched by code or name (\"stainless 5\", \"T-SSS\"; every word must match). Use it before set_mo_material with a substitute, so the code is one already on a BOM read or an entry (a code typed in by hand may be mistyped). Up to 30, best match first.",
  tabs: ["tracker"],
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
    return { ok: true, text: JSON.stringify({ query: i.query, found: hits.length, codes: hits.slice(0, CODES_MAX) }) };
  },
};

export const MO_MATERIAL_TOOLS = [getMoMaterialTool, setMoMaterialTool, undoSetMoMaterialTool, fillMoMaterialFromBomTool, findMaterialCodesTool, removeMoMaterialTool] as const;
