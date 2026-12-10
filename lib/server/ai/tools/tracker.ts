import "server-only";
import { orderHref } from "@/lib/domain/links";
import { canSeePath } from "@/lib/domain/tabs";
import { engineTracker } from "@/lib/server/tracking";
import { ITEMS, isPaintExempt } from "@/lib/domain/constants";
import { lvStepOf, rowsOfLine } from "@/lib/domain/lv";
import { LINE_LABEL, PRODUCT_LINES, isBoxLine, type ProductLine } from "@/lib/domain/lines";
import { lvItemLabel, partPerBox } from "@/lib/domain/meterBox";
import { type ReadTool } from "./types";

// The Plan Tracker for the assistant: the orders as the tracker computes
// them (since D208 the tracking engine's plans, as the Plan Tracker shows them). Read only: nothing on an order is
// changed from the tracker (its numbers are recorded with Read papers).

const MO = { type: "string", minLength: 1, maxLength: 60, description: "The MO number exactly as on the plan (e.g. PF01/MO/12345)." } as const;
const MOS = (max: number) => ({ type: "array", items: MO, minItems: 1, maxItems: max, description: "MO numbers exactly as on the plan." }) as const;

/** The Plan Tracker's rows exactly as the screen has them (app/tracker/page.tsx): the tracking engine's plans (D208);
 *  none while nothing is recorded in the app. */
export const screenRows = {
  tr: async () => (await engineTracker())?.tr ?? [],
  lv: async () => (await engineTracker())?.lv ?? [],
};

const uniq = (xs: readonly string[]) => [...new Set(xs.map((x) => x.trim()).filter(Boolean))];

// ---------------------------------------------------------------- reading

interface GetOrdersInput {
  mos?: string[];
  bom?: string;
  line?: ProductLine;
}

export const getOrders: ReadTool<GetOrdersInput> = {
  kind: "read",
  name: "get_orders",
  cacheable: true,
  title: "Reading the orders on the tracker",
  description:
    "The orders exactly as the Plan Tracker computes them: status, hold, priority, required quantity, the qty a plan import is holding back, plan months, the spec columns, and per component what is cut, welded, shot blasted, painted (never the core frame) and delivered, what is made outside (OSP), which components the order does not need, and how many complete sets are done and left. An LV order made part by part lists its parts' own stages; a meter box's Box assy (BOX) and Bottom cover assy (BTM) are pressed after their punch, so they carry punching (the punched) and pressing (the pressed — what bending can take). Give MO numbers or a BOM.",
  schema: {
    type: "object",
    properties: {
      mos: { ...MOS(60) },
      bom: { type: "string", minLength: 1, maxLength: 60, description: "A BOM — every order on it." },
      line: { type: "string", enum: [...PRODUCT_LINES], description: "TR transformers, LV panels (USS / PSS) or MB meter boxes; defaults to the line selected beside this chat." },
    },
    additionalProperties: false,
  },
  parse: (r) => {
    const i = r as GetOrdersInput;
    if (!i.mos?.length && !i.bom) return "Give the MO numbers or a BOM.";
    return { mos: i.mos ? uniq(i.mos) : undefined, bom: i.bom?.trim().toUpperCase(), line: i.line };
  },
  async run(i, ctx) {
    const want = (mo: string, bom: string) => (i.mos ? i.mos.includes(mo) : true) && (i.bom ? bom.toUpperCase() === i.bom : true);
    const line = i.line ?? ctx.line ?? "TR";
    // each line's Plan Tracker is a screen of its own (as get_tracker_summary)
    if (!canSeePath(ctx.hidden, "/tracker", line)) return { ok: false, text: `The ${LINE_LABEL[line]} Plan Tracker is not opened for this person.` };
    if (isBoxLine(line)) {
      const rows = rowsOfLine(await screenRows.lv(), line).filter((r) => want(r.mo, r.bom));
      if (rows.length === 0) return { ok: true, text: `No ${line} order matches (the other lines are asked with their own line).` };
      return {
        ok: true,
        links: rows.slice(0, 20).map((r) => ({ label: `${r.mo} · ${r.bom}`, href: orderHref({ mo: r.mo, line }) })),
        text: JSON.stringify(rows.slice(0, 60).map((r) => ({
          mo: r.mo, bom: r.bom, soi: r.soi, product: r.product, status: r.status,
          onHold: r.hold.onHold ? { note: r.hold.holdNote, by: r.hold.holdBy, since: r.hold.holdSinceISO } : null,
          priority: r.priority, required: r.state.required,
          done: { punching: r.state.punch, bending: r.state.bend, painting: r.state.paint, delivered: r.state.delivered },
          // made part by part (a meter box, a USS panel): the whole stands where its slowest part does
          ...(r.parts ? {
            madeOf: r.mbKind === "D" ? "double meter box" : r.mbKind === "S" ? "single meter box" : "USS panel (skid + case)",
            // a part pressed after its punch carries both steps of punching: the punched and the pressed;
            // a part's figures are its own pieces — its required the order's times what one box takes of it
            parts: Object.fromEntries(r.parts.map((p) => [p.part, { name: lvItemLabel(p.item, r.mbKind), perBox: partPerBox(p.part), required: p.state.required, punching: lvStepOf(p.state, "Punching"), ...(p.state.punched === undefined ? {} : { pressing: p.state.punch }), bending: p.state.bend, painting: p.state.paint }])),
          } : {}),
          complete: r.complete, remaining: r.remaining, months: r.months,
        }))),
      };
    }
    const rows = (await screenRows.tr()).filter((r) => want(r.mo, r.bom));
    if (rows.length === 0) return { ok: true, text: "No transformer order matches (for panels ask with line LV, for meter boxes line MB)." };
    return {
      ok: true,
      links: rows.slice(0, 20).map((r) => ({ label: `${r.mo} · ${r.bom}`, href: orderHref({ mo: r.mo, line: "TR" }) })),
      text: JSON.stringify(rows.slice(0, 60).map((r) => {
        const items: Record<string, Record<string, number>> = {};
        const notNeeded: string[] = [];
        for (const it of ITEMS) {
          const c = r.items[it];
          if (!c.eligible || c.excluded) {
            notNeeded.push(it);
            continue;
          }
          items[it] = {
            cut: c.cut, welded: c.weld,
            shotBlasted: c.shp,
            ...(isPaintExempt(it) ? {} : { painted: c.paint }),
            delivered: c.delivered,
            ...(c.osp ? { madeOutside: c.osp } : {}),
          };
        }
        return {
          mo: r.mo, bom: r.bom, soi: r.soi, kva: r.kva, status: r.status,
          onHold: r.hold.onHold ? { note: r.hold.holdNote, by: r.hold.holdBy, since: r.hold.holdSinceISO } : null,
          priority: r.priority, urgent: r.urgent, required: r.required,
          ...(r.pendingQty ? { pendingQty: r.pendingQty } : {}),
          months: r.months,
          specs: { fins: r.fins, colorRal: r.colorRal, crcSize: r.crcSize, sfm: r.sfm },
          items, notNeeded, completeSets: r.complete, setsLeft: r.remaining,
        };
      })),
    };
  },
};

export const TRACKER_TOOLS = [getOrders] as const;
