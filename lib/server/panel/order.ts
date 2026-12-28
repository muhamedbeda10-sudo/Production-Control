import "server-only";
import type { User } from "@prisma/client";
import { addDaysISO } from "@/lib/domain/dateSlicer";
import type { ProductLine } from "@/lib/domain/lines";
import { lineParam } from "@/lib/domain/lines";
import { canSeePath } from "@/lib/domain/tabs";
import type { PageDay } from "@/lib/domain/pageDay";
import { userCan } from "@/lib/server/access";
import { hiddenTabsOf } from "@/lib/server/auth";
import { factStagesOf } from "@/lib/server/facts";
import { getActiveLine } from "@/lib/server/line";
import { orderPage, type OrderFinish, type OrderPage } from "@/lib/server/orderPage";
import { orderNamed } from "@/lib/server/tracking";
import type { DayStage } from "@/lib/tracking/panelSays";

// One order (or a BoM's orders) beside another page (ADR 0145): the order page's own read, whole. Its days come on their
// own press, off the stored facts.

export interface OrderPanel {
  kind: "order"; line: ProductLine; day: string;
  page: Omit<OrderPage, "one"> & { one: Omit<NonNullable<OrderPage["one"]>, "group"> | null };
  can: { note: boolean; ask: boolean; map: boolean; record: boolean };
}

/** What an address names: the order as the plan writes it on its own line, whatever line the address says, or the BoM. */
async function named(q: URLSearchParams): Promise<{ of: { mo: string } | { bom: string }; line: ProductLine }> {
  const mo = (q.get("mo") ?? "").trim(), own = mo ? await orderNamed(mo) : null;
  return { of: mo ? { mo: own?.mo ?? mo } : { bom: (q.get("bom") ?? "").trim() }, line: own?.line ?? lineParam(q.get("line")) ?? await getActiveLine() };
}

export async function orderPanel(q: URLSearchParams, d: PageDay, user: User): Promise<OrderPanel | null> {
  const { of, line } = await named(q), read = await orderPage(line, of, d.day, { closeout: canSeePath(hiddenTabsOf(user), "/handover") });
  if (!read) return null;
  const { one, ...page } = read.page;
  // the group's rows are the full page's table alone
  const small = one && { rows: one.rows, needs: one.needs, finish: one.finish, outside: one.outside, programs: one.programs, countedTo: one.countedTo, handover: one.handover };
  return {
    kind: "order", line, day: d.day, page: { ...page, one: small },
    can: { note: userCan(user, "report.delays") && d.days.includes(d.day), ask: userCan(user, "orders.ask", line) && d.day === d.newest, map: userCan(user, "partsMap.edit", line), record: userCan(user, "papers.record") && d.day === d.newest },
  };
}

/** The expected finish, waited for: the panel asks for it when it opened without it. */
export async function orderFinish(q: URLSearchParams, d: PageDay): Promise<OrderFinish | null> {
  const { of, line } = await named(q), read = await orderPage(line, of, d.day, { closeout: false });
  return read && (read.page.finish ?? await read.later);
}

/** How far back the days go. */
const DAYS_BACK = 27;
/** An order as each recorded day of the last weeks left it. */
export async function orderDays(q: URLSearchParams, d: PageDay): Promise<{ days: string[]; rows: DayStage[] }> {
  const { of } = await named(q), rows = "mo" in of ? await factStagesOf(of.mo, addDaysISO(d.day, -DAYS_BACK), d.day) : [];
  const out = rows.map((r) => ({ day: r.day.toISOString().slice(0, 10), component: r.component, stage: r.stage, done: r.done }));
  return { days: [...new Set(out.map((r) => r.day))], rows: out };
}
