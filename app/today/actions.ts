"use server";

import { answerPaperSchema, askAgainSchema } from "@/lib/schemas/log";
import { action } from "@/lib/server/action";
import { answerPaper, askAgain } from "@/lib/server/machinePapers";
import { refreshFigures } from "@/lib/server/refresh";

// What Today asks about a missing paper (#1326, R025): a machine that did not work the shift, a paper still to come. No
// figure moves; kept with the accepted findings, under their right.

export const sayOfPaper = action(answerPaperSchema, { can: "quality.accept" }, async (x, { user }) => {
  await answerPaper(x, user.name ?? user.email ?? null);
  refreshFigures();
  return null;
}, "keep the answer");

export const askOfPaper = action(askAgainSchema, { can: "quality.accept" }, async (x) => {
  await askAgain(x);
  refreshFigures();
  return null;
}, "ask about the paper again");
