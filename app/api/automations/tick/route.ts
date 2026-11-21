import { runAsSystem } from "@/lib/server/auditActor";
import { after } from "next/server";
import { prisma } from "@/lib/db";
import { getCurrentUser } from "@/lib/server/auth";
import { envTickSecret, tickSecretOk } from "@/lib/server/scheduler";
import { runClock } from "@/lib/server/clock";

// The app's clock ticks here (lib/server/clock.ts) — the address keeps its old
// name: the database's scheduler (lib/server/scheduler.ts) was set up with it.
// Every minute through the day and every quarter hour at night from that
// scheduler, with its secret — or, when it is not set up, from a page open in
// the app (a signed-in person), at most once a minute for the whole plant. It
// answers at once and runs the clock after the answer.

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

/** Whether pages still need to tick: only while the scheduler is not set up. */
async function pagesNeeded(): Promise<boolean> {
  if (envTickSecret()) return false;
  const s = await prisma.aiSettings.findUnique({ where: { id: 1 }, select: { tickSecretHash: true } });
  return !s?.tickSecretHash;
}

export async function POST(request: Request) {
  // the app moved to its own server: a clock still pointed at Vercel runs nothing here
  if (process.env.VERCEL) return Response.json({ error: "The app moved to its own server." }, { status: 410 });
  const fromScheduler = await tickSecretOk(request.headers.get("authorization"));
  if (!fromScheduler && !(await getCurrentUser())) return Response.json({ error: "Not allowed." }, { status: 401 });
  const pages = fromScheduler ? undefined : await pagesNeeded();
  const now = new Date();
  if (!(await claimMinute(now))) return Response.json({ ok: true, ran: false, ...(pages === undefined ? {} : { pages }) }, { status: 202 });
  // the clock's work is the app's own, whoever's open page sent this tick
  after(() => runAsSystem("The app's clock", async () => {
    try {
      await runClock(now);
    } catch (e) {
      console.error("clock: the tick failed", e);
    }
  }));
  return Response.json({ ok: true, ran: true, ...(pages === undefined ? {} : { pages }) }, { status: 202 });
}
