import { SheetReadError, serviceAccountEmail } from "@/lib/server/googleSheets";
import { bearerOk, envSecret } from "@/lib/server/scheduler";
import { logMtrRun, mtrSyncRuns, readMtrSheet, saveMtrRows, type MtrRunEntry } from "@/lib/server/tracking";
import { MTR_SHEET, MtrSyncRefused, mtrFromBody, mtrReadAtOf } from "@/lib/tracking/mtrSync";

// The hourly MTR sync (Beda 10-12): n8n calls this every hour with MTR_SYNC_TOKEN ("Authorization: Bearer …"); no
// sign-in (proxy.ts lets it through). POST with no body: the app reads the MTR sheet itself (its Google service
// account); with { readAt, rows: [[...], ...] }: the rows n8n read (the sheet's A2:L, unformatted) and when. Either way they are taken
// into the engine's 'mtr' rows by key (lib/server/tracking.ts saveMtrRows). Every run is logged (MtrSyncRun); GET
// gives the last 20. docs/features/23-mtr-sync.md.

export const dynamic = "force-dynamic";
export const maxDuration = 300;

/** About 1.5 MB today (9,700 rows): room to grow, but not an unbounded body. */
const MAX_BODY = 20 * 1024 * 1024;

const answer = (body: object, status = 200) => Response.json(body, { status });

/** The token check both methods make: an answer when it fails, else null. */
function denied(request: Request): Response | null {
  const secret = envSecret("MTR_SYNC_TOKEN");
  if (!secret) return answer({ ok: false, error: "MTR_SYNC_TOKEN is not set on the server (32+ letters, digits, - or _)." }, 503);
  if (!bearerOk(request.headers.get("authorization"), secret)) return answer({ ok: false, error: "Not allowed." }, 401);
  return null;
}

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

export async function POST(request: Request) {
  const t0 = Date.now();
  const no = denied(request);
  if (no) return no; // not a run: nothing logged (a caller without the token cannot fill the log)
  const took = () => Date.now() - t0;
  let source: MtrRunEntry["source"] = "body";
  let entry: MtrRunEntry, res: Response;
  try {
    if (Number(request.headers.get("content-length") ?? 0) > MAX_BODY) throw new MtrSyncRefused("The body is too big.", 413, "too-big");
    const text = await request.text();
    if (text.length > MAX_BODY) throw new MtrSyncRefused("The body is too big.", 413, "too-big");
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
    // the sheet: read under the sync's lock, its read time the lock's (saveMtrRows); n8n's rows: when it read them
    const now = new Date(), readAt = source === "sheet" ? undefined : mtrReadAtOf(body, now);
    // written: the tracking cache was dropped and is being loaded again (saveMtrRows → inputsChanged → warmTracking)
    const r = await saveMtrRows(source === "sheet" ? readMtrSheet : mtrFromBody(body), now, readAt);
    entry = { source, result: r.written ? "ok" : "unchanged", tookMs: took(), ...r };
    console.log(`mtr sync (${source}): ${entry.result}; ${r.read} rows read, ${r.stored} stored; ${r.added} added, ${r.changed} changed, ${r.gone} gone, ${r.revived} revived, ${r.missing} not in the sheet (kept, not counted), ${r.badQty} quantities not numbers; text dates ${r.textDates}: ${r.textDatesConverted} read, ${r.datesCorrected} corrected, ${r.datesSkipped} left out (${entry.tookMs} ms)`);
    res = answer({ ok: true, ...entry });
  } catch (e) {
    const f = failed(e);
    entry = { source, result: f.result, tookMs: took(), message: f.message, ...f.extra };
    // a failure's own message stays in the server's logs; the caller gets a plain one
    const error = f.status === 500 ? "The MTR sync failed (see the server's logs)." : f.message;
    res = answer({ ok: false, result: f.result, source, error, ...f.extra, tookMs: entry.tookMs }, f.status);
  }
  await logMtrRun(entry);
  return res;
}

/** The last 20 runs, newest first (the same token). */
export async function GET(request: Request) {
  const no = denied(request);
  if (no) return no;
  try {
    return answer({ ok: true, runs: await mtrSyncRuns() });
  } catch (e) {
    console.error("mtr sync: the runs could not be read", e);
    return answer({ ok: false, error: "The runs could not be read (see the server's logs)." }, 500);
  }
}
