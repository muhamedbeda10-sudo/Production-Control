import { apiCall } from "@/lib/server/apiTokens";
import { apiWaitingPapers } from "@/lib/server/papersApi";

// GET /api/v1/papers[?state=waiting,question] — the papers sent on WhatsApp waiting to be recorded (ADR 0079), oldest
// first. The token is this route's gate (apiCall); the account must record papers (papers.record).

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  return apiCall(request, (user) => apiWaitingPapers(user, new URL(request.url)));
}
