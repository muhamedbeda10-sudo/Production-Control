import "server-only";
import { PRODUCT_LINES } from "@/lib/domain/lines";
import { HELD_LABEL } from "@/lib/domain/orderBoard";
import type { Row } from "@/lib/domain/reports/template";
import { prisma } from "@/lib/db";
import { oncePerInputs } from "@/lib/server/perInputs";
import { boardOfRun } from "@/lib/server/orderBoard";
import { ordersToCall } from "@/lib/server/ordersToCall";
import { engineTracker } from "@/lib/server/tracking";
import { sourceRead } from "@/lib/server/reports/view";

// One name for an order's model wherever the assistant reads it (#1328). The person knows an order by its BoM as the
// Orders page writes it; the report sources write it in several ways (an item code, a design, nothing). Here every row
// that is of an order carries the page's own word, and an item code leads to its model.

const text = (v: unknown): string => String(v ?? "").trim();
const up = (v: unknown): string => text(v).toUpperCase();

export interface Models {
  /** An order's number to its model. */ of: ReadonlyMap<string, string>;
  /** An item code to the models it is made as; more than one where the ERP has one code for a family. */ codes: ReadonlyMap<string, readonly string[]>;
}

export const modelsNow = oncePerInputs(async (): Promise<Models> => {
  const [orders, plans, stored] = await Promise.all([
    sourceRead("orders", {}), sourceRead("planLines", {}),
    // the orders that are finished and gone from the plans in force
    prisma.factStage.groupBy({ by: ["mo", "bom", "fg"] }),
  ]);
  const run = orders ? await engineTracker(orders.args.day) : null, of = new Map<string, string>(), codes = new Map<string, Set<string>>();
  if (run) for (const line of PRODUCT_LINES) for (const r of boardOfRun(run, line, orders!.args.day, true).board.rows) if (text(r.bom)) of.set(up(r.mo), text(r.bom));
  for (const r of [...(orders?.rows ?? []), ...(plans?.rows ?? []), ...stored] as Row[]) {
    const bom = text(r.bom) || text(r.fg);
    if (text(r.mo) && bom && !of.has(up(r.mo))) of.set(up(r.mo), bom);
    const model = of.get(up(r.mo)) ?? bom;
    for (const code of [text(r.fg), text(r.bom)]) if (code && model && up(code) !== up(model)) codes.set(up(code), (codes.get(up(code)) ?? new Set()).add(model));
  }
  return { of, codes: new Map([...codes].map(([k, v]) => [k, [...v]])) };
}, 2);

/** What the Orders page says of each open order: the station it waits at and the day it is expected. */
const saidOnPage = oncePerInputs(async (day: string) => {
  const got = await ordersToCall(day, PRODUCT_LINES), feed = got?.later ? await got.later : got?.feed;
  return new Map((feed?.rows ?? []).map((r) => [up(r.mo), { waits: HELD_LABEL[r.held], expected: r.expected }]));
}, 3);

/** The rows of a set with one model an order, and an order's station and expected day as the Orders page has them. */
export async function namedRows(set: string, day: string, rows: readonly Row[]): Promise<Row[]> {
  const [models, page] = await Promise.all([modelsNow(), set === "orders" ? saidOnPage(day) : null]);
  return rows.map((r) => {
    const mo = up(r.mo), bom = models.of.get(mo) ?? (text(r.bom) || text(r.fgBom) || text(r.fg) || null), on = page?.get(mo);
    return { ...r, bom, ...(on && { waitingOn: on.waits, ...(!r.expectedTyped && { expected: on.expected, expectedHow: on.expected ? "computed" : null }) }) };
  });
}
