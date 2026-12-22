import "server-only";
import { lateBy } from "@/lib/domain/orderBoard";
import type { PageDay } from "@/lib/domain/pageDay";
import { isCancelledStatus } from "@/lib/domain/closeout";
import { CLOSING_FROM, type ClosingWait } from "@/lib/tracking/closingFeed";
import { paintedNotOnMtr, type PaintedOrder } from "@/lib/tracking/paintedNotOnMtr";
import { prisma } from "@/lib/db";
import { NOT_DONE, getClosedDashboard, getClosingWaits } from "./closeout";
import { duesOf } from "./orderBoard";
import { engineTracker } from "./tracking";

// The Handover page's feed (#1257): the four steps a finished piece goes through on its way out: painted and not on the
// MTR (the day's own run), then the Closing's three: finished and not logged, logged and open, closed on the ERP.

export interface Handover {
  /** Null while there is no tracking data. */ painted: PaintedOrder[] | null;
  /** Finished since the cutover and not on the Closing log yet. */ toLog: ClosingWait[];
  /** On the Closing log and open: its rows, their pieces, and the rows whose ERP number is not typed. */ logged: { rows: number; pieces: number; noNumber: number };
  closed: { pieces: number; rows: number };
}

export async function handoverOf(d: PageDay): Promise<Handover> {
  const [run, waits, open, closed] = await Promise.all([
    engineTracker(d.day), getClosingWaits(),
    prisma.closeoutEntry.findMany({ where: NOT_DONE, select: { qty: true, status: true, closeoutMo: true } }),
    getClosedDashboard({ range: "custom", fromISO: CLOSING_FROM, toISO: d.today }),
  ]);
  const dues = run ? duesOf(run, "TR") : {}, logged = open.filter((r) => !isCancelledStatus(r.status));
  return {
    painted: run && paintedNotOnMtr(run.tr, (mo) => lateBy(dues[mo]?.status ?? "", dues[mo]?.due ?? null, d.day)),
    toLog: waits.filter((w) => w.waiting > 0),
    logged: { rows: logged.length, pieces: logged.reduce((n, r) => n + r.qty, 0), noNumber: logged.filter((r) => !r.closeoutMo.trim()).length },
    closed: { pieces: closed.totals.qty, rows: closed.totals.rows },
  };
}
