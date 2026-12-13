import { apiAnswer, apiBytes, apiCall, apiRefusal } from "@/lib/server/apiTokens";
import { API_FILE_MAX, keepApiFile } from "@/lib/server/ai/apiFiles";

// POST /api/v1/files[?name=<the file's name>] — a file for the token's account (ADR 0076): the body is its bytes, a
// paper's photo (JPEG, PNG, WebP or GIF) or a plan's Excel file (.xlsx, #603), its kind read from the bytes. Kept as
// the account's file (AiFile); the answer's `fileId` is what propose_record_papers takes as `photo_file_id` (kept with
// the recording as its paper) and propose_plan_file / propose_weekly_plan as `file_id`. A plan file's month is read
// off its name: send it. The token is this route's gate (apiCall).

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  return apiCall(request, async (user) => {
    const bytes = await apiBytes(request, Math.max(...Object.values(API_FILE_MAX)));
    if (bytes instanceof Response) return apiRefusal(413, "invalid", "The file is too large (a photo at most 3.9 MB, an Excel file 4 MB).");
    const kept = await keepApiFile(user, bytes, new URL(request.url).searchParams.get("name"));
    if (typeof kept === "string") return apiRefusal(415, "invalid", kept);
    return apiAnswer({ fileId: kept.fileId, kind: kept.kind, type: kept.type, bytes: bytes.length }, 201);
  });
}
