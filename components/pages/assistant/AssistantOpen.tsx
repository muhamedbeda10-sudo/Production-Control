"use client";

import { AssistantButton } from "hadi-ui";
import { isBusy, useHeld } from "./conversation";

/** The assistant's button in the corner; it says when an answer is being written while the panel is closed. */
export default function AssistantOpen({ open, onOpen }: { open: boolean; onOpen: (open: boolean) => void }) {
  const busy = isBusy(useHeld());
  return <AssistantButton open={open} onOpen={onOpen} busy={busy && !open} />;
}
