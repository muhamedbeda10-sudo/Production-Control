import { apiBody, apiCall } from "@/lib/server/apiTokens";
import { apiMarkWaiting, paperId } from "@/lib/server/papersApi";

// POST /api/v1/papers/<id> — `{ "state": "question" | "recorded" | "not-a-paper" | "waiting", "note": "…" }` marks a
// paper sent on WhatsApp (ADR 0079): a question needs its words; recorded needs a recording of its rows linked
// (propose_record_papers with waiting_paper_id, approved); not a paper clears its photo and words. The token is this
// route's gate (apiCall); the account must record papers (papers.record).

export const dynamic = "force-dynamic";

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return apiCall(request, async (user) => {
    const id = paperId((await params).id);
    if (id instanceof Response) return id;
    const body = await apiBody(request);
    return body instanceof Response ? body : apiMarkWaiting(user, id, body);
  });
}
