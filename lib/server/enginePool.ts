import "server-only";
import { existsSync } from "node:fs";
import { availableParallelism } from "node:os";
import path from "node:path";
import { Worker } from "node:worker_threads";
import { logError } from "@/lib/server/errorLog";
import { ENG, unpackRun, type TrackInputs, type TrackOutput } from "@/lib/tracking/engine";
import { runEngineJob, type EngineJobName, type EngineJobs } from "@/lib/tracking/engineJobs";

// The engine beside the server, not in its way (ADR 0138): a run takes most of a second, and on the server's own thread
// every other page waits for it. The runs are made on a few worker threads (scripts/engine-worker.ts, built beside the
// app); a thread is sent the inputs once per change and answers jobs on them. A page's job goes before the others',
// and the background never holds more than one thread. With no built worker (a developer's `next dev`, a script, the
// tests) or a worker that fails, the same job runs here, as it always did: slower, the same figures.

const FILE = path.join(process.cwd(), "scripts/dist/engine-worker.cjs");
/** Two at least (a page's runs go side by side), one processor left for the pages and the database where there are more. */
const SIZE = Math.min(3, Math.max(2, availableParallelism() - 1));
/** The inputs a thread keeps: those in force and the ones before them, for the pages still being made. */
const KEEP_INPUTS = 2;
/** Threads that ended by themselves before the pool gives up until the next start of the server. */
const MAX_ENDED = 5;

/** What the pool posts: inputs to keep, inputs to drop, a job on kept inputs (with the tables a review replaces). */
export type ToWorker =
  | { kind: "inputs"; id: number; inp: TrackInputs }
  | { kind: "drop"; id: number }
  | { kind: "job"; n: number; id: number; name: EngineJobName; ask: EngineJobs[EngineJobName]["ask"]; over: Partial<TrackInputs> };
export type FromWorker = { kind: "ready"; ver: string } | { kind: "done"; n: number; got: unknown } | { kind: "failed"; n: number; why: string };

/** Whose turn first: a page waiting on it, what a page shows once it is ready (`later`), the background's. */
export type EngineTurn = "page" | "later" | "background";
const TURNS: readonly EngineTurn[] = ["page", "later", "background"];
type Job = { n: number; id: number; base: TrackInputs; name: EngineJobName; ask: EngineJobs[EngineJobName]["ask"]; over: Partial<TrackInputs>; turn: EngineTurn; done: (got: unknown) => void; failed: (e: Error) => void };
type Thread = { worker: Worker; ready: boolean; job: Job | null; sent: number[] };
type Pool = { ver: string; threads: Thread[]; waiting: Job[]; ids: WeakMap<TrackInputs, number>; next: number; ended: number; off: boolean };
// one pool per server process: Next builds the pages, the routes and the start-up hook as separate bundles
const G = globalThis as { __enginePool?: Pool; __engineTold?: boolean };
const P = (G.__enginePool ??= { ver: ENG.VER, threads: [], waiting: [], ids: new WeakMap(), next: 1, ended: 0, off: process.env.NODE_ENV !== "production" || !existsSync(FILE) });
// told once, by the running server (the app's own build comes before the worker's)
if (process.env.NODE_ENV === "production" && process.env.NEXT_PHASE !== "phase-production-build" && !existsSync(FILE) && !G.__engineTold) { G.__engineTold = true; logError("engine worker: not built, the runs are made in the server", new Error("scripts/dist/engine-worker.cjs is missing")); }

function start(): void {
  // the bundler must not look for the file: it is built apart, after the app
  const worker = new Worker(/* turbopackIgnore: true */ FILE);
  worker.unref();
  const t: Thread = { worker, ready: false, job: null, sent: [] };
  P.threads.push(t);
  worker.on("message", (m: FromWorker) => {
    if (m.kind === "ready") {
      // a worker of another build would give another build's figures: never used
      if (m.ver !== ENG.VER) { P.off = true; logError("engine worker: another version", new Error(`${m.ver}, the app is ${ENG.VER}`)); stop(t, new Error("another version")); return; }
      t.ready = true;
    } else {
      const job = t.job;
      t.job = null;
      if (job?.n === m.n) { if (m.kind === "done") job.done(m.got); else job.failed(new Error(m.why)); }
    }
    pump();
  });
  worker.on("error", (e) => { logError("engine worker: stopped", e); stop(t, e instanceof Error ? e : new Error(String(e))); });
  worker.on("exit", () => stop(t, new Error("the engine worker ended")));
}

/** A thread that ended: its job (and, with no thread left, the jobs waiting) go back to be made here. */
function stop(t: Thread, why: Error): void {
  const at = P.threads.indexOf(t);
  if (at < 0) return;
  P.threads.splice(at, 1);
  void t.worker.terminate();
  if (++P.ended >= MAX_ENDED) P.off = true;
  t.job?.failed(why);
  if (!P.threads.length || P.off) for (const j of P.waiting.splice(0)) j.failed(why);
  else pump();
}

function pump(): void {
  for (const t of P.threads) {
    if (!P.waiting.length) return;
    if (!t.ready || t.job) continue;
    const busy = P.threads.some((x) => x.job?.turn === "background");
    const pick = TURNS.map((turn) => (turn === "background" && busy ? -1 : P.waiting.findIndex((j) => j.turn === turn))).find((at) => at >= 0);
    if (pick === undefined) return;
    const [job] = P.waiting.splice(pick, 1), post = (m: ToWorker) => t.worker.postMessage(m);
    t.job = job;
    try {
      if (!t.sent.includes(job.id)) {
        post({ kind: "inputs", id: job.id, inp: job.base });
        t.sent.push(job.id);
        if (t.sent.length > KEEP_INPUTS) post({ kind: "drop", id: t.sent.shift()! });
      }
      post({ kind: "job", n: job.n, id: job.id, name: job.name, ask: job.ask, over: job.over });
    } catch (e) {
      // what cannot be posted is made here, and the thread is free again
      t.job = null;
      job.failed(e instanceof Error ? e : new Error(String(e)));
    }
  }
}

export interface EngineAsk { /** The inputs in force the job's own are made from: sent to a thread once. */ base: TrackInputs; turn?: EngineTurn }

/** A job on `inp`, on a worker thread; here when there is none, or when the thread ended under it. */
export async function engineJob<K extends EngineJobName>(name: K, inp: TrackInputs, ask: EngineJobs[K]["ask"], { base, turn = "page" }: EngineAsk): Promise<EngineJobs[K]["got"]> {
  if (P.off) return Promise.resolve().then(() => runEngineJob(name, inp, ask));
  // only what differs from the inputs the thread holds goes with the job
  const over = Object.fromEntries(Object.entries(inp).filter(([k, v]) => v !== base[k as keyof TrackInputs])) as Partial<TrackInputs>;
  let id = P.ids.get(base);
  if (id === undefined) P.ids.set(base, (id = P.next++));
  try {
    // a thread that cannot be started: the job is made here
    while (P.threads.length < SIZE) start();
    return await new Promise<EngineJobs[K]["got"]>((done, failed) => {
      P.waiting.push({ n: P.next++, id, base, name, ask, over, turn, done: done as (got: unknown) => void, failed });
      pump();
    });
  } catch (e) {
    logError(`engine worker: ${name} made in the server instead`, e);
    return runEngineJob(name, inp, ask);
  }
}

/** The whole run, as the screens read it. */
export const engineRun = async (inp: TrackInputs, ask: EngineAsk): Promise<TrackOutput> => unpackRun(await engineJob("run", inp, {}, ask));
