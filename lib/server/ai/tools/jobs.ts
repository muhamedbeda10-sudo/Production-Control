import "server-only";
import { cancelJobFor, jobsFor, startJobFor } from "@/lib/server/ai/jobs";
import { JOB_LIMITS } from "@/lib/domain/aiJobs";
import type { ReadTool } from "./types";

// Background jobs for the assistant: hand a heavy piece of work to a job
// that runs by itself on the automations' clock and reports to the inbox
// (lib/server/ai/jobs.ts). Queuing one changes nothing in the plant, so it
// runs at once, in a chat the person is in.

export const startJobTool: ReadTool<{ title: string; instruction: string }> = {
  kind: "read",
  name: "start_background_job",
  title: "Queuing a background job",
  liveOnly: true,
  description:
    `Hand a heavy piece of work to a background job that runs by itself and sends its report to the person's inbox — when the work is too big for one answer (a case for each of thirty late orders, a report pack per department, a month gone through day by day), or when the person says "do it in the background", "send it to my inbox when it is done", "take your time". The job runs as the person, with their permissions and allowance, in legs of a few minutes (up to ${JOB_LIMITS.legs}), carrying its own conversation; what it prepares waits in their inbox for approval. Write the instruction to stand on its own — the job will not have this conversation: the scope (orders, period, line), what to read, what the report must hold and in what language and form, and what to leave out. A sheet attached in this chat (an Excel or CSV) stays readable to the job with read_attached_file: name it in the instruction by its number (file #N) and say what to read from it; a photo or PDF the job cannot see, so write what it shows into the instruction. Then tell the person it is queued, that it starts within a minute and reports to the inbox, and that list_background_jobs follows it. Not for a question you can answer now: answer it.`,
  schema: {
    type: "object",
    properties: {
      title: { type: "string", minLength: 1, maxLength: JOB_LIMITS.title, description: "A short title — the inbox report's heading." },
      instruction: { type: "string", minLength: 1, maxLength: JOB_LIMITS.instruction, description: "The whole job, standing on its own, in the person's language." },
    },
    required: ["title", "instruction"],
    additionalProperties: false,
  },
  status: (i) => `Queuing the job «${i.title}»`,
  async run(i, ctx) {
    const r = await startJobFor(ctx.user, { title: i.title, instruction: i.instruction, line: ctx.line, conversationId: ctx.conversationId });
    if (!r.ok) return { ok: false, text: r.error };
    return { ok: true, text: `Queued job #${r.job.id} "${r.job.title}" — it starts within a minute, runs in legs of a few minutes, and its report reaches the person's inbox (the bell) when it is done. Say so.` };
  },
};

export const listJobsTool: ReadTool<Record<string, never>> = {
  kind: "read",
  name: "list_background_jobs",
  title: "Looking up the background jobs",
  description: "The person's background jobs, newest first: id, title, status (queued, running, done, failed, cancelled), legs run, when it was queued and finished, what it cost, and why it failed. A done job's report is in their inbox.",
  schema: { type: "object", properties: {}, additionalProperties: false },
  async run(_i, ctx) {
    const list = await jobsFor(ctx.user.id);
    if (list.length === 0) return { ok: true, text: "No background jobs yet — start_background_job queues one." };
    return { ok: true, text: JSON.stringify(list) };
  },
};

export const cancelJobTool: ReadTool<{ id: number }> = {
  kind: "read",
  name: "cancel_background_job",
  title: "Cancelling the background job",
  liveOnly: true,
  description: "Cancel one of the person's own background jobs still queued or running (list_background_jobs) — only when they ask. A leg already running finishes its call, but nothing of it is kept or sent.",
  schema: { type: "object", properties: { id: { type: "integer", minimum: 1 } }, required: ["id"], additionalProperties: false },
  async run(i, ctx) {
    const r = await cancelJobFor(ctx.user.id, i.id);
    return r.ok ? { ok: true, text: `Cancelled job #${r.job.id} "${r.job.title}".` } : { ok: false, text: r.error };
  },
};

export const JOB_TOOLS = [startJobTool, listJobsTool, cancelJobTool] as const;
