import { revalidatePath } from "next/cache";
import { SheetReadError, serviceAccountEmail } from "@/lib/server/googleSheets";
import { bearerOk, envSecret } from "@/lib/server/scheduler";
import { logMtrRun, mtrSyncRuns, readMtrSheet, saveMtrRows, type MtrRunEntry } from "@/lib/server/tracking";
import { MTR_SHEET, MtrSyncRefused, mtrFromBody, type MtrRead } from "@/lib/tracking/mtrSync";

// The hourly MTR sync (Beda 10-12): n8n calls this every hour with MTR_SYNC_TOKEN ("Authorization: Bearer …"); no
// sign-in (proxy.ts lets it through). POST with no body: the app reads the MTR sheet itself (its Google service
// account); with { rows: [[...], ...] }: the rows n8n read (the sheet's A2:L, unformatted). Either way they are taken
// into the engine's 'mtr' rows by key (lib/server/tracking.ts saveMtrRows). Every run is logged (MtrSyncRun); GET
// gives the last 20. docs/features/23-mtr-sync.md.

export const dynamic = "force-dynamic";
export const maxDuration = 300;

/** About 1.5 MB today (9,700 rows): room to grow, but not an unbounded body. */
const MAX_BODY = 20 * 1024 * 1024;
/** The screens that show the MTR rows' figures (the Dashboard's "Supplied to Area 2", the report's MTR tab, the Plan
 *  Tracker's TX delivery, Home), as the in-app writes of the inputs refresh them. */
const SCREENS: [string, "layout"?][] = [["/report", "layout"], ["/dashboard"], ["/tracker"], ["/"]];

const answer = (body: object, status = 200) => Response.json(body, { status });

/** The token check both methods make: an answer when it fails, else null. */
function denied(request: Request): Response | null {
  const secret = envSecret("MTR_SYNC_TOKEN");
  if (!secret) return answer({ ok: false, error: "MTR_SYNC_TOKEN is not set on the server (32+ letters, digits, - or _)." }, 503);
  if (!bearerOk(request.headers.get("authorization"), secret)) return answer({ ok: false, error: "Not allowed." }, 401);
  return null;
}

/** A run that did not write: its answer, and its log entry. */
function failed(e: unknown, source: MtrRunEntry["source"], tookMs: number): { status: number; body: Record<string, unknown>; entry: MtrRunEntry } {
  if (e instanceof MtrSyncRefused) {
    console.warn(`mtr sync refused (${e.reason}): ${e.message}`);
    return { status: e.status, body: { error: e.message, ...e.counts }, entry: { source, result: `rejected:${e.reason}`, tookMs, message: e.message, ...e.counts } };
  }
  if (e instanceof SheetReadError) {
    console.warn(`mtr sync: ${e.message}`);
    const share = e.status === 403 || e.status === 404, email = share ? serviceAccountEmail() : null;
    const error = share
      ? `The app's Google service account cannot read the MTR sheet '${MTR_SHEET.name}' (Google answered ${e.status}): share the sheet with ${email} (Viewer), or send the rows in the body.`
      : e.message;
    return { status: e.status === 0 ? 503 : 502, body: { error, ...(share ? { serviceAccount: email } : {}) }, entry: { source, result: "error", tookMs, message: error } };
  }
  console.error("mtr sync failed", e);
  return { status: 500, body: { error: "The MTR sync failed (see the server's logs)." }, entry: { source, result: "error", tookMs, message: e instanceof Error ? e.message : String(e) } };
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
        throw new MtrSyncRefused("The body is not JSON: send nothing, or { rows: [[...], ...] }.", 400, "bad-body");
      }
    }
    // no body (or {}): the app reads the sheet itself
    if (body === null || (typeof body === "object" && !Array.isArray(body) && Object.keys(body).length === 0)) source = "sheet";
    const read: MtrRead = source === "sheet" ? await readMtrSheet() : mtrFromBody(body);
    const r = await saveMtrRows(read);
    // the cache was dropped and is being loaded again (saveMtrRows → inputsChanged → warmTracking); the screens' own
    // caches go as after an in-app write of the inputs
    if (r.written) {
      try {
        for (const [p, type] of SCREENS) revalidatePath(p, type);
      } catch (e) {
        console.error("mtr sync: the screens could not be revalidated (the rows are written)", e);
      }
    }
    const { details, written, ...counts } = r;
    entry = { source, result: written ? "ok" : "unchanged", tookMs: took(), ...counts, details };
    console.log(`mtr sync (${source}): ${entry.result}; ${r.read} rows read, ${r.stored} stored; ${r.added} added, ${r.changed} changed, ${r.missing} missing from the sheet, ${r.textDates} with a text date (${entry.tookMs} ms)`);
    res = answer({ ok: true, ...entry, written });
  } catch (e) {
    const f = failed(e, source, took());
    entry = f.entry;
    res = answer({ ok: false, result: entry.result, source, ...f.body, tookMs: entry.tookMs }, f.status);
  }
  await logMtrRun(entry);
  return res;
}

/** The last 20 runs, newest first (the same token). */
export async function GET(request: Request) {
  const no = denied(request);
  if (no) return no;
  try {
    return answer({ ok: true, runs: await mtrSyncRuns(20) });
  } catch (e) {
    console.error("mtr sync: the runs could not be read", e);
    return answer({ ok: false, error: "The runs could not be read (see the server's logs)." }, 500);
  }
}
