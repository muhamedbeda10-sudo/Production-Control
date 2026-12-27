import "server-only";
import { prisma } from "@/lib/db";

/** The files the assistant made, beside those sent to it, among an account's files (AiFile). */
export const MADE_KIND = "made";

/** One of them with its bytes, for its own account alone; null when it is not kept any more. */
export const madeFile = (userId: number, id: number) => prisma.aiFile.findFirst({ where: { id, userId, kind: MADE_KIND }, select: { name: true, type: true, data: true } });
