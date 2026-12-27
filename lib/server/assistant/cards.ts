import "server-only";
import { randomUUID } from "node:crypto";
import type { AiAction, User } from "@prisma/client";
import { prisma } from "@/lib/db";
import { actionCard } from "@/lib/domain/aiActions";
import { Refused } from "@/lib/domain/assistant/ask";
import { CARD_STATE, CARD_TOLD, CARDS_MOST, CHANGES, type CardShown, type ChangeDef } from "@/lib/domain/assistant/changes";
import { factoryDayISO } from "@/lib/domain/dates";
import { formatDayShort } from "@/lib/domain/format";
import { actingAs, hiddenTabsOf } from "@/lib/server/auth";
import { decideAiAction } from "@/lib/server/ai/actions";
import { AI_ACTIONS, AI_TOOLS, checkToolInput } from "@/lib/server/ai/tools";
import { toolAllowed, toolOpen } from "@/lib/server/ai/tools/types";
import { UserError } from "@/lib/server/errors";
import { paperDay } from "@/lib/server/tracking";
import type { Desk } from "./tools";

// The changes the assistant prepares (ADR 0142): the API's own cards (ADR 0061), so the page's review makes one and the
// page's write saves it, as the person, after their press. One made here is marked, and decided here alone.

const MARK = "asst_";
const GONE = "This change is not there any more. Ask for it again.";

/** The card's fields with the real names and days in the place of the model's symbols. */
function real(d: Desk, def: ChangeDef, input: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(input).map(([k, v]) => {
    if (typeof v !== "string") return [k, v];
    if (def.orders?.includes(k)) {
      const n = d.ledger.nameOf(v);
      if (n?.k !== "O") throw new Refused(`"${v}" is no symbol of an order. Look it up with find.`);
      return [k, n.label];
    }
    if (def.days?.includes(k)) {
      const f = d.ledger.figureOf(v), day = f?.f === "day" ? String(f.v) : v;
      if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) throw new Refused(`"${k}" is a day: write it as year-month-day.`);
      return [k, day];
    }
    // a word of the person's own, or a machine: a symbol in it is what it stands for, and no other symbol belongs in it
    const said = d.ledger.meant(v);
    if (said.includes("[[") || /^a\d+$/.test(said.trim())) throw new Refused(`"${k}" holds a symbol that was never given.`);
    return [k, said];
  }));
}

/** Words of the app for the model: neither a name of the plans nor one that this talk has hidden already. */
export const goingOut = (d: Desk, said: string): string => d.ledger.covered(d.names.hidden(said, d.ledger, true));

/** Prepares one change for the person to press. What the model is told holds no real name. */
export async function prepared(d: Desk, def: ChangeDef, raw: Record<string, unknown>): Promise<string> {
  if (d.cards.length >= CARDS_MOST) throw new Refused("No more changes fit under one answer. Say which are ready, and that the rest comes after them.");
  const tool = AI_TOOLS.find((t) => t.name === def.card)!;
  const input = real(d, def, raw);
  // the reason of a late order is kept on the newest day with papers
  if (def.card === "propose_delay_note") input.day = await paperDay(factoryDayISO(d.now));
  const checked = checkToolInput(tool, input);
  if (!checked.ok) throw new Refused(checked.error);
  // the answer is written behind the request of whoever asked: the page's review sees that account and its rights. Only
  // the preparing runs so; the press is a request of its own
  const got = await actingAs(d.userId, async (user) => {
    const hidden = hiddenTabsOf(user);
    if (!toolOpen(tool, hidden) || !toolAllowed(tool, user, checked.input)) throw new Refused("This account may not make this change. Say so.");
    return tool.run(checked.input, { user, hidden, now: d.now, todayISO: factoryDayISO(d.now), toolUseId: `${MARK}${randomUUID()}` });
  });
  if (!got?.ok || !got.action) throw new Refused(got?.text ?? "This account may not make this change. Say so.");
  // an order has one reason and a shift one mark: put right, it stands in the place of the one before. Two stops are two,
  // unless they are the same letter for letter
  const what = def.card === "propose_machine_stop" ? JSON.stringify(got.action.changes) : def.card === "propose_delay_note" ? String(input.mo) : `${input.day} ${input.shift} ${input.dept}`, key = `${def.card} ${what}`;
  const again = d.cards.findIndex((c) => c.key === key);
  if (again >= 0) d.cards.splice(again, 1);
  d.cards.push({ id: got.action.id, key });
  const ready = d.cards.length > 1 ? ` ${d.cards.length} changes are ready under this answer now.` : "";
  return `${again >= 0 ? "Prepared, in the place of the one before." : "Prepared."}${ready} The app shows it whole under your answer, with the button that saves it. Nothing is saved yet: say in one sentence what is ready, and that it is saved when they press.`;
}

/** Its days as the pages write them. */
const dayed = (s: string) => s.replace(/\b\d{4}-\d{2}-\d{2}\b/g, (d) => formatDayShort(d));
const shownOf = (a: AiAction, now: Date): CardShown => {
  const c = actionCard(a, now), state = CARD_STATE[c.status];
  return {
    id: c.id, title: dayed(c.title), changes: c.changes.map((x) => ({ field: dayed(x.label), after: dayed(x.after), ...(x.before ? { before: dayed(x.before) } : {}) })), state,
    save: CHANGES.find((x) => x.card === a.tool)?.save ?? "Save it",
    error: state === "failed" || state === "old" ? c.error ?? "It was prepared on an earlier day. Ask for it again." : "",
  };
};

/** The cards by their ids, of this person and made here. */
export async function cardsOf(userId: number, ids: readonly number[]): Promise<Map<number, CardShown>> {
  if (!ids.length) return new Map();
  const now = new Date(), rows = await prisma.aiAction.findMany({ where: { id: { in: [...ids] }, userId, toolUseId: { startsWith: MARK } } });
  return new Map(rows.map((a) => [a.id, shownOf(a, now)]));
}

/** The person's press: saved through the page's own write as them, or left. */
export async function decideCard(user: User, id: number, save: boolean): Promise<CardShown> {
  // only one that stands under an answer the person was shown
  const under = await prisma.assistantAsk.count({ where: { talk: { userId: user.id }, state: "done", answer: { path: ["cards"], array_contains: [id] } } });
  if (!under || !(await cardsOf(user.id, [id])).size) throw new UserError(GONE, "stale");
  const r = await decideAiAction(user, id, save, AI_ACTIONS);
  if (!r.ok) throw new UserError(r.error);
  return (await cardsOf(user.id, [id])).get(id)!;
}

/** What became of the cards of this talk, for the model: it does not see the presses. */
export async function cardsTold(d: Desk, ids: readonly number[]): Promise<string> {
  const cards = [...(await cardsOf(d.userId, ids)).values()];
  return cards.length ? `Of the changes you prepared in this talk: ${cards.map((c) => `${goingOut(d, c.title)}: ${CARD_TOLD[c.state]}`).join("; ")}.` : "";
}
