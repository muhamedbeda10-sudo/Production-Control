import "server-only";
import type { User } from "@prisma/client";
import { apiAnswer, apiRefusal } from "@/lib/server/apiTokens";
import { forbiddenText, userCan } from "@/lib/server/access";
import { listWaitingPapers, markWaitingPaper, waitingPaperPhoto } from "@/lib/server/waitingPapers";
import { fileHeaders } from "@/lib/server/uploads";
import { photoExt } from "@/lib/domain/uploadFiles";
import { isWaitingState, OPEN_WAITING, WAITING_STATES, type WaitingState } from "@/lib/domain/waitingPapers";

// The API's waiting papers (ADR 0079, #592): what Hermes needs to record the papers sent on WhatsApp — the list, a
// paper's photo, and marking one. Open to an account that records papers on some line (papers.record); the rows
// themselves are recorded by propose_record_papers, checked on each row's line.

/** The answer, for an account that records papers on some line; a refusal otherwise. */
const gated = (user: User, fn: () => Promise<Response>): Promise<Response> =>
  userCan(user, "papers.record") ? fn() : Promise.resolve(apiRefusal(403, "forbidden", forbiddenText("papers.record")));

/** A paper id (a database key): a whole number from 1. */
const asId = (raw: string | null): number | null => {
  const id = Number(raw);
  return Number.isInteger(id) && id > 0 && id <= 2_147_483_647 ? id : null;
};

/** A paper's id from the address, or the refusal. */
export function paperId(raw: string): number | Response {
  return asId(raw) ?? apiRefusal(400, "invalid", "The paper's id is a whole number.");
}

/** GET /api/v1/papers[?state=…&after=<id>]: the papers in that state (several by commas; default waiting + question),
 *  oldest first, 100 a page (`more`: ask again with `after` = the last id). */
export const apiWaitingPapers = (user: User, url: URL): Promise<Response> => gated(user, async () => {
  const asked = url.searchParams.get("state")?.split(",").map((s) => s.trim()).filter(Boolean);
  const bad = asked?.find((s) => !isWaitingState(s));
  if (bad) return apiRefusal(400, "invalid", `Unknown state "${bad}": one of ${WAITING_STATES.join(", ")}.`);
  const rawAfter = url.searchParams.get("after");
  const after = rawAfter === null ? 0 : asId(rawAfter);
  if (after === null) return apiRefusal(400, "invalid", "`after` is a paper's id.");
  const states = (asked?.length ? asked : OPEN_WAITING) as WaitingState[];
  return apiAnswer(await listWaitingPapers(states, after));
});

/** GET /api/v1/papers/<id>/image: the paper's photo as it came. */
export const apiWaitingPhoto = (user: User, id: number): Promise<Response> => gated(user, async () => {
  const photo = await waitingPaperPhoto(id);
  if (!photo) return apiRefusal(404, "not-found", "That paper has no photo (none was sent, or it was marked not a paper).");
  return new Response(photo.bytes, { headers: { ...fileHeaders(`whatsapp-${id}${photoExt(photo.type)}`), "Cache-Control": "private, no-store" } });
});

/** POST /api/v1/papers/<id> `{ state, note? }`: a question on the paper, recorded, not a paper, or back to waiting. */
export const apiMarkWaiting = (user: User, id: number, body: Record<string, unknown>): Promise<Response> => gated(user, async () => {
  const { state, note } = body;
  if (!isWaitingState(state)) return apiRefusal(400, "invalid", `Send { "state": one of ${WAITING_STATES.join(", ")}, "note": "…" }.`);
  if (note !== undefined && typeof note !== "string") return apiRefusal(400, "invalid", "`note` is text.");
  const r = await markWaitingPaper(id, state, note);
  if (r === null) return apiRefusal(404, "not-found", `There is no waiting paper #${id}.`);
  return typeof r === "string" ? apiRefusal(409, "conflict", r) : apiAnswer({ paper: r });
});
