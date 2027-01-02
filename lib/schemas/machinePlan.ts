import { z } from "zod";
import { MAX_JOBS } from "@/lib/domain/machinePlan";
import { isoDay, typed } from "./common";

// What a person does on the plan of the machines (ADR 0153). The machine, the jobs and the day are checked against the plan
// as it stands (lib/server/machinePlan.ts).

const machine = typed(80, "machine's name").refine((v) => v !== "", { error: "Pick the machine." });
const job = z.object({ work: z.string().min(1).max(300), parts: z.string().max(400) });
/** The queue's version the page was opened on: 0 = nothing was arranged there yet. */
const version = z.coerce.number().int().min(0);
const crew = z.coerce.number({ error: "Type how many people." }).int({ error: "Type a whole number." }).min(0, { error: "Type how many people." }).max(99, { error: "That is more people than a machine takes." }).nullable();

/** A machine's jobs in the turn they were put in; an empty list gives the queue back to the app's own order. */
export const queueSchema = z.object({ machine, jobs: z.array(job).max(MAX_JOBS, { error: "That is more jobs than a queue holds." }), version });
/** One job to another machine, where it goes first. */
export const moveSchema = z.object({ job, from: machine, to: machine });
export const crewSchema = z.object({ machine, day: crew, night: crew });
/** `stamp` = the day's work as the page showed it. */
export const approveSchema = z.object({ day: isoDay("Pick the day to approve."), stamp: z.string().min(1).max(80) });
export const takeBackSchema = z.object({ day: isoDay("Pick the day to take back.") });

export type QueueInput = z.output<typeof queueSchema>;
export type MoveInput = z.output<typeof moveSchema>;
export type CrewInput = z.output<typeof crewSchema>;
