// A paper sent on WhatsApp waits for Hermes, who records it through the API (ADR 0079, #592). The words of its states
// and what may be asked of one. Pure: no database (lib/server/waitingPapers.ts keeps them).

/** waiting: nobody has looked at it yet · question: something on it is unclear, asked in `note` · recorded: its rows
 *  are in (its recordings linked) · not-a-paper: nothing to record (its photo and words cleared). */
export const WAITING_STATES = ["waiting", "question", "recorded", "not-a-paper"] as const;
export type WaitingState = (typeof WAITING_STATES)[number];
export const isWaitingState = (v: unknown): v is WaitingState => typeof v === "string" && (WAITING_STATES as readonly string[]).includes(v);

/** The states still to be worked: a new card may be made on a paper in these only. */
export const OPEN_WAITING: readonly WaitingState[] = ["waiting", "question"];

/** The longest note kept on a paper. */
export const WAITING_NOTE_MAX = 1000;

/** A state change asked of a paper, or why it cannot be: not a paper is final (its photo and words are gone), a
 *  question needs its words (the note sent, else the one it has), and a paper is recorded only once a recording of its
 *  rows is linked to it. */
export function waitingChangeError(from: WaitingState, to: WaitingState, note: string, recordings: number): string | null {
  if (from === "not-a-paper" && to !== from) return "This paper was marked not a paper: its photo and words are gone, so it cannot be worked again.";
  if (to === "question" && !note.trim()) return "A question needs its words in `note`.";
  if (to === "recorded" && recordings === 0) return "No rows of this paper are recorded yet: record them with propose_record_papers (waiting_paper_id) and approve the card first.";
  if (note.length > WAITING_NOTE_MAX) return `The note is too long (at most ${WAITING_NOTE_MAX} characters).`;
  return null;
}
