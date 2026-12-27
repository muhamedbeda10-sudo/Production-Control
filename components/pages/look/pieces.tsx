"use client";

import { createContext, useContext } from "react";
import type { CardKind, CardPiece, CardsHeld } from "@/lib/domain/cardPieces";

/** The lists as the page came with them (#1370). */
const Lists = createContext<CardsHeld | null>(null);
export const CardListsProvider = Lists.Provider;
const NONE: readonly CardPiece[] = [];
/** What a kind of card holds, in the order it is drawn. */
export function usePieces(kind: CardKind): readonly CardPiece[] {
  return useContext(Lists)?.[kind] ?? NONE;
}
