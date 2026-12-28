import type { Instrumentation } from "next";

// Runs once when the server starts. After a deploy the first screen
// opened used to wait for the tracking inputs to load and the engine to run (a few seconds on the server). A moment
// later the server asks itself to do that work (app/api/tracking/warm: a request, so it runs in the app's own code and
// fills the app's own cache).
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const port = process.env.PORT || "3000";
  // the app's clock starts with it too (lib/server/clock.ts), so a server that was not listening yet is asked again
  const ask = (left: number) => setTimeout(() => {
    fetch(`http://127.0.0.1:${port}/api/tracking/warm`).catch((e) => { if (left) ask(left - 1); else console.error("tracking: warm-up failed", e); });
  }, 3000);
  ask(20);
}

/** A page, an action or a route that failed with nobody to catch it (its person sees the error page): kept in ErrorLog
 *  (ADR 0136), by the page's address without its values. */
export const onRequestError: Instrumentation.onRequestError = async (error, request, context) => {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { logError } = await import("@/lib/server/errorLog");
  logError(`${request.method} ${context.routePath}`, error);
};
