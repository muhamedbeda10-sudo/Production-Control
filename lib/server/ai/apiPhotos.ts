import "server-only";
import { prisma } from "@/lib/db";
import type { User } from "@prisma/client";
import { isPhotoMediaType, type PhotoMediaType } from "@/lib/domain/photoOutput";
import { photoExt, sniffImage } from "@/lib/domain/uploadFiles";
import { sha256Hex } from "@/lib/server/importFiles";

// A paper's photo sent to the app's API (POST /api/v1/files, ADR 0076): kept as the account's file (AiFile) and named
// by its file # afterwards — propose_record_papers reads it back by that number (photo_file_id) and keeps it as the
// recording's paper (ADR 0061).

/** A photo kept as the account's file; null when its bytes are no photo the app reads. Its type is read from its
 *  bytes, never taken from the sender. */
export async function keepApiPhoto(user: Pick<User, "id">, bytes: Buffer): Promise<{ fileId: number; mediaType: PhotoMediaType } | null> {
  const type = sniffImage(bytes);
  if (!isPhotoMediaType(type)) return null;
  const sha256 = sha256Hex(bytes);
  const file = await prisma.aiFile.create({
    data: { userId: user.id, name: `api-${sha256.slice(0, 12)}${photoExt(type)}`, kind: "image", type, size: bytes.length, sha256, data: new Uint8Array(bytes) },
    select: { id: true },
  });
  return { fileId: file.id, mediaType: type };
}

/** A photo this account sent, by its file id (a tool's photo_file_id), with its bytes when asked. */
export function keptPhoto<B extends boolean = false>(userId: number, fileId: number, o: { bytes?: B } = {}) {
  return prisma.aiFile.findFirst({
    where: { id: fileId, userId, kind: "image" },
    select: { id: true, name: true, size: true, sha256: true, type: true, data: o.bytes === true },
  });
}
