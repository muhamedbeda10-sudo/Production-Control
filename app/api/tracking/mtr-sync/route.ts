import { bearerOk, envSecret } from "@/lib/server/scheduler";
import { logError } from "@/lib/server/errorLog";
import { mtrSyncRuns } from "@/lib/server/tracking";
import { runMtrSync } from "@/lib/server/mtrSyncRun";

// The hourly MTR sync (Beda 10-12): n8n calls this every hour with MTR_SYNC_TOKEN ("Authorization: Bearer …"); no
// sign-in (proxy.ts lets it through). POST with no body: the app reads the MTR sheet itself (its Google service
// account); with { readAt, rows: [[...], ...] }: the rows n8n read (the sheet's A2:L, unformatted) and when. Either way one run
// (lib/server/mtrSyncRun.ts, shared with the API's POST /api/v1/mtr, ADR 0086) takes them into the engine's 'mtr' rows
// by key (lib/server/tracking.ts saveMtrRows). Every run is logged (MtrSyncRun); GET
// gives the last 20. docs/features/23-mtr-sync.md.

export const dynamic = "force-dynamic";
export const maxDuration = 300;

const answer = (body: object, status = 200) => Response.json(body, { status });

/** The token check both methods make: an answer when it fails, else null. */
function denied(request: Request): Response | null {
  const secret = envSecret("MTR_SYNC_TOKEN");
  if (!secret) return answer({ ok: false, error: "MTR_SYNC_TOKEN is not set on the server (32+ letters, digits, - or _)." }, 503);
  if (!bearerOk(request.headers.get("authorization"), secret)) return answer({ ok: false, error: "Not allowed." }, 401);
  return null;
}

export async function POST(request: Request) {
  const no = denied(request);
  if (no) return no; // not a run: nothing logged (a caller without the token cannot fill the log)
  const { status, body } = await runMtrSync(request);
  return answer(body, status);
}

/** The last 20 runs, newest first (the same token). */
export async function GET(request: Request) {
  const no = denied(request);
  if (no) return no;
  try {
    return answer({ ok: true, runs: await mtrSyncRuns() });
  } catch (e) {
    logError("mtr sync: the runs could not be read", e);
    return answer({ ok: false, error: "The runs could not be read (see the server's logs)." }, 500);
  }
}
