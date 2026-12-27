import "server-only";
import { Prisma } from "@prisma/client";
import { prisma, withAuditReason } from "@/lib/db";
import { checkPieces } from "@/lib/domain/cardPieceWords";
import { isCardKind, keptPieces, type CardKind, type CardLists, type CardPiece } from "@/lib/domain/cardPieces";
import { logError } from "./errorLog";
import { UserError } from "./errors";

// What the cards hold (#1370): one row a kind, none = the card as it came. The pages, the API and the assistant read and
// write it here. The older list is in Change history; saving it again is the way back.

/** The lists that were changed. A card never waits on them: when they cannot be read the cards are as they came. */
export async function cardLists(): Promise<CardLists> {
  try {
    const rows = await prisma.cardList.findMany({ select: { kind: true, pieces: true } });
    return Object.fromEntries(rows.flatMap((r) => (isCardKind(r.kind) ? [[r.kind, keptPieces(r.kind, r.pieces)]] : [])));
  } catch (e) {
    logError("the cards' lists could not be read", e);
    return {};
  }
}

/** Saves what a kind of card holds; null = the card as it came. Every page shows it once it is loaded again. */
export async function saveCardList(kind: CardKind, pieces: readonly CardPiece[] | null, reason: string, by: string | null): Promise<void> {
  const wrong = pieces && checkPieces(kind, pieces);
  if (wrong) throw new UserError(wrong);
  if (!reason.trim()) throw new UserError("Say why in a few words: it is kept in Change history.");
  await withAuditReason(reason.trim(), async () => {
    if (!pieces) { await prisma.cardList.deleteMany({ where: { kind } }); return; }
    const data = { pieces: pieces.map((p) => ({ id: p.id, ...(p.most ? { most: p.most } : {}) })) as Prisma.InputJsonValue, updatedBy: by };
    await prisma.cardList.upsert({ where: { kind }, create: { kind, ...data }, update: data });
  });
}
