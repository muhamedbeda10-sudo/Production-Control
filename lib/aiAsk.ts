"use client";

import type { AiTarget } from "@/lib/domain/aiExplain";

// A question handed to the assistant from somewhere else on the page (a
// cockpit decision's "Ask the assistant", a right-click's "Ask AI"): kept
// here until the chat takes it — the chat may not be made yet (the window
// loads the first time it opens), or may be answering — and announced to a
// chat already there. The chat takes it into a new chat (so no what-if kept
// in an older one colours the answer). A plain hand-over is put in the box
// for the person to send: nothing is spent until they do. An "Ask AI" hands
// over what was clicked (`about`), not words: the chat keeps it as a chip
// over an empty box, for the person to type what they want to know about it
// — or to send as it is, to have it explained.

const EVENT = "ai:ask";

/** What an "Ask AI" was picked on, and the screen it is on. */
export interface HandedAbout {
  target: AiTarget;
  page?: string;
}

export interface HandedQuestion {
  question: string;
  about: HandedAbout | null;
}

let pending: HandedQuestion | null = null;
export function handToAssistant(question: string, opts: { about?: HandedAbout } = {}) {
  pending = { question, about: opts.about ?? null };
  window.dispatchEvent(new Event(EVENT));
}

/** The question waiting for the chat, taken (once). */
export function takeHandedQuestion(): HandedQuestion | null {
  const q = pending;
  pending = null;
  return q;
}

/** Told when a question is handed over; returns the unsubscribe. */
export function onHandedQuestion(fn: () => void): () => void {
  window.addEventListener(EVENT, fn);
  return () => window.removeEventListener(EVENT, fn);
}
