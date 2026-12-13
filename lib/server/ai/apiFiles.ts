import "server-only";
import { prisma } from "@/lib/db";
import type { User } from "@prisma/client";
import { AI_PHOTO_MAX_BYTES, isPhotoMediaType } from "@/lib/domain/photoOutput";
import { photoExt, sniffImage } from "@/lib/domain/uploadFiles";
import { PLAN_IMPORT_MAX_BYTES } from "@/lib/domain/planImport";
import { XLSX_TYPE } from "@/lib/domain/aiFiles";
import { isZip } from "@/lib/excel/zipGuard";
import { sha256Hex } from "@/lib/server/importFiles";

// A file sent to the app's API (POST /api/v1/files, ADR 0076), kept as the account's file (AiFile) and named by its
// file # afterwards: a paper's photo (propose_record_papers' photo_file_id keeps it as the recording's paper, ADR 0061)
// or a plan's Excel file (propose_plan_file / propose_weekly_plan read it, #603). Its kind is read from its bytes,
// never taken from the sender; the workbook itself is checked by the reader that opens it (lib/server/workbook.ts).

export type ApiFileKind = "image" | "excel";
/** The largest file of each kind taken. */
export const API_FILE_MAX: Readonly<Record<ApiFileKind, number>> = { image: AI_PHOTO_MAX_BYTES, excel: PLAN_IMPORT_MAX_BYTES };

/** The file kept, or why not (a sentence). `name`: the file's own name (a plan file's month is read off it). */
export async function keepApiFile(user: Pick<User, "id">, bytes: Buffer, name: string | null): Promise<{ fileId: number; kind: ApiFileKind; type: string } | string> {
  const image = sniffImage(bytes);
  const kind: ApiFileKind | null = isPhotoMediaType(image) ? "image" : isZip(bytes) ? "excel" : null;
  if (!kind) return "That file is neither a photo the app reads (JPEG, PNG, WebP or GIF) nor an Excel file (.xlsx).";
  if (bytes.length > API_FILE_MAX[kind]) return `The ${kind === "image" ? "photo" : "Excel file"} is too large (at most ${Math.floor(API_FILE_MAX[kind] / 100_000) / 10} MB).`;
  const type = kind === "image" ? image! : XLSX_TYPE, sha256 = sha256Hex(bytes);
  const fallback = `api-${sha256.slice(0, 12)}${kind === "image" ? photoExt(type) : ".xlsx"}`;
  const file = await prisma.aiFile.create({
    data: { userId: user.id, name: name?.trim().slice(0, 200) || fallback, kind, type, size: bytes.length, sha256, data: new Uint8Array(bytes) },
    select: { id: true },
  });
  return { fileId: file.id, kind, type };
}

/** A file of this kind this account sent, by its file id (a tool's photo_file_id / file_id), with its bytes when asked. */
export function keptFile<B extends boolean = false>(userId: number, fileId: number, kind: ApiFileKind, o: { bytes?: B } = {}) {
  return prisma.aiFile.findFirst({
    where: { id: fileId, userId, kind },
    select: { id: true, name: true, size: true, sha256: true, type: true, data: o.bytes === true },
  });
}
