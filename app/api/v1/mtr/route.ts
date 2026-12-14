import { apiAnswer, apiCall, apiRefusal } from "@/lib/server/apiTokens";
import { actorOf, forbiddenText, userCan } from "@/lib/server/access";
import { runMtrSync } from "@/lib/server/mtrSyncRun";
import { mtrSyncRuns } from "@/lib/server/tracking";

// The MTR sync through the API (ADR 0086, #632): Hermes reads the MTR sheet and sends its rows, as n8n does every hour.
// POST /api/v1/mtr `{ "readAt": "<ISO 8601 with zone>", "rows": [[...], ...] }` = the sheet's A2:L (the header row first),
// unformatted, dates as serial numbers; no body = the app reads the sheet itself. The same run, checks and log as n8n's
// call (lib/server/mtrSyncRun.ts); the answer is the run's. GET: the last 20 runs. The token is this route's gate
// (apiCall); the account needs mtr.sync. docs/features/23-mtr-sync.md.

export const dynamic = "force-dynamic";
export const maxDuration = 300;

const SYNC = "mtr.sync";

export async function POST(request: Request) {
  return apiCall(request, async (user) => {
    if (!userCan(user, SYNC)) return apiRefusal(403, "forbidden", forbiddenText(SYNC));
    const { status, body } = await runMtrSync(request, actorOf(user));
    return apiAnswer(body, status);
  });
}

export async function GET(request: Request) {
  return apiCall(request, async (user) => (userCan(user, SYNC) ? apiAnswer({ runs: await mtrSyncRuns() }) : apiRefusal(403, "forbidden", forbiddenText(SYNC))));
}
