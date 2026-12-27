"use client";

import type { ReactNode } from "react";
import { StepBar, StepMaker } from "hadi-ui";
import { MACRO_LIMITS, type PageStep } from "@/lib/domain/macros";

/** The bar a new macro is made with, from page to page (#1367). */
export function NewMacro({ onClose, ...p }: { /** The page on screen as a step. */ page: () => PageStep; busy: boolean; fault: ReactNode; onKeep: (name: string, steps: PageStep[]) => void; onClose: () => void }) {
  return <StepMaker<PageStep> {...p} most={MACRO_LIMITS.steps} onClose={onClose} />;
}
/** The bar that leads through the pages of a macro. */
export function MacroBar({ onClose, ...p }: { label: string; steps: string[]; at: number; onStep: (at: number) => void; onClose: () => void }) {
  return <StepBar {...p} onStop={onClose} />;
}
