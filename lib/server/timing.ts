import "server-only";
import { AsyncLocalStorage } from "node:async_hooks";

// Server time of the main loaders (docs/performance.md 2, #291). timed() measures one loader: inside a route handler
// wrapped in withServerTiming() it becomes an entry of the response's Server-Timing header (the browser's DevTools
// show it under Timing); anywhere (a page, a server action) a loader slower than the warm budget is logged once, so
// the server log names the slow part. A page cannot set a response header in the App Router, so its loaders are
// logged only. No dependency, no data kept past the request. A load shared by requests (the engine's run, the inputs,
// lib/server/tracking.ts) is an entry of the request that started it only; another one waiting on it sees the wait in
// its own loader's time and its total.

/** docs/performance.md 2: a warm request's server time. */
export const SLOW_MS = 800;

type Entry = { name: string; dur: number };
const request = new AsyncLocalStorage<Entry[]>();

/** Runs a loader and records how long it took under `name` (a token: letters, digits, `-`, `_`). */
export async function timed<T>(name: string, load: () => Promise<T>): Promise<T> {
  const start = performance.now();
  try {
    return await load();
  } finally {
    const dur = performance.now() - start;
    request.getStore()?.push({ name, dur });
    if (dur > SLOW_MS) console.warn(`[slow] ${name};dur=${Math.round(dur)}`);
  }
}

/** A Server-Timing header value: the entries, then the whole handler's `total` (ms to a tenth; a header's syntax, not
 *  a figure people read, so not lib/domain/format.ts). */
export function serverTimingHeader(entries: readonly Entry[], total: number): string {
  return [...entries, { name: "total", dur: total }].map((e) => `${e.name};dur=${Math.round(e.dur * 10) / 10}`).join(", ");
}

/** A route handler whose response carries a Server-Timing header with the loaders timed() measured in it. */
export function withServerTiming<A extends unknown[]>(handler: (...args: A) => Promise<Response>): (...args: A) => Promise<Response> {
  return (...args) => {
    const entries: Entry[] = [];
    const start = performance.now();
    return request.run(entries, async () => {
      const res = await handler(...args);
      const value = serverTimingHeader(entries, performance.now() - start);
      try {
        res.headers.append("Server-Timing", value);
        return res;
      } catch {
        // a response whose headers are fixed (one passed on from fetch): the same body, with the header
        const out = new Response(res.body, res);
        out.headers.append("Server-Timing", value);
        return out;
      }
    });
  };
}
