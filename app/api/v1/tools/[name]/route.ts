import { apiAnswer, apiBody, apiCall } from "@/lib/server/apiTokens";
import { apiRunTool } from "@/lib/server/ai/api";
import { API_MAX_BODY } from "@/lib/domain/apiTokens";
import { lineParam } from "@/lib/domain/lines";

// POST /api/v1/tools/<name> — run one of the assistant's tools as the token's account (ADR 0075). The body is the
// tool's input (JSON); `?line=TR|LV|MB` is the line on screen for a tool that reads it. A read answers
// `{ ok, text, data, links }`; a proposal answers its `card`, which changes nothing until POST /api/v1/cards/<id>.
// The token is this route's gate (apiCall); the account's rights decide each tool.

export const dynamic = "force-dynamic";
// a tool that waits on the planner can take minutes
export const maxDuration = 300;

export async function POST(request: Request, { params }: { params: Promise<{ name: string }> }) {
  return apiCall(request, async (user) => {
    const body = await apiBody(request, API_MAX_BODY);
    if (body instanceof Response) return body;
    const line = lineParam(new URL(request.url).searchParams.get("line"));
    const r = await apiRunTool(user, (await params).name, body, line);
    return apiAnswer(r.body, r.status);
  });
}
