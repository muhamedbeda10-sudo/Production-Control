import { apiCall } from "@/lib/server/apiTokens";
import { apiMe } from "@/lib/server/ai/api";

// GET /api/v1/me — the account an API token works as, its rights and how many tools it has (ADR 0076). The token is
// this route's gate (apiCall); the account's own rights decide everything after it.

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  return apiCall(request, apiMe);
}
