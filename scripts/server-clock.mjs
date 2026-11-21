// The app's clock on its server: once an hour, at minute 7, it calls the
// app's own tick with AUTOMATIONS_TICK_SECRET; the app checks the secret and
// runs its hourly housekeeping (lib/server/clock.ts). Started by docker-start.sh.

const secret = process.env.AUTOMATIONS_TICK_SECRET ?? "";
const port = process.env.PORT || "3000";
const url = `http://127.0.0.1:${port}/api/automations/tick`;

if (!/^[A-Za-z0-9_-]{32,200}$/.test(secret)) {
  console.warn("server-clock: AUTOMATIONS_TICK_SECRET is not set (32+ letters, digits, - or _) — the housekeeping runs only while the app is open.");
  process.exit(0);
}

// the housekeeping's minute (lib/server/clock.ts runs only then)
const dueAt = (d) => d.getUTCMinutes() === 7;

async function tick() {
  try {
    const r = await fetch(url, { method: "POST", headers: { authorization: `Bearer ${secret}` }, signal: AbortSignal.timeout(30_000) });
    if (!r.ok) console.warn(`server-clock: the tick answered ${r.status}`);
  } catch (e) {
    console.warn(`server-clock: the tick failed — ${e instanceof Error ? e.message : e}`);
  }
}

// on the minute, every minute; the app may still be starting for the first ones
function next() {
  const now = new Date();
  setTimeout(async () => {
    const at = new Date();
    if (dueAt(at)) await tick();
    next();
  }, 60_000 - (now.getSeconds() * 1000 + now.getMilliseconds()) + 500);
}
next();
