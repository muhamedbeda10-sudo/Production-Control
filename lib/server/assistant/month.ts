import "server-only";
import { prisma } from "@/lib/db";
import { factoryDayISO, parseISODate } from "@/lib/domain/dates";
import { monthState, type MonthState } from "@/lib/domain/assistant/money";
import type { Why } from "@/lib/domain/assistant/answer";
import { connected } from "./provider";

// What the assistant costs this month against its limit (ADR 0142), and why it cannot answer now.

export interface Month { spent: number; most: number; asks: number; state: MonthState; blocked: Why | null }

const dayOf = (now: Date): Date => parseISODate(factoryDayISO(now))!;

export async function monthOf(now = new Date()): Promise<Month> {
  const day = dayOf(now), first = new Date(Date.UTC(day.getUTCFullYear(), day.getUTCMonth(), 1));
  const [setup, sum] = await Promise.all([
    prisma.assistantSetup.findUniqueOrThrow({ where: { id: 1 } }),
    prisma.assistantSpend.aggregate({ where: { day: { gte: first } }, _sum: { cost: true, asks: true } }),
  ]);
  const spent = Number(sum._sum.cost ?? 0), most = Number(setup.monthMost), state = monthState(spent, most);
  return { spent, most, asks: sum._sum.asks ?? 0, state, blocked: !connected() ? "off" : state === "reached" ? "month" : null };
}

/** Counted after every step, also of a question that was stopped. */
export async function spend(cost: number, asks: number, now = new Date()): Promise<void> {
  const day = dayOf(now);
  await prisma.assistantSpend.upsert({ where: { day }, create: { day, cost, asks }, update: { cost: { increment: cost }, asks: { increment: asks } } });
}

/** What the provider last refused for (`key`, `credit`, `limit`), or "" once it takes a question again. */
export async function trouble(why: "" | "key" | "credit" | "limit"): Promise<void> {
  await prisma.assistantSetup.updateMany({ where: { id: 1, trouble: { not: why } }, data: { trouble: why } });
}
