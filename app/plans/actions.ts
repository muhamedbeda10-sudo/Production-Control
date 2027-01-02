"use server";

import { action } from "@/lib/server/action";
import { actorOf } from "@/lib/server/access";
import { approveDay, arrangeQueue, moveJob, setCrew, takeBackDay } from "@/lib/server/machinePlan";
import { refreshFigures } from "@/lib/server/refresh";
import { approveSchema, crewSchema, moveSchema, queueSchema, takeBackSchema } from "@/lib/schemas/machinePlan";

// What a person does on the plan of the machines (ADR 0153): the turn of the jobs, the machine they go to, the crew, and
// the approval of a day. Right: plans.machines.

export const arrangeQueueAction = action(queueSchema, { can: "plans.machines" }, async (q, { user }) => {
  const res = await arrangeQueue(q, actorOf(user));
  refreshFigures();
  return res;
}, "arrange the machine's queue");

export const moveJobAction = action(moveSchema, { can: "plans.machines" }, async (m, { user }) => { await moveJob(m, actorOf(user)); refreshFigures(); }, "move the job");

export const setCrewAction = action(crewSchema, { can: "plans.machines" }, async (c, { user }) => { await setCrew(c, actorOf(user)); refreshFigures(); }, "keep the crew");

export const approveDayAction = action(approveSchema, { can: "plans.machines" }, async (a, { user }) => {
  const res = await approveDay(a, actorOf(user));
  refreshFigures();
  return res;
}, "approve the day");

export const takeBackDayAction = action(takeBackSchema, { can: "plans.machines" }, async ({ day }) => { await takeBackDay(day); refreshFigures(); }, "take the approval back");
