import "server-only";
import { SheetReadError, serviceAccountEmail } from "@/lib/server/googleSheets";
import { cappedBody } from "@/lib/server/cappedBody";
import { logMtrRun, MTR_SYNC_ACTOR, readMtrSheet, saveMtrRows, type MtrRunEntry } from "@/lib/server/tracking";
import { MTR_SHEET, MtrSyncRefused, mtrFromBody, mtrReadAtOf } from "@/lib/tracking/mtrSync";

// One run of the MTR sync, whoever calls it (ADR 0008, ADR 0086): n8n on its token (/api/tracking/mtr-sync) or an API
// account (POST /api/v1/mtr, Hermes). No body: the app reads the MTR sheet itself; { readAt, rows }: the rows the caller
// read and when. The rows go into the engine's 'mtr' rows by key with the same checks (saveMtrRows); every run is logged
// (MtrSyncRun). docs/features/23-mtr-sync.md.

/** About 1.5 MB today (9,700 rows): room to grow, but not an unbounded body. */
const MTR_MAX_BODY = 20 * 1024 * 1024;

/** An unexpected error's kind (its class and code), never its text: that may hold what it was given, a key or a token
 *  (Codex's review 10-12). */
const kindOf = (e: unknown) => {
  const code = (e as { code?: unknown } | null)?.code;
  return `${e instanceof Error ? e.name : typeof e}${typeof code === "string" || typeof code === "number" ? ` ${code}` : ""}`;
};

/** A run that did not write: its HTTP status, its log's result and message, and what else the answer says. Only the
 *  app's own messages are kept and logged (a refusal's, a SheetReadError's: Google's status and a fixed reason). */
function failed(e: unknown): { status: number; result: string; message: string; extra?: Record<string, unknown> } {
  if (e instanceof MtrSyncRefused) {
    console.warn(`mtr sync refused (${e.reason}): ${e.message}`);
    return { status: e.status, result: `rejected:${e.reason}`, message: e.message, extra: e.counts };
  }
  if (e instanceof SheetReadError) {
    console.warn(`mtr sync: ${e.message}`);
    const status = e.status === 0 ? 503 : 502;
    if (e.status !== 403 && e.status !== 404) return { status, result: "error", message: e.message };
    const email = serviceAccountEmail();
    const message = `The app's Google service account cannot read the MTR sheet '${MTR_SHEET.name}' (Google answered ${e.status}): share the sheet with ${email} (Viewer), or send the rows in the body.`;
    return { status, result: "error", message, extra: { serviceAccount: email } };
  }
  // the stack's frames only: its first lines are the error's text, over several lines at times (Prisma's)
  console.error(`mtr sync failed: ${kindOf(e)}`, e instanceof Error ? (e.stack ?? "").split("\n").filter((l) => /^\s+at /.test(l)).join("\n") : "");
  return { status: 500, result: "error", message: `${kindOf(e)} (see the server's logs)` };
}

/** A run of `request`'s body, sent by n8n (no account) or an API account (`account`: its rows are source "api" and its
 *  changes are kept under it in Change history). The answer's status and body; the run is logged before it is answered,
 *  a refusal too. */
export async function runMtrSync(request: Request, account: { id: number; name: string | null } | null = null): Promise<{ status: number; body: object }> {
  const t0 = Date.now(), took = () => Date.now() - t0, by = account?.name ?? null;
  let source: MtrRunEntry["source"] = account ? "api" : "body";
  let entry: MtrRunEntry, out: { status: number; body: object };
  try {
    // counted as it comes (audit SEC-7): a body past the cap is never held whole
    const bytes = await cappedBody(request, MTR_MAX_BODY);
    if (!bytes) throw new MtrSyncRefused("The body is too big.", 413, "too-big");
    const text = new TextDecoder().decode(bytes);
    let body: unknown = null;
    if (text.trim()) {
      try {
        body = JSON.parse(text);
      } catch {
        throw new MtrSyncRefused("The body is not JSON: send nothing, or { readAt, rows: [[...], ...] }.", 400, "bad-body");
      }
    }
    // no body (or {}): the app reads the sheet itself
    if (body === null || (typeof body === "object" && !Array.isArray(body) && Object.keys(body).length === 0)) source = "sheet";
    // the sheet: read under the sync's lock, its read time the lock's (saveMtrRows); the caller's rows: when it read them
    const now = new Date(), readAt = source === "sheet" ? undefined : mtrReadAtOf(body, now);
    // written: the tracking cache was dropped and is being loaded again (saveMtrRows → inputsChanged → warmTracking)
    const r = await saveMtrRows(source === "sheet" ? readMtrSheet : mtrFromBody(body), now, readAt, account ?? MTR_SYNC_ACTOR);
    entry = { source, by, result: r.written ? "ok" : "unchanged", tookMs: took(), ...r };
    console.log(`mtr sync (${source}${by ? ` by ${by}` : ""}): ${entry.result}; ${r.read} rows read, ${r.stored} stored; ${r.added} added, ${r.changed} changed, ${r.gone} gone, ${r.revived} revived, ${r.missing} not in the sheet (kept, not counted), ${r.badQty} quantities not numbers; text dates ${r.textDates}: ${r.textDatesConverted} read, ${r.datesCorrected} corrected, ${r.datesSkipped} left out (${entry.tookMs} ms)`);
    out = { status: 200, body: { ok: true, ...entry } };
  } catch (e) {
    const f = failed(e);
    entry = { source, by, result: f.result, tookMs: took(), message: f.message, ...f.extra };
    // a failure's own message stays in the server's logs; the caller gets a plain one
    const error = f.status === 500 ? "The MTR sync failed (see the server's logs)." : f.message;
    out = { status: f.status, body: { ok: false, result: f.result, source, error, ...f.extra, tookMs: entry.tookMs } };
  }
  await logMtrRun(entry);
  return out;
}
