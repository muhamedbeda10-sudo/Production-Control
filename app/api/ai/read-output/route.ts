import Anthropic from "@anthropic-ai/sdk";
import { AI_IMPORTS_OFF, aiImportsOn } from "@/lib/server/aiImports";
import { prisma } from "@/lib/db";
import { getCurrentUser } from "@/lib/server/auth";
import { aiStatusFor, apiKeyOf } from "@/lib/server/ai/access";
import { photoDeptsOf, photoOrders } from "@/lib/server/photoOutput";
import { getRecordingSlot } from "@/lib/server/recordingSlot";
import { dayRecordedRows, priorImports, sha256Hex } from "@/lib/server/importFiles";
import { isSha256 } from "@/lib/domain/importGuard";
import { AI_DENY_TEXT, NO_TOKENS, addTokens, costUsd, type AiTokens } from "@/lib/domain/ai";
import { factoryDayISO } from "@/lib/domain/dates";
import {
  PHOTO_MAX_IMAGES, photoReadFormat, photoReadFailure, PHOTO_READ_MODEL, isPhotoMediaType, photoReadOutput, photoReadPrompt, photoRows, photoSheetDate,
  type PhotoLine, type PhotoMediaType, type PhotoSheet, type RawPhotoRow,
} from "@/lib/domain/photoOutput";

// A department's production sheet, photographed on the Plan Tracker, read by
// the AI (Opus, PHOTO_READ_MODEL) into rows the person checks in a popup
// before anything is recorded — this route only reads; the popup's Save
// records through the Floor's own rules (app/tracker/photoActions.ts). The
// assistant's access and caps hold, and what the read cost is counted on the
// person like a question (AiUsage).
// Each photo is known by the SHA-256 of the file as it was picked (the page
// sends it; the photo it sends is a shrunk copy): the read says whether that
// very photo was saved from before (ImportFile), and what the Daily log
// already holds on the sheets' days (lib/domain/importGuard.ts).

export const dynamic = "force-dynamic";
export const maxDuration = 300;

/** The largest request read — four photos the page has already shrunk. */
const MAX_BODY = 16_000_000;
/** One photo's base64 at most — the API's own limit is 5 MB of image. */
const MAX_IMAGE_B64 = 6_800_000;

const fail = (status: number, error: string) => Response.json({ error }, { status });

export async function POST(request: Request) {
  const user = await getCurrentUser();
  if (!user) return fail(401, "You are not logged in — refresh the page.");
  if (!aiImportsOn()) return fail(403, AI_IMPORTS_OFF);
  // the line's sheet the photo is of — the transformers' unless the LV tracker sent it
  const line: PhotoLine = new URL(request.url).searchParams.get("line") === "LV" ? "LV" : "TR";
  const depts = photoDeptsOf(user, line);
  if (depts.length === 0) return fail(403, `You record no ${line === "LV" ? "LV stage" : "department"} — ask the admin for its key.`);

  if (Number(request.headers.get("content-length") ?? 0) > MAX_BODY) return fail(413, "The photos are too large — send fewer at once.");
  let images: { mediaType: PhotoMediaType; data: string }[];
  let picked: { sha256?: unknown; name?: unknown; size?: unknown }[] = [];
  try {
    const raw = await request.text();
    if (raw.length > MAX_BODY) return fail(413, "The photos are too large — send fewer at once.");
    const body = JSON.parse(raw) as { images?: unknown; files?: unknown };
    if (Array.isArray(body.files)) picked = body.files.map((f) => (f && typeof f === "object" ? f : {}));
    if (!Array.isArray(body.images) || body.images.length === 0) return fail(400, "Pick a photo.");
    if (body.images.length > PHOTO_MAX_IMAGES) return fail(400, `At most ${PHOTO_MAX_IMAGES} photos at once.`);
    images = body.images.map((x) => {
      const o = x as { mediaType?: unknown; data?: unknown };
      if (!isPhotoMediaType(o.mediaType) || typeof o.data !== "string" || !o.data || o.data.length > MAX_IMAGE_B64 || !/^[A-Za-z0-9+/=]+$/.test(o.data)) throw new Error("bad image");
      return { mediaType: o.mediaType, data: o.data };
    });
  } catch {
    return fail(400, "That file could not be read as a photo — send a JPEG or PNG.");
  }

  const status = await aiStatusFor(user);
  if (!status.ok) return fail(403, AI_DENY_TEXT[status.reason!]);
  const apiKey = apiKeyOf();
  if (!apiKey) return fail(503, "The server has no Claude API key — set ANTHROPIC_API_KEY on the server and restart the app.");

  // each photo's hash — the picked file's own, as the page sent it; else the shrunk copy's — and the saves already made from it
  const files = images.map((im, i) => {
    const f = picked[i] ?? {};
    const size = Number(f.size);
    return { sha256: isSha256(f.sha256) ? f.sha256 : sha256Hex(Buffer.from(im.data, "base64")), name: String(f.name ?? "").slice(0, 200), size: Number.isInteger(size) && size >= 0 ? size : 0 };
  });
  const prior = await priorImports("photo", files.map((f) => f.sha256));

  const now = new Date();
  const [orders, slot] = await Promise.all([photoOrders(line), getRecordingSlot(now)]);
  const todayISO = factoryDayISO(now);
  // counted before the call, finished after it — what the caps read
  const usage = await prisma.aiUsage.create({ data: { userId: user.id, model: PHOTO_READ_MODEL, question: `📷 ${line === "LV" ? "LV " : ""}Production photo read (${images.length} photo${images.length === 1 ? "" : "s"})` } });
  const startedAt = Date.now();
  try {
    const client = new Anthropic({ apiKey, maxRetries: 2, timeout: (maxDuration - 30) * 1000 });
    const system = photoReadPrompt({ orders, depts, dayISO: todayISO, line });
    // each photo is a sheet of its own, read on its own — its rows, its date,
    // its note — so one upload can carry several departments' sheets; the
    // reads run side by side, and one failing leaves the others standing
    const reads = await Promise.allSettled(images.map((im) => client.messages.create({
      model: PHOTO_READ_MODEL,
      max_tokens: 16_000,
      system,
      // the read comes back as JSON in this format — the model may not be
      // forced to call a tool (tool_choice "tool" is a 400 on it)
      output_config: { format: photoReadFormat(line) },
      messages: [{
        role: "user",
        content: [
          { type: "image" as const, source: { type: "base64" as const, media_type: im.mediaType, data: im.data } },
          { type: "text" as const, text: "Read the production on this sheet." },
        ],
      }],
    })));
    let tokens: AiTokens = NO_TOKENS;
    const sheets: PhotoSheet[] = reads.map((r, i) => {
      if (r.status === "rejected") {
        const e = r.reason;
        console.error(`AI photo read failed (photo ${i + 1})`, e);
        return { rows: [], note: "", sheetDate: null, truncated: false, error: photoReadFailure(e instanceof Anthropic.APIError ? e.status : undefined, e instanceof Error ? e.message : String(e)) };
      }
      const res = r.value;
      tokens = addTokens(tokens, {
        inputTokens: res.usage.input_tokens ?? 0,
        outputTokens: res.usage.output_tokens ?? 0,
        cacheReadTokens: res.usage.cache_read_input_tokens ?? 0,
        cacheWriteTokens: res.usage.cache_creation_input_tokens ?? 0,
      });
      const read = photoReadOutput(res);
      const input = read ?? {};
      const raw = Array.isArray(input.rows) ? (input.rows as RawPhotoRow[]) : [];
      return {
        rows: photoRows(raw, orders, line, i),
        note: typeof input.note === "string" ? input.note.slice(0, 500)
          : read ? ""
          : res.stop_reason === "refusal" ? "The AI declined to read this photo — try a clear photo of the production sheet."
          : res.stop_reason === "max_tokens" ? ""
          : "The AI's read could not be used — try again.",
        sheetDate: photoSheetDate(input.sheetDate, todayISO),
        truncated: res.stop_reason === "max_tokens",
        error: null,
      };
    });
    const cost = costUsd(PHOTO_READ_MODEL, tokens);
    const failed = sheets.filter((x) => x.error).length;
    await prisma.aiUsage.update({
      where: { id: usage.id },
      data: { calls: reads.length, ...tokens, costUsd: cost, totalMs: Date.now() - startedAt, finishedAt: new Date(), ...(failed ? { error: `${failed} of ${reads.length} photos not read` } : {}) },
    });
    // every photo failed: the reason, as a single read's would be
    if (failed === sheets.length) return fail(502, sheets[0].error!);
    const recorded = await dayRecordedRows(sheets.map((x) => x.sheetDate ?? slot.dayISO));
    return Response.json({
      line, sheets, orders, depts, slot: { dayISO: slot.dayISO }, todayISO, costUsd: cost,
      isAdmin: user.isAdmin, files: files.map((f) => ({ ...f, prior: prior.get(f.sha256) ?? [] })), recorded,
    });
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    console.error("AI photo read failed", e);
    await prisma.aiUsage.update({ where: { id: usage.id }, data: { error: msg.slice(0, 300), totalMs: Date.now() - startedAt, finishedAt: new Date() } }).catch(() => {});
    // the cause in words — a refused request is not "try again"
    const status = e instanceof Anthropic.APIError ? e.status : undefined;
    return fail(502, photoReadFailure(status, msg));
  }
}
