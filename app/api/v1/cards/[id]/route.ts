import { apiAnswer, apiBody, apiCall, apiRefusal } from "@/lib/server/apiTokens";
import { apiDecide } from "@/lib/server/ai/api";

// POST /api/v1/cards/<id> — `{ "approve": true }` runs a card the token's account made (the data still as the card
// read it, through the screen's own write, in Change history as that account); `{ "approve": false }` closes it
// (ADR 0075, ADR 0061). Only the account's own cards, once. The token is this route's gate (apiCall).

export const dynamic = "force-dynamic";
export const maxDuration = 300;

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return apiCall(request, async (user) => {
    const id = Number((await params).id);
    if (!Number.isInteger(id) || id <= 0) return apiRefusal(400, "invalid", "The card's id is a whole number.");
    const body = await apiBody(request, 10_000);
    if (body instanceof Response) return body;
    if (typeof body.approve !== "boolean") return apiRefusal(400, "invalid", 'Send { "approve": true } or { "approve": false }.');
    const r = await apiDecide(user, id, body.approve);
    return apiAnswer(r.body, r.status);
  });
}
