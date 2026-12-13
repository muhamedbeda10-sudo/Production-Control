import "server-only";
import { cache } from "react";
import type { AiSettings, User } from "@prisma/client";
import { prisma } from "@/lib/db";
import { audited } from "@/lib/server/audited";
import { aiDecision, aiVisible, monthStart, type AiDeny } from "@/lib/domain/ai";
import { factoryDayISO, factoryDayStart } from "@/lib/domain/dates";

// Who may use the assistant and how much of the month is left — read fresh
// on every question, so a switch or a cap the owner changes holds at once.

/** The settings row (the migration makes it; a database without it gets one). */
export async function getAiSettings(): Promise<AiSettings> {
  return (await prisma.aiSettings.findUnique({ where: { id: 1 } })) ?? prisma.aiSettings.create({ data: { id: 1 } });
}

/** A person's access and allowances, as the owner sets them; the change goes in the audit log (AiAccess has no `id`
 *  for the trigger, so it is logged here: lib/server/audited.ts). Fields left out keep their value. */
const ALLOWANCE = { enabled: true, monthlyUsd: true, dailyUsd: true } as const;
export async function saveAiAccess(userId: number, set: { enabled: boolean; monthlyUsd: number; dailyUsd?: number }): Promise<void> {
  await prisma.$transaction(async (tx) => {
    const was = await tx.aiAccess.findUnique({ where: { userId }, select: ALLOWANCE });
    const now = await tx.aiAccess.upsert({ where: { userId }, create: { userId, ...set }, update: set, select: { ...ALLOWANCE, user: { select: { email: true } } } });
    const { user, ...after } = now;
    await audited(tx, { entity: "AiAccess", id: userId, action: was ? "update" : "insert", subject: user.email, before: was, after });
  });
}

/** The Claude API key — from the server's ANTHROPIC_API_KEY setting, never
 *  from the database and never to a browser. */
export function apiKeyOf(): string | null {
  return process.env.ANTHROPIC_API_KEY?.trim() || null;
}

/** Whether the server has a Claude API key set. */
export function hasApiKey(): boolean {
  return apiKeyOf() !== null;
}

/** US dollars spent since a moment — by one person, or by everyone. */
async function spendSince(from: Date, userId?: number): Promise<number> {
  const agg = await prisma.aiUsage.aggregate({
    _sum: { costUsd: true },
    where: { at: { gte: from }, ...(userId !== undefined ? { userId } : {}) },
  });
  return agg._sum.costUsd ?? 0;
}

/** US dollars spent this calendar month — by one person, or by everyone. */
export function monthSpend(userId?: number, now = new Date()): Promise<number> {
  return spendSince(monthStart(now), userId);
}

/** The first instant of today on the factory clock — where the daily caps count from. */
export function todayStart(now = new Date()): Date {
  return factoryDayStart(factoryDayISO(now))!;
}

/** US dollars spent today (the factory day) — by one person, or by everyone. */
export function daySpend(userId?: number, now = new Date()): Promise<number> {
  return spendSince(todayStart(now), userId);
}

export interface AiStatus {
  visible: boolean;
  ok: boolean;
  reason: AiDeny | null;
  userSpent: number;
  /** The person's own monthly allowance (0 = none of their own). */
  userCap: number;
  userSpentToday: number;
  /** …and daily one. */
  userDayCap: number;
  plantSpent: number;
  plantCap: number;
  plantSpentToday: number;
  plantDayCap: number;
}

export async function aiStatusFor(user: User): Promise<AiStatus> {
  const now = new Date();
  const [s, access, userSpent, plantSpent, userSpentToday, plantSpentToday] = await Promise.all([
    getAiSettings(),
    prisma.aiAccess.findUnique({ where: { userId: user.id } }),
    monthSpend(user.id, now),
    monthSpend(undefined, now),
    daySpend(user.id, now),
    daySpend(undefined, now),
  ]);
  const gate = {
    isOwner: user.isOwner,
    hasKey: hasApiKey(),
    enabled: s.enabled,
    access: access ? { enabled: access.enabled, monthlyUsd: access.monthlyUsd, dailyUsd: access.dailyUsd } : null,
    userSpent,
    userSpentToday,
    plantSpent,
    plantSpentToday,
    plantCap: s.monthlyUsd,
    plantDayCap: s.dailyUsd,
  };
  const d = aiDecision(gate);
  return {
    visible: aiVisible(gate),
    ok: d.ok,
    reason: d.ok ? null : d.reason,
    userSpent,
    userCap: user.isOwner ? 0 : access?.monthlyUsd ?? 0,
    userSpentToday,
    userDayCap: user.isOwner ? 0 : access?.dailyUsd ?? 0,
    plantSpent,
    plantCap: s.monthlyUsd,
    plantSpentToday,
    plantDayCap: s.dailyUsd,
  };
}

/** The assistant's settings, and whether the assistant is on for this account: the gate an approved card and the
 *  API (ADR 0075) pass. */
export async function assistantFor(user: User): Promise<{ on: boolean; settings: AiSettings }> {
  const [settings, access] = await Promise.all([getAiSettings(), prisma.aiAccess.findUnique({ where: { userId: user.id } })]);
  return { on: aiVisible({ isOwner: user.isOwner, hasKey: hasApiKey(), enabled: settings.enabled, access }), settings };
}

/** Whether the AI button shows in this person's menu — one small read per
 *  page, cached for the request. */
export const aiVisibleFor = cache(async (user: User): Promise<boolean> => {
  try {
    const [s, access] = await Promise.all([
      prisma.aiSettings.findUnique({ where: { id: 1 }, select: { enabled: true } }),
      user.isOwner ? null : prisma.aiAccess.findUnique({ where: { userId: user.id }, select: { enabled: true } }),
    ]);
    return aiVisible({ isOwner: user.isOwner, hasKey: hasApiKey(), enabled: !!s?.enabled, access: access ? { enabled: access.enabled, monthlyUsd: 0 } : null });
  } catch (e) {
    // the bar on every page reads this — a failure here only hides the button
    console.error("AI: could not read the assistant's settings", e);
    return false;
  }
});
