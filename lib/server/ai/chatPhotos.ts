import "server-only";
import { prisma } from "@/lib/db";
import type { User } from "@prisma/client";
import { isPhotoMediaType } from "@/lib/domain/photoOutput";
import { photoExt, sniffImage } from "@/lib/domain/uploadFiles";
import { sha256Hex } from "@/lib/server/importFiles";

// A photo sent to the assistant with a question (the app's chat or WhatsApp, ADR 0064): kept as the chat's file
// (AiFile), sent to the model with that question only, and named by its file # afterwards — a tool reads it back by
// that number (propose_record_papers keeps it as the recording's paper, ADR 0061).

/** A photo sent with the question (kept as the chat's AiFile): the model sees it with this question only; what is
 *  kept of the chat names it instead, so the kept chat never carries the picture again. */
export interface TurnImage {
  fileId: number;
  mediaType: "image/jpeg" | "image/png" | "image/webp" | "image/gif";
  base64: string;
}

/** A photo sent with a question, kept as the chat's file (whatever channel it came through) and as the model sees it;
 *  null when its bytes are no photo the API reads. Its type is read from its bytes, never taken from the sender. A
 *  photo sent to the app's API (ADR 0076) is kept on no chat (`conversationId` null). */
export async function keepTurnPhoto(user: Pick<User, "id">, conversationId: number | null, bytes: Buffer, from: string): Promise<TurnImage | null> {
  const type = sniffImage(bytes);
  if (!isPhotoMediaType(type)) return null;
  const sha256 = sha256Hex(bytes);
  const file = await prisma.aiFile.create({
    data: { userId: user.id, conversationId, name: `${from}-${sha256.slice(0, 12)}${photoExt(type)}`, kind: "image", type, size: bytes.length, sha256, data: new Uint8Array(bytes) },
    select: { id: true },
  });
  return { fileId: file.id, mediaType: type, base64: bytes.toString("base64") };
}

/** What the model is told of the photo that goes with this question: the file a tool names it by (photo_file_id). */
export const photoNote = (image: Pick<TurnImage, "fileId">) => `The photo with this question is kept as the chat's file #${image.fileId}.`;

/** A photo kept on this person's chats, by its file id (a tool's photo_file_id): only on `conversationId` when named
 *  (null: one sent to the API, on no chat), with its bytes when asked. */
export function keptPhoto<B extends boolean = false>(userId: number, fileId: number, o: { conversationId?: number | null; bytes?: B } = {}) {
  return prisma.aiFile.findFirst({
    where: { id: fileId, userId, kind: "image", ...(o.conversationId !== undefined ? { conversationId: o.conversationId } : {}) },
    select: { id: true, name: true, size: true, sha256: true, type: true, data: o.bytes === true },
  });
}
