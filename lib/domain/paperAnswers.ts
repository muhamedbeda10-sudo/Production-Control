// What a person answers about a paper that did not come in (R025, #1326). Pure.

/** What a person answered about a machine's or a department's paper, as it is kept (`QualityAccepted.mark`). */
export const PAPER_ANSWERS = ["nowork", "coming"] as const;
export type PaperAnswer = (typeof PAPER_ANSWERS)[number];
export const ANSWER_SAID: Record<PaperAnswer, { button: string; reason: string }> = {
  nowork: { button: "Did not work", reason: "The machine did not work this shift" },
  coming: { button: "Coming", reason: "The paper of this shift is still to come" },
};
