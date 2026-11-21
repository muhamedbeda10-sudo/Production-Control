import { runAsSystem } from "@/lib/server/auditActor";
import { after } from "next/server";
import { prisma } from "@/lib/db";
import { openJobCount } from "@/lib/server/ai/jobs";
import { getCurrentUser } from "@/lib/server/auth";
import { envTickSecret, tickSecretOk } from "@/lib/server/automations/scheduler";
import { runDueAutomations } from "@/lib/server/automations/runner";
import { REVIEW_KEY } from "@/lib/server/automations/review";

// The automations' clock ticks here (lib/server/automations/scheduler.ts):
// every minute through the day and every quarter hour at night from the
// database's own scheduler, with its secret — or, when
// that is not set up, from a page open in the app (a signed-in person), at
// most once a minute for the whole plant. It answers at once and runs what is
// due after the answer, within the route's time limit; what does not fit
// waits for the next tick.

export const dynamic = "force-dynamic";
export const maxDuration = 300;

/** One tick a minute: the first caller in a minute takes it. */
async function claimMinute(now: Date): Promise<boolean> {
  const r = await prisma.aiSettings.updateMany({
    where: { id: 1, OR: [{ lastTickAt: null }, { lastTickAt: { lt: new Date(now.getTime() - 55_000) } }] },
    data: { lastTickAt: now },
  });
  return r.count === 1;
}

/** Whether pages still need to tick: no scheduler, and something to run —
 *  an automation on, a task's due day to watch, or someone's morning review. A page told no asks again
 *  only rarely. */
async function pagesNeeded(): Promise<boolean> {
  // the server's own cron ticks (AUTOMATIONS_TICK_SECRET) — pages need not
  if (envTickSecret()) return false;
  const s = await prisma.aiSettings.findUnique({ where: { id: 1 }, select: { tickSecretHash: true } });
  if (s?.tickSecretHash) return false;
  if ((await prisma.automation.count({ where: { enabled: true, deletedAt: null } })) > 0) return true;
  // a background job still to run moves a leg each tick
  if ((await openJobCount()) > 0) return true;
  // a task with a due day still to pass reminds its people when it does
  if ((await prisma.task.count({ where: { status: { in: ["open", "in_progress", "returned"] }, dueDate: { not: null }, overdueSentAt: null } })) > 0) return true;
  return (await prisma.user.count({ where: { active: true, perms: { contains: REVIEW_KEY } } })) > 0;
}

export async function POST(request: Request) {
  // the app moved to its own server: a clock still pointed at Vercel runs nothing here
  if (process.env.VERCEL) return Response.json({ error: "The app moved to its own server." }, { status: 410 });
  const fromScheduler = await tickSecretOk(request.headers.get("authorization"));
  if (!fromScheduler && !(await getCurrentUser())) return Response.json({ error: "Not allowed." }, { status: 401 });
  const pages = fromScheduler ? undefined : await pagesNeeded();
  const now = new Date();
  if (!(await claimMinute(now))) return Response.json({ ok: true, ran: false, ...(pages === undefined ? {} : { pages }) }, { status: 202 });
  // leave room inside the time limit for the run in hand to finish
  const deadline = now.getTime() + (maxDuration - 60) * 1000;
  // the clock's work is the app's own, whoever's open page sent this tick: the
  // audit log names it so, not that person (an automation still runs as its owner)
  after(() => runAsSystem("The app's clock", async () => {
    try {
      await runDueAutomations({ now, deadline });
    } catch (e) {
      console.error("automations: the tick failed", e);
    }
  }));
  return Response.json({ ok: true, ran: true, ...(pages === undefined ? {} : { pages }) }, { status: 202 });
}
