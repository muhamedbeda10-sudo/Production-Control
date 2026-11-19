import "server-only";
import { prisma } from "@/lib/db";

/** The fields of a file a caller may ask for (AiFile's columns). */
type FileField = "name" | "kind" | "type" | "data" | "createdAt" | "size";

/** A file of the assistant's (an AiFile row) this person may open: their
 *  own — attached or made in their chat — or one an inbox report of theirs
 *  carries (the Excel an automation's run made, lib/server/automations/
 *  runner.ts). The row with the fields asked for, or null. One read for an
 *  own file; the inbox is asked only about someone else's. */
export async function aiFileFor<F extends FileField>(userId: number, id: number, select: Record<F, true>): Promise<Pick<AiFileRow, F> | null> {
  const f = (await prisma.aiFile.findUnique({ where: { id }, select: { ...select, userId: true } })) as (Pick<AiFileRow, F> & { userId: number }) | null;
  if (!f) return null;
  if (f.userId === userId) return f;
  const carried = await prisma.aiInboxItem.findFirst({ where: { userId, fileIds: { has: id } }, select: { id: true } });
  return carried ? f : null;
}

interface AiFileRow {
  name: string;
  kind: string;
  type: string;
  data: Uint8Array;
  createdAt: Date;
  size: number;
}
