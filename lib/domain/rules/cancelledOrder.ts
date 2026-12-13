// A cancelled order (#400, ADR 0081): one rule for the engine (no order of it) and the screens (shown Cancelled).

/** An order of the plan whose quantity is 0: cancelled (Plan orders › One order, #400; its reason in Change history). A
 *  blank quantity is not a 0 (the plan readers refuse one). */
export const isCancelledOrder = (qty: unknown): boolean => qty === 0;
