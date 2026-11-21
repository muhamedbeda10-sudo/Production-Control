import { redirect } from "next/navigation";
import { prisma } from "@/lib/db";
import { getCurrentUser } from "@/lib/server/auth";
import { getAiSettings, hasApiKey, todayStart } from "@/lib/server/ai/access";
import { monthStart } from "@/lib/domain/ai";
import { AiAdmin } from "@/components/AiAdmin";
import { schedulerStatus } from "@/lib/server/scheduler";

export const metadata = { title: "AI assistant settings — ATC" };
export const dynamic = "force-dynamic";
// The AI assistant's settings — the owner's alone: the Claude API key, the
// chat's model and how hard it thinks, who may use it and how much each may
// spend a day and a month, what it was asked and what it cost — and the
// app's clock.
export default async function AiAdminPage() {
  const me = await getCurrentUser();
  if (!me) redirect("/login");
  if (!me.isOwner) redirect("/");

  const now = new Date();
  const from = monthStart(now);
  const today = todayStart(now);
  const lastFrom = monthStart(new Date(from.getTime() - 86_400_000));
  const [s, users, access, byUser, byUserToday, plant, plantToday, lastMonth, recent] = await Promise.all([
    getAiSettings(),
    prisma.user.findMany({ orderBy: [{ isOwner: "desc" }, { active: "desc" }, { name: "asc" }], select: { id: true, name: true, email: true, isOwner: true, active: true } }),
    prisma.aiAccess.findMany(),
    prisma.aiUsage.groupBy({ by: ["userId"], where: { at: { gte: from } }, _sum: { costUsd: true }, _count: { _all: true }, _max: { at: true } }),
    prisma.aiUsage.groupBy({ by: ["userId"], where: { at: { gte: today } }, _sum: { costUsd: true } }),
    prisma.aiUsage.aggregate({ where: { at: { gte: from } }, _sum: { costUsd: true }, _count: { _all: true } }),
    prisma.aiUsage.aggregate({ where: { at: { gte: today } }, _sum: { costUsd: true }, _count: { _all: true } }),
    prisma.aiUsage.aggregate({ where: { at: { gte: lastFrom, lt: from } }, _sum: { costUsd: true } }),
    prisma.aiUsage.findMany({ orderBy: { at: "desc" }, take: 60, include: { user: { select: { name: true } } } }),
  ]);
  const clock = await schedulerStatus();
  const accessOf = new Map(access.map((a) => [a.userId, a]));
  const usageOf = new Map(byUser.map((u) => [u.userId, u]));
  const todayOf = new Map(byUserToday.map((u) => [u.userId, u._sum.costUsd ?? 0]));

  return (
    <AiAdmin
      clock={clock}
      data={{
        hasKey: hasApiKey(),
        enabled: s.enabled,
        chat: { model: s.chatModel, effort: s.chatEffort },
        plantCap: s.monthlyUsd,
        plantDayCap: s.dailyUsd,
        maxCalls: s.maxCalls,
        plantSpent: plant._sum.costUsd ?? 0,
        plantQuestions: plant._count._all,
        plantSpentToday: plantToday._sum.costUsd ?? 0,
        plantQuestionsToday: plantToday._count._all,
        lastMonthSpent: lastMonth._sum.costUsd ?? 0,
        updatedBy: s.updatedBy,
        users: users.map((u) => {
          const a = accessOf.get(u.id);
          const used = usageOf.get(u.id);
          return {
            id: u.id,
            name: u.name,
            email: u.email,
            isOwner: u.isOwner,
            active: u.active,
            enabled: u.isOwner || !!a?.enabled,
            monthlyUsd: a?.monthlyUsd ?? 0,
            dailyUsd: a?.dailyUsd ?? 0,
            spent: used?._sum.costUsd ?? 0,
            spentToday: todayOf.get(u.id) ?? 0,
            questions: used?._count._all ?? 0,
            lastAt: used?._max.at?.toISOString() ?? null,
          };
        }),
        recent: recent.map((r) => ({
          id: r.id,
          at: r.at.toISOString(),
          who: r.user?.name ?? "(deleted account)",
          question: r.question,
          model: r.model,
          queries: r.queries,
          tokens: r.inputTokens + r.cacheReadTokens + r.cacheWriteTokens + r.outputTokens,
          costUsd: r.costUsd,
          error: r.error,
          running: !r.finishedAt,
          totalMs: r.totalMs,
          firstTokenMs: r.firstTokenMs,
        })),
      }}
    />
  );
}
