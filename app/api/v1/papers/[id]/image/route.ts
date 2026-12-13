import { apiCall } from "@/lib/server/apiTokens";
import { apiWaitingPhoto, paperId } from "@/lib/server/papersApi";

// GET /api/v1/papers/<id>/image — a paper's photo as it was sent on WhatsApp (ADR 0079). The token is this route's
// gate (apiCall); the account must record papers (papers.record).

export const dynamic = "force-dynamic";

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return apiCall(request, async (user) => {
    const id = paperId((await params).id);
    return id instanceof Response ? id : apiWaitingPhoto(user, id);
  });
}
