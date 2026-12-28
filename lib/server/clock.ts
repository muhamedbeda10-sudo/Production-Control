import "server-only";
import { logError } from "@/lib/server/errorLog";
import { sendDue } from "@/lib/server/notices";

// The app's one clock (ADR 0149): once a minute it asks what a phone is to be told now. It starts with the first request of
// the server itself (app/api/tracking/warm), so that it runs in the app's own code; started again it does nothing.

const MINUTE = 60_000;
const held = globalThis as { atcClock?: ReturnType<typeof setInterval> };

export function startClock(): void {
  if (held.atcClock) return;
  let busy = false;
  held.atcClock = setInterval(() => {
    if (busy) return;
    busy = true;
    void sendDue().catch((e) => logError("the notices of the day", e)).finally(() => { busy = false; });
  }, MINUTE);
  held.atcClock.unref();
}
