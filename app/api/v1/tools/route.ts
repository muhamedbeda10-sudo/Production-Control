import { apiAnswer, apiCall } from "@/lib/server/apiTokens";
import { apiToolList } from "@/lib/server/ai/api";

// GET /api/v1/tools — the assistant's tools open to the token's account: name, kind (read / propose), what it does
// and the JSON Schema of its input (ADR 0075). The token is this route's gate (apiCall).

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  return apiCall(request, async (user) => {
    const r = await apiToolList(user);
    return apiAnswer(r.body, r.status);
  });
}
