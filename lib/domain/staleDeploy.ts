// A page left open across a deploy still runs the old build: its server
// actions carry ids the new server does not know ("Failed to find Server
// Action"), and its code may ask for chunks the new image no longer has. Both
// fail the same way every time until the page is loaded again — "Try again"
// cannot help, a reload always does.

const STALE = [
  /Server Action ".*" was not found on the server/i,
  /Failed to find Server Action/i,
  /ChunkLoadError/i,
  /Loading (CSS )?chunk [\w-]+ failed/i,
  /Failed to fetch dynamically imported module/i,
  /error loading dynamically imported module/i,
];

/** The error is the page running an older build than the server's. */
export function isStaleDeployError(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const { name, message } = error as { name?: unknown; message?: unknown };
  if (name === "UnrecognizedActionError" || name === "ChunkLoadError") return true;
  return typeof message === "string" && STALE.some((re) => re.test(message));
}

/** Shared with components/UpdateNotice.tsx: when the page last reloaded itself for a new version. */
export const RELOADED_KEY = "app-update-reloaded";
/** A page reloaded for a new version this recently does not do it again by itself — never a loop. */
export const STALE_RELOAD_GUARD_MS = 2 * 60_000;

/** Reload the page into the new build, unless it already did so just now. True when it reloads. */
export function reloadForNewBuild(now = Date.now()): boolean {
  try {
    const last = Number(sessionStorage.getItem(RELOADED_KEY));
    if (last > 0 && now - last >= 0 && now - last < STALE_RELOAD_GUARD_MS) return false;
    sessionStorage.setItem(RELOADED_KEY, String(now));
  } catch {
    /* private mode: no guard to keep — reload once anyway */
  }
  window.location.reload();
  return true;
}
