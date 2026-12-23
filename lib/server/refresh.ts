import "server-only";
import { revalidatePath } from "next/cache";

/** The screens a recorded paper, an order, a closing row or a parts map moves: the five pages an order's own, and the pages being built anew (ADR 0134). */
export const FIGURE_SCREENS = ["/today", "/orders", "/trace", "/records", "/handover", "/reports", "/new"] as const;

/** After a write that moves a figure: each of them is read afresh, its faces under it too. */
export function refreshFigures(): void {
  for (const p of FIGURE_SCREENS) revalidatePath(p, "layout");
}
