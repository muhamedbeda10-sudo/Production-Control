// A paper's photo as the app takes it (Record papers, the API's files, WhatsApp): its size and media types. No AI reads
// it in the app (#591).

/** The largest photo sent with a question, in bytes, whatever channel it came through: the Claude API's limit for one
 *  image is 5 MB as base64, which is 4/3 of the file (the chat's camera shrinks a phone photo well below it). */
export const AI_PHOTO_MAX_BYTES = 3_932_160; // = floor(5 MiB × 3/4)

/** What a question says when a photo comes with no words, whatever channel it came through. */
export const AI_PHOTO_QUESTION = "سجّل الورقة دي.";

/** The media types the API reads. */
export const PHOTO_MEDIA_TYPES = ["image/jpeg", "image/png", "image/webp", "image/gif"] as const;
export type PhotoMediaType = (typeof PHOTO_MEDIA_TYPES)[number];
export const isPhotoMediaType = (v: unknown): v is PhotoMediaType => typeof v === "string" && (PHOTO_MEDIA_TYPES as readonly string[]).includes(v);
