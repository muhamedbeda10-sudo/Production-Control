import "server-only";
import { PRODUCT_LINES, type ProductLine } from "@/lib/domain/lines";
import { callsOf } from "@/lib/domain/orderCalls";
import { threeThings, type Thing } from "@/lib/tracking/threeThings";
import { deptAsks } from "./deptAsks";
import { logError } from "./errorLog";
import { mapOfDay } from "./factoryMap";
import { owedPapers } from "./machinePapers";
import { ordersToCall } from "./ordersToCall";
import { paperDay } from "./tracking";

export interface DayThings { day: string; things: Thing[]; /** What could not be read, so that its silence is not taken for good news. */ failed: Thing["kind"][] }

/** The three things of a day (R033, #1347), for the assistant's opening and its morning summary. The requests are always
 *  read as they stand now. */
export async function dayThings(day: string, lines: readonly ProductLine[] = PRODUCT_LINES): Promise<DayThings> {
  const failed: Thing["kind"][] = [];
  const or = async <T, D>(kind: Thing["kind"], read: Promise<T | null>, none: D): Promise<T | D> => {
    const got = await read.catch((e: unknown) => { logError(`[three things] ${kind} failed`, e); return null; });
    if (got === null) failed.push(kind);
    return got ?? none;
  };
  const asOf = await paperDay(day);
  const [calls, asks, map, papers] = await Promise.all([
    or("late", ordersToCall(day, lines), null), or("ask", deptAsks(), null), or("queue", mapOfDay(day, lines).then((m) => (m.are === "failed" ? null : m.lines)), []), or("paper", owedPapers(asOf), null),
  ]);
  return { day, failed, things: threeThings({ late: calls ? callsOf(calls.feed.rows).late : [], asks: (asks?.rows ?? []).filter((a) => lines.includes(a.line)), map, papers: papers && { day: asOf, missing: papers.missing, machines: papers.machines } }) };
}
