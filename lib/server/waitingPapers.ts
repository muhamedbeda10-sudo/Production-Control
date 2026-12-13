import "server-only";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { isPhotoMediaType } from "@/lib/domain/photoOutput";
import { photoExt, sniffImage } from "@/lib/domain/uploadFiles";
import { OPEN_WAITING, waitingChangeError, type WaitingState } from "@/lib/domain/waitingPapers";
import { sha256Hex } from "@/lib/server/importFiles";

// The papers sent on WhatsApp, waiting to be recorded (ADR 0079, #592): kept as they came by the channel
// (lib/server/whatsapp/inbound.ts), listed and marked through the API for Hermes (app/api/v1/papers), and taken as a
// recording's paper by propose_record_papers (waiting_paper_id), which links the recording back. Nothing here reads a
// paper: Hermes does, outside the app.

/** One message's paper kept: a photo (its type read from its bytes) or words. "imageType": the bytes are no photo
 *  the app keeps. */
export async function keepWaitingPaper(m: { messageId: number; senderId: number; text: string; photo?: Buffer }): Promise<{ id: number } | "imageType"> {
  let photo = {};
  if (m.photo) {
    const type = sniffImage(m.photo);
    if (!isPhotoMediaType(type)) return "imageType";
    photo = { photo: new Uint8Array(m.photo), photoType: type, sha256: sha256Hex(m.photo), size: m.photo.length };
  }
  return prisma.waitingPaper.create({
    data: { messageId: m.messageId, senderId: m.senderId, kind: m.photo ? "image" : "text", text: m.text.trim(), ...photo },
    select: { id: true },
  });
}

const LISTED = {
  id: true, kind: true, text: true, photoType: true, size: true, state: true, note: true, recordingIds: true, createdAt: true, updatedAt: true,
  sender: { select: { id: true, name: true } }, message: { select: { via: true } },
} as const;

/** A paper as the API shows it: no bytes, its photo's address. */
const shown = ({ message, photoType, ...r }: Prisma.WaitingPaperGetPayload<{ select: typeof LISTED }>) =>
  ({ ...r, via: message.via, photo: photoType ? `/api/v1/papers/${r.id}/image` : null });
export type WaitingPaperShown = ReturnType<typeof shown>;

/** The papers in these states, oldest first (at most `take`), as the API lists them: no bytes, the photo's address. */
export async function listWaitingPapers(states: readonly WaitingState[], take = 100) {
  const rows = await prisma.waitingPaper.findMany({ where: { state: { in: [...states] } }, orderBy: { id: "asc" }, take, select: LISTED });
  return rows.map(shown);
}

/** A paper's photo: its bytes and type, or null (none, or cleared). */
export async function waitingPaperPhoto(id: number) {
  const p = await prisma.waitingPaper.findUnique({ where: { id }, select: { photo: true, photoType: true } });
  return p?.photo && p.photoType ? { bytes: Buffer.from(p.photo), type: p.photoType } : null;
}

/** A paper still to be worked, as a recording takes it for its paper: its photo kept under its hash, as Record papers
 *  keeps a paper; or why not. */
export async function openWaitingPaper(id: number): Promise<{ id: number; sha256: string; ext: string; name: string; size: number; bytes: Buffer } | string> {
  const p = await prisma.waitingPaper.findUnique({ where: { id }, select: { state: true, photo: true, photoType: true, sha256: true, size: true } });
  if (!p) return `There is no waiting paper #${id}.`;
  if (!OPEN_WAITING.includes(p.state as WaitingState)) return `Waiting paper #${id} is ${p.state}: only a waiting paper or one with a question takes a new card.`;
  if (!p.photo || !p.photoType || !p.sha256) return `Waiting paper #${id} has no photo: leave waiting_paper_id out for rows typed from its words.`;
  const ext = photoExt(p.photoType);
  return { id, sha256: p.sha256, ext, name: `whatsapp-${id}${ext}`, size: p.size ?? p.photo.length, bytes: Buffer.from(p.photo) };
}

/** A recording of a paper's rows linked to it (once): the card that recorded them calls it. */
export async function linkWaitingRecording(id: number, recordingId: number): Promise<void> {
  await prisma.$executeRaw`UPDATE "WaitingPaper" SET "recordingIds" = array_append("recordingIds", ${recordingId}), "updatedAt" = now()
    WHERE "id" = ${id} AND NOT (${recordingId} = ANY("recordingIds"))`;
}

/** A paper marked: a question on it, recorded, not a paper (its photo and words cleared), or back to waiting. The
 *  answer: the paper as listed, or why not. */
export async function markWaitingPaper(id: number, to: WaitingState, note: string): Promise<WaitingPaperShown | string> {
  return prisma.$transaction(async (tx) => {
    const p = await tx.waitingPaper.findUnique({ where: { id }, select: { recordingIds: true } });
    if (!p) return `There is no waiting paper #${id}.`;
    const why = waitingChangeError(to, note, p.recordingIds.length);
    if (why) return why;
    const cleared = to === "not-a-paper" ? { photo: null, photoType: null, sha256: null, size: null, text: "" } : {};
    return shown(await tx.waitingPaper.update({ where: { id }, data: { state: to, note: note.trim() || null, ...cleared }, select: LISTED }));
  });
}
