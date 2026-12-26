// A worker thread of the engine (ADR 0138), built beside the app (`npm run build:worker` -> scripts/dist/engine-worker.cjs)
// and started by lib/server/enginePool.ts: it keeps the inputs it was sent and answers jobs on them. It reads no
// database and no file.
import { parentPort } from "node:worker_threads";
import type { FromWorker, ToWorker } from "@/lib/server/enginePool";
import { ENG, type TrackInputs } from "@/lib/tracking/engine";
import { runEngineJob } from "@/lib/tracking/engineJobs";

const kept = new Map<number, TrackInputs>(), port = parentPort!;
const post = (m: FromWorker) => port.postMessage(m);

port.on("message", (m: ToWorker) => {
  if (m.kind === "inputs") kept.set(m.id, m.inp);
  else if (m.kind === "drop") kept.delete(m.id);
  else {
    try {
      const inp = kept.get(m.id);
      if (!inp) throw new Error("the inputs of this job were not sent");
      post({ kind: "done", n: m.n, got: runEngineJob(m.name, { ...inp, ...m.over }, m.ask) });
    } catch (e) {
      post({ kind: "failed", n: m.n, why: e instanceof Error ? e.stack ?? e.message : String(e) });
    }
  }
});
post({ kind: "ready", ver: ENG.VER });
