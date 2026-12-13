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

/** The papers in these states after paper `after`, oldest first, a page at a time, as the API lists them (no bytes,
 *  the photo's address); `more` when a next page follows (ask again with `after` = the last id). */
export async function listWaitingPapers(states: readonly WaitingState[], after = 0, take = 100) {
  const rows = await prisma.waitingPaper.findMany({ where: { state: { in: [...states] }, id: { gt: after } }, orderBy: { id: "asc" }, take: take + 1, select: LISTED });
  return { papers: rows.slice(0, take).map(shown), more: rows.length > take };
}

/** A paper's photo: its bytes and type, or null (none, or cleared). */
export async function waitingPaperPhoto(id: number) {
  const p = await prisma.waitingPaper.findUnique({ where: { id }, select: { photo: true, photoType: true } });
  return p?.photo && p.photoType ? { bytes: Buffer.from(p.photo), type: p.photoType } : null;
}

/** Why a paper takes no card now (none such, recorded, not a paper), or null: a paper still waiting or with a
 *  question does. */
const closedWhy = (id: number, p: { state: string } | null): string | null =>
  !p ? `There is no waiting paper #${id}.`
    : OPEN_WAITING.includes(p.state as WaitingState) ? null
    : `Waiting paper #${id} is ${p.state}: only a waiting paper or one with a question takes a card.`;

/** A paper still to be worked, as a recording takes it: its photo, to keep under its hash as Record papers keeps a
 *  paper (none for a paper of words); or why not. */
export async function openWaitingPaper(id: number): Promise<{ id: number; photo: { sha256: string; ext: string; name: string; size: number; bytes: Buffer } | null } | string> {
  const p = await prisma.waitingPaper.findUnique({ where: { id }, select: { state: true, photo: true, photoType: true, sha256: true, size: true } });
  const why = closedWhy(id, p);
  if (why || !p) return why ?? "";
  if (!p.photo || !p.photoType || !p.sha256) return { id, photo: null };
  const ext = photoExt(p.photoType);
  return { id, photo: { sha256: p.sha256, ext, name: `whatsapp-${id}${ext}`, size: p.size ?? p.photo.length, bytes: Buffer.from(p.photo) } };
}

/** Why a card on this paper may not run now (it was recorded or marked not a paper since), or null. */
export async function waitingPaperClosed(id: number): Promise<string | null> {
  return closedWhy(id, await prisma.waitingPaper.findUnique({ where: { id }, select: { state: true } }));
}

/** A recording of a paper's rows linked to it (once): the card that recorded them calls it. */
export async function linkWaitingRecording(id: number, recordingId: number): Promise<void> {
  await prisma.waitingPaper.updateMany({ where: { id, NOT: { recordingIds: { has: recordingId } } }, data: { recordingIds: { push: recordingId } } });
}

/** A paper marked: a question on it, recorded, not a paper (its photo and words cleared), or back to waiting; its
 *  note replaced when one is sent, kept otherwise. The answer: the paper as listed, or why not. */
export async function markWaitingPaper(id: number, to: WaitingState, note?: string): Promise<WaitingPaperShown | string> {
  return prisma.$transaction(async (tx) => {
    const p = await tx.waitingPaper.findUnique({ where: { id }, select: { state: true, note: true, recordingIds: true } });
    if (!p) return `There is no waiting paper #${id}.`;
    const why = waitingChangeError(p.state as WaitingState, to, note ?? p.note ?? "", p.recordingIds.length);
    if (why) return why;
    const cleared = to === "not-a-paper" ? { photo: null, photoType: null, sha256: null, size: null, text: "" } : {};
    const noted = note === undefined ? {} : { note: note.trim() || null };
    return shown(await tx.waitingPaper.update({ where: { id }, data: { state: to, ...noted, ...cleared }, select: LISTED }));
  });
}
