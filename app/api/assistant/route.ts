import { deniedResponse, requireCan } from "@/lib/server/access";
import { movedSince } from "@/lib/server/assistant/since";
import { askOf, assistantState, talkOf, talksOf } from "@/lib/server/assistant/talks";

// What the assistant's panel reads (ADR 0142): `?ask=` how far a question is, `?talk=` one conversation, `?talks=` the
// list of them (with words to find them by), `?since` what moved on the orders since this person asked last, and nothing = whether it can answer now. A plain read, so that it does not
// wait its turn behind a save as a server action does.

export const dynamic = "force-dynamic";
const HEADERS = { "Cache-Control": "private, no-store" };
const idOf = (v: string | null): number | null => (v && /^\d{1,9}$/.test(v) ? Number(v) : null);

export async function GET(request: Request): Promise<Response> {
  const may = await requireCan("assistant.use");
  if (!may.ok) return deniedResponse(may);
  const q = new URL(request.url).searchParams, user = may.user.id;
  if (q.has("talks")) return Response.json(await talksOf(user, (q.get("talks") ?? "").slice(0, 100)), { headers: HEADERS });
  if (q.has("since")) return Response.json({ since: await movedSince(user) }, { headers: HEADERS });
  if (!q.has("ask") && !q.has("talk")) return Response.json(await assistantState(), { headers: HEADERS });
  const id = idOf(q.get("ask") ?? q.get("talk"));
  const got = id === null ? null : q.has("ask") ? await askOf(user, id) : await talkOf(user, id);
  return got ? Response.json(got, { headers: HEADERS }) : Response.json({ error: "This conversation is not there any more.", code: "stale" }, { status: 404, headers: HEADERS });
}
