import "server-only";
import { prisma } from "@/lib/db";
import { getActiveLine, ledgerItemWhere } from "./line";

export async function getRecentHandover(limit = 60, planNo?: number) {
  // the line on screen's rows only — a panel's log and a tank's never mix
  const line = await getActiveLine();
  return prisma.handoverEntry.findMany({
    where: { ...ledgerItemWhere(line), ...(planNo ? { planNo } : {}) },
    orderBy: [{ date: "desc" }, { id: "desc" }],
    take: limit,
  });
}
