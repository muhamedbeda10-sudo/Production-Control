"use client";

import { StepBar } from "hadi-ui";

/** The bar at the foot that leads through the pages of the day. */
export default function DayRound({ steps, at, onStep, onStop }: { steps: readonly { label: string }[]; at: number; onStep: (at: number) => void; onStop: () => void }) {
  return <StepBar label="The day's round" steps={steps.map((s) => s.label)} at={at} onStep={onStep} onStop={onStop} />;
}
