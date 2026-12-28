import { AI_PHOTO_MAX_BYTES } from "@/lib/domain/photoOutput";
import { contentDisposition } from "@/lib/domain/download";
import { PLAN_IMPORT_MAX_BYTES } from "@/lib/domain/planImport";
import { deniedResponse, requireCan } from "@/lib/server/access";
import { cappedBody } from "@/lib/server/cappedBody";
import { UserError } from "@/lib/server/errors";
import { isOwnAnswer } from "@/lib/domain/assistant/ownAnswers";
import { ownAnswer } from "@/lib/server/assistant/ownAnswers";
import { madeFile } from "@/lib/server/assistant/madeFile";
import { keptOfUser } from "@/lib/server/assistant/kept";
import { noticeKey, noticesOfUser } from "@/lib/server/notices";
import { isProductLine } from "@/lib/domain/lines";
import { mapShown } from "@/lib/server/assistant/chart";
import { owedShown } from "@/lib/server/assistant/owed";
import { movedSince } from "@/lib/server/assistant/since";
import { keepPaper } from "@/lib/server/assistant/papers";
import { askOf, assistantState, talkOf, talksOf } from "@/lib/server/assistant/talks";

// What the assistant's panel reads (ADR 0142): `?ask=` how far a question is, `?talk=` one conversation, `?talks=` the
// list of them (with words to find them by), `?since` what moved on the orders since this person asked last, `?kept=` what it keeps of this person (#1384), `?owed=` the papers a day still owes, `?map=` the map of the stations on a day (#1419), `?file=` an Excel file it made, `?ready=` an answer the app gives by itself (#1375; `&day=` = of that day), `?notices` which notices this person's phones get and the key a browser is asked with (#1429), and nothing = whether it can answer now. A plain read, so that it does not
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
  if (q.has("kept")) return Response.json(await keptOfUser(user), { headers: HEADERS });
  if (q.has("owed")) {
    const day = q.get("owed") ?? "", owed = /^\d{4}-\d{2}-\d{2}$/.test(day) ? await owedShown(user, day) : null;
    return owed ? Response.json(owed, { headers: HEADERS }) : Response.json({ error: "The papers of that day could not be read.", code: "error" }, { status: 503, headers: HEADERS });
  }
  if (q.has("map")) {
    const day = q.get("map") ?? "", line = q.get("line") ?? "", map = /^\d{4}-\d{2}-\d{2}$/.test(day) ? await mapShown(user, day, isProductLine(line) ? line : null) : null;
    return map ? Response.json(map, { headers: HEADERS }) : Response.json({ error: "The map of that day could not be read.", code: "error" }, { status: 503, headers: HEADERS });
  }
  if (q.has("file")) {
    const no = idOf(q.get("file")), file = no === null ? null : await madeFile(user, no);
    return file ? new Response(new Uint8Array(file.data), { headers: { ...HEADERS, "Content-Type": file.type, "Content-Disposition": contentDisposition(file.name), "X-Content-Type-Options": "nosniff" } }) : Response.json({ error: "This file is not kept any more. Ask for it again.", code: "stale" }, { status: 404, headers: HEADERS });
  }
  const ready = q.get("ready");
  if (q.has("notices")) return Response.json({ key: await noticeKey(), set: await noticesOfUser(user) }, { headers: HEADERS });
  const day = q.get("day") ?? "";
  if (ready !== null) return isOwnAnswer(ready) ? Response.json(await ownAnswer(may.user, ready, /^\d{4}-\d{2}-\d{2}$/.test(day) ? day : undefined), { headers: HEADERS }) : Response.json({ error: "There is no such answer.", code: "invalid" }, { status: 404, headers: HEADERS });
  if (!q.has("ask") && !q.has("talk")) return Response.json(await assistantState(), { headers: HEADERS });
  const id = idOf(q.get("ask") ?? q.get("talk"));
  const got = id === null ? null : q.has("ask") ? await askOf(user, id) : await talkOf(user, id);
  return got ? Response.json(got, { headers: HEADERS }) : Response.json({ error: "This conversation is not there any more.", code: "stale" }, { status: 404, headers: HEADERS });
}

/** A photo or a PDF for the next question (#1372): its bytes are the body, its name `?name=`. Its kind is read off its bytes. */
export async function POST(request: Request): Promise<Response> {
  const may = await requireCan("assistant.use");
  if (!may.ok) return deniedResponse(may);
  const no = (error: string, status: number) => Response.json({ error, code: "invalid" }, { status, headers: HEADERS });
  // only the app's own pages send one
  if ((request.headers.get("sec-fetch-site") ?? "same-origin") !== "same-origin") return no("This file did not come from the app.", 403);
  const bytes = await cappedBody(request, Math.max(AI_PHOTO_MAX_BYTES, PLAN_IMPORT_MAX_BYTES));
  if (!bytes) return no("The file is too large.", 413);
  try {
    return Response.json(await keepPaper(may.user, Buffer.from(bytes), (new URL(request.url).searchParams.get("name") ?? "").slice(0, 200)), { status: 201, headers: HEADERS });
  } catch (e) {
    if (e instanceof UserError) return no(e.message, 415);
    throw e;
  }
}
