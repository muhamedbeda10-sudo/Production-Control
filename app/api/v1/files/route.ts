import { apiAnswer, apiCall, apiRefusal } from "@/lib/server/apiTokens";
import { keepTurnPhoto } from "@/lib/server/ai/chatPhotos";
import { AI_PHOTO_MAX_BYTES } from "@/lib/domain/photoOutput";
import { formatNumber } from "@/lib/domain/format";

// POST /api/v1/files — a paper's photo for the token's account (ADR 0075): the body is the photo's bytes (JPEG, PNG,
// WebP or GIF; its type read from the bytes). Kept as the assistant keeps a chat's photo, on no chat; the answer's
// `fileId` is what propose_record_papers takes as `photo_file_id`, which keeps it with the recording as its paper.
// The token is this route's gate (apiCall).

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  return apiCall(request, async (user) => {
    const tooLarge = () => apiRefusal(413, "invalid", `The photo is too large (at most ${formatNumber(AI_PHOTO_MAX_BYTES / 1_000_000, 1)} MB).`);
    if (Number(request.headers.get("content-length") ?? 0) > AI_PHOTO_MAX_BYTES) return tooLarge();
    const bytes = Buffer.from(await request.arrayBuffer());
    if (bytes.length > AI_PHOTO_MAX_BYTES) return tooLarge();
    const kept = await keepTurnPhoto(user, null, bytes, "api");
    if (!kept) return apiRefusal(415, "invalid", "That file is not a photo the app reads (JPEG, PNG, WebP or GIF).");
    return apiAnswer({ fileId: kept.fileId, type: kept.mediaType, bytes: bytes.length }, 201);
  });
}
