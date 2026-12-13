// The AI's read of a paper (Read papers on the Plan Tracker bar, app/api/report/read/route.ts): the model it runs on,
// the photo types it takes, the JSON of its reply and what the person reads when the call failed. The old photo
// reader's prompt, rows and order matching left with it (D210, audit AI-10).

/** The model that reads the papers — the most capable, whatever the chat runs on. */
export const PHOTO_READ_MODEL = "claude-opus-5-5";

/** The largest photo sent with a question, in bytes, whatever channel it came through: the Claude API's limit for one
 *  image is 5 MB as base64, which is 4/3 of the file (the chat's camera shrinks a phone photo well below it). */
export const AI_PHOTO_MAX_BYTES = 3_932_160; // = floor(5 MiB × 3/4)

/** What a question says when a photo comes with no words, whatever channel it came through. */
export const AI_PHOTO_QUESTION = "سجّل الورقة دي.";

/** The media types the API reads. */
export const PHOTO_MEDIA_TYPES = ["image/jpeg", "image/png", "image/webp", "image/gif"] as const;
export type PhotoMediaType = (typeof PHOTO_MEDIA_TYPES)[number];
export const isPhotoMediaType = (v: unknown): v is PhotoMediaType => typeof v === "string" && (PHOTO_MEDIA_TYPES as readonly string[]).includes(v);

/** The read in a reply: the JSON of its text (the format above), or null
 *  when there is none to trust — refused, cut off, or not JSON. */
export function photoReadOutput(res: { stop_reason: string | null; content: readonly { type: string; text?: string }[] }): { rows?: unknown; sheetDate?: unknown; note?: unknown } | null {
  if (res.stop_reason === "refusal") return null;
  const text = res.content.flatMap((b) => (b.type === "text" && typeof b.text === "string" ? [b.text] : [])).join("");
  if (!text.trim()) return null;
  try {
    const v: unknown = JSON.parse(text);
    return v && typeof v === "object" && !Array.isArray(v) ? (v as { rows?: unknown; sheetDate?: unknown; note?: unknown }) : null;
  } catch {
    return null;
  }
}

/** What the person reads when the read failed at the API — the cause in a
 *  few words, so a refusal of the request itself (a 400) is told apart from
 *  a busy moment, and can be reported as it is. `status`: the API's HTTP
 *  status, undefined when the call never got an answer. */
export function photoReadFailure(status: number | undefined, message: string): string {
  if (status === 401 || status === 403) return "The server's Claude API key was refused — the owner checks ANTHROPIC_API_KEY.";
  if (status === 413) return "The photos are too large for the AI — send fewer at once.";
  if (status === 429 || status === 529 || (status !== undefined && status >= 500)) return "The AI is busy just now — try again in a moment.";
  if (status === 400) {
    // the API's own sentence, without the JSON around it
    const said = /"message"\s*:\s*"([^"]+)"/.exec(message)?.[1] ?? message;
    return `The AI refused the request (${said.slice(0, 160)}) — send this to the admin.`;
  }
  if (status === undefined) return "The AI could not be reached — check the connection and try again.";
  return `The AI could not read the photo (error ${status}) — try again in a moment.`;
}
