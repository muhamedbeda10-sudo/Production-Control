"use client";

import { createContext, useContext } from "react";
import { shippedPieces, type CardKind, type CardLists, type CardPiece } from "@/lib/domain/cardPieces";

/** The lists as the page came with them (#1370). */
const Lists = createContext<CardLists>({});
export const CardListsProvider = Lists.Provider;
/** What a kind of card holds, in the order it is drawn. */
export function usePieces(kind: CardKind): readonly CardPiece[] {
  return useContext(Lists)[kind] ?? shippedPieces(kind);
}
