import { SheetReadError, serviceAccountEmail } from "@/lib/server/googleSheets";
import { bearerOk, envSecret } from "@/lib/server/scheduler";
import { readMtrSheet, saveMtrRows } from "@/lib/server/tracking";
import { MTR_SHEET, MtrSyncRefused, mtrFromBody, type MtrRead } from "@/lib/tracking/mtrSync";

// The daily MTR sync (Beda 10-12): n8n calls this once a day with MTR_SYNC_TOKEN ("Authorization: Bearer …"); no
// sign-in (proxy.ts lets it through). With no body the app reads the MTR sheet itself (its Google service account);
// with { rows: [[...], ...] } it takes the rows n8n read (the sheet's A2:L, unformatted). Either way they replace the
// engine's 'mtr' rows taken from a sheet (lib/server/tracking.ts saveMtrRows). docs/features/24-mtr-sync.md.

export const dynamic = "force-dynamic";
export const maxDuration = 300;

/** About 1.5 MB today (9,700 rows): room to grow, but not an unbounded body. */
const MAX_BODY = 20 * 1024 * 1024;

const answer = (body: object, status = 200) => Response.json(body, { status });

export async function POST(request: Request) {
  const t0 = Date.now();
  const secret = envSecret("MTR_SYNC_TOKEN");
  if (!secret) return answer({ ok: false, error: "MTR_SYNC_TOKEN is not set on the server (32+ letters, digits, - or _)." }, 503);
  if (!bearerOk(request.headers.get("authorization"), secret)) return answer({ ok: false, error: "Not allowed." }, 401);
  const took = () => Date.now() - t0;
  try {
    if (Number(request.headers.get("content-length") ?? 0) > MAX_BODY) return answer({ ok: false, error: "The body is too big." }, 413);
    const text = await request.text();
    if (text.length > MAX_BODY) return answer({ ok: false, error: "The body is too big." }, 413);
    let body: unknown = null;
    if (text.trim()) {
      try {
        body = JSON.parse(text);
      } catch {
        return answer({ ok: false, error: "The body is not JSON: send nothing, or { rows: [[...], ...] }." }, 400);
      }
    }
    // no body (or {}): the app reads the sheet itself
    const fromSheet = body === null || (typeof body === "object" && !Array.isArray(body) && Object.keys(body).length === 0);
    const read: MtrRead = fromSheet ? await readMtrSheet() : mtrFromBody(body);
    const r = await saveMtrRows(read);
    const source = fromSheet ? "sheet" : "body";
    console.log(`mtr sync (${source}): ${r.read} rows read, ${r.stored} stored; ${r.added} added, ${r.changed} changed, ${r.removed} removed${r.written ? "" : ", nothing written"} (${took()} ms)`);
    return answer({ ok: true, source, ...r, tookMs: took() });
  } catch (e) {
    if (e instanceof MtrSyncRefused) {
      console.warn(`mtr sync refused: ${e.message}`);
      return answer({ ok: false, error: e.message, tookMs: took() }, e.status);
    }
    if (e instanceof SheetReadError) {
      console.warn(`mtr sync: ${e.message}`);
      if (e.status === 0) return answer({ ok: false, error: e.message, tookMs: took() }, 503);
      const email = serviceAccountEmail();
      const share = e.status === 403 || e.status === 404;
      return answer({
        ok: false,
        error: share
          ? `The app's Google service account cannot read the MTR sheet '${MTR_SHEET.name}' (Google answered ${e.status}): share the sheet with ${email} (Viewer), or send the rows in the body.`
          : e.message,
        ...(share ? { serviceAccount: email } : {}),
        tookMs: took(),
      }, 502);
    }
    console.error("mtr sync failed", e);
    return answer({ ok: false, error: "The MTR sync failed (see the server's logs).", tookMs: took() }, 500);
  }
}
