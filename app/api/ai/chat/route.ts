import { getCurrentUser, hiddenTabsOf } from "@/lib/server/auth";
import { NOT_SIGNED_IN } from "@/lib/domain/result";
import { aiPageContext } from "@/lib/domain/aiScreen";
import { abandonTurn, answerTurn, openTurn, prepareTurn } from "@/lib/server/ai/turn";
import { keepTurnPhoto } from "@/lib/server/ai/chatPhotos";
import { keepTurnFile, NOT_A_FILE } from "@/lib/server/ai/chatFiles";
import { AI_FILE_MAX_BYTES, chatFileKind } from "@/lib/domain/chatFiles";
import { AI_PHOTO_MAX_BYTES, isPhotoMediaType } from "@/lib/domain/photoOutput";
import { sniffImage } from "@/lib/domain/uploadFiles";
import { formatNumber } from "@/lib/domain/format";

// One question to the AI assistant, answered as a stream of JSON lines:
//   {type:"start", conversationId, title, model}
//   {type:"status", text}   — what it is looking up now
//   {type:"step", id, kind, text, state, ms?, rows?}
//                           — a look-up starting, done or failed
//   {type:"text", delta}    — a piece of the answer
//   {type:"action", action} — an approval card a proposal made (AiActionCard)
//   {type:"done", costUsd, totalMs?, error?}
// The assistant reads and answers; the one change it makes is a card the
// person approves with a tap (lib/server/ai/actions.ts) — what they decided on
// the chat's cards since its last answer goes with the next question. Each question runs on the chat's model and effort, the owner's for
// everyone (AI assistant settings → Models; lib/domain/aiAnswer chatPlan).
// The turn itself — the access and the month's caps checked before anything
// is spent, the question, the answer and what it cost kept when it ends — is
// the one every channel runs (lib/server/ai/turn.ts, ADR 0064).

export const dynamic = "force-dynamic";
// a question with several look-ups can take minutes — a Deep one longer;
// The route may run this long, and the agent keeps a minute in
// hand to save the answer (AI_ASK_TIMEOUT_MAX)
export const maxDuration = 800; // = TURN_MAX_SECONDS (Next reads a literal here)

/** The largest request read, in bytes and in characters — a question, the
 *  page's context, one photo and one file (base64) fit inside. */
const MAX_BODY = Math.ceil((AI_PHOTO_MAX_BYTES + AI_FILE_MAX_BYTES) * 4 / 3) + 1_000_000;

const NOT_A_PHOTO = "That file is not a photo the assistant can read (JPEG, PNG, WebP or GIF).";

const fail = (status: number, error: string) => Response.json({ error }, { status });

export async function POST(request: Request) {
  const user = await getCurrentUser();
  if (!user) return fail(401, NOT_SIGNED_IN);

  if (Number(request.headers.get("content-length") ?? 0) > MAX_BODY) return fail(413, "The request is too large.");
  let body: { conversationId?: unknown; question?: unknown; page?: unknown; photo?: unknown; file?: unknown };
  try {
    const raw = await request.text();
    if (raw.length > MAX_BODY) return fail(413, "The request is too large.");
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return fail(400, "Bad request.");
    body = parsed as typeof body;
  } catch {
    return fail(400, "Bad request.");
  }
  const question = typeof body.question === "string" ? body.question.trim() : "";
  // one photo with the question (the box's camera): its bytes, checked for what they are when kept
  const photo = typeof body.photo === "string" && body.photo ? Buffer.from(body.photo, "base64") : null;
  if (photo && !isPhotoMediaType(sniffImage(photo))) return fail(415, NOT_A_PHOTO);
  if (photo && photo.length > AI_PHOTO_MAX_BYTES) return fail(413, `The photo is too large (at most ${formatNumber(AI_PHOTO_MAX_BYTES / 1_000_000, 1)} MB).`);
  // one file with the question (the box's paperclip, ADR 0075): a PDF, a workbook or a CSV; what it is is read from its bytes
  const sentFile = body.file as { name?: unknown; data?: unknown } | null | undefined;
  const file = sentFile && typeof sentFile === "object" && typeof sentFile.data === "string" && sentFile.data
    ? { name: typeof sentFile.name === "string" ? sentFile.name : "file", bytes: Buffer.from(sentFile.data, "base64") }
    : null;
  if (file && file.bytes.length > AI_FILE_MAX_BYTES) return fail(413, `The file is too large (at most ${formatNumber(AI_FILE_MAX_BYTES / 1_048_576, 0)} MB).`);
  if (file && !chatFileKind(file.name, file.bytes)) return fail(415, NOT_A_FILE);
  const opened = await openTurn({ user, conversationId: Number(body.conversationId) || null, question });
  if (!opened.ok) return fail(opened.status, opened.error);
  let prepared: Awaited<ReturnType<typeof prepareTurn>>;
  try {
    // the photo kept as the chat's file (its bytes already checked: a photo the API reads)
    const image = photo ? await keepTurnPhoto(user, opened.conversation.id, photo, "chat") : null;
    const kept = file ? await keepTurnFile(user, opened.conversation.id, file.name, file.bytes) : null;
    if (kept && "error" in kept) {
      await abandonTurn(opened, new Error(kept.error));
      return fail(415, kept.error);
    }
    prepared = await prepareTurn(opened, { question, page: aiPageContext(body.page, hiddenTabsOf(user)), images: image ? [image] : [], files: kept ? [kept] : [] });
  } catch (e) {
    await abandonTurn(opened, e);
    return fail(503, "The question could not start. Try again.");
  }

  const enc = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      let open = true;
      const send = (o: object) => {
        if (!open) return;
        try {
          controller.enqueue(enc.encode(`${JSON.stringify(o)}\n`));
        } catch {
          open = false; // the page went away — the answer is still kept
        }
      };
      const { conversation, model } = opened;
      send({ type: "start", conversationId: conversation.id, title: conversation.title, model });
      const outcome = await answerTurn(prepared, {
        signal: request.signal,
        events: {
          status: (text) => send({ type: "status", text }),
          step: (step) => send({ type: "step", ...step }),
          text: (delta) => send({ type: "text", delta }),
          action: (action) => send({ type: "action", action }),
        },
      });
      send({ type: "done", costUsd: outcome.costUsd, totalMs: outcome.totalMs, ...(outcome.error ? { error: outcome.error } : {}) });
      if (open) controller.close();
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "application/x-ndjson; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Accel-Buffering": "no",
    },
  });
}
