import "server-only";
import { randomUUID } from "node:crypto";
import type { AiAction, User } from "@prisma/client";
import { prisma } from "@/lib/db";
import { actionCard } from "@/lib/domain/aiActions";
import { Refused } from "@/lib/domain/assistant/ask";
import { CARD_STATE, CARD_TOLD, CARDS_MOST, CHANGES, type CardShown, type ChangeDef } from "@/lib/domain/assistant/changes";
import { edited, paperShown, recordsOf, ROW_KINDS, type RowEdit } from "@/lib/domain/assistant/records";
import { factoryDayISO } from "@/lib/domain/dates";
import { formatDayShort } from "@/lib/domain/format";
import { actingAs, hiddenTabsOf } from "@/lib/server/auth";
import { decideAiAction } from "@/lib/server/ai/actions";
import { AI_ACTIONS, AI_TOOLS, checkToolInput } from "@/lib/server/ai/tools";
import { toolAllowed, toolOpen } from "@/lib/server/ai/tools/types";
import { UserError } from "@/lib/server/errors";
import { paperUrl } from "@/lib/server/uploads";
import { paperDay } from "@/lib/server/tracking";
import type { Desk } from "./tools";

// The changes the assistant prepares (ADR 0142): the API's own cards (ADR 0061), so the page's review makes one and the
// page's write saves it, as the person, after their press. One made here is marked, and decided here alone.

const MARK = "asst_";
/** The lines of the app's own card that say one row each. */
const RECORDS = "propose_record_papers", ROW_LINE = /^(Production|Attendance|Extra work) \d+$|^Paper$/;
const GONE = "This change is not there any more. Ask for it again.";

/** What became of the photo a paper's rows were read off: its number among the account's files. */
function photoOf(d: Desk, symbol: unknown): number | null {
  if (symbol === undefined) return null;
  const f = typeof symbol === "string" ? d.papers.get(symbol.trim()) : undefined;
  if (!f) throw new Refused(`"${String(symbol)}" is no file of this talk.`);
  return f.id;
}

/** The card's fields with the real names and days in the place of the model's symbols. */
function real(d: Desk, def: ChangeDef, input: Record<string, unknown>): Record<string, unknown> {
  // a word of the person's own, or a machine: a symbol in it is what it stands for, and no other symbol belongs in it
  const said = (k: string, v: string): string => {
    const s = d.ledger.meant(v);
    if (s.includes("[[") || /^a\d+$/.test(s.trim())) throw new Refused(`"${k}" holds a symbol that was never given.`);
    return s;
  };
  const words = (v: unknown): unknown => (typeof v === "string" ? said("a cell of a row", v) : Array.isArray(v) ? v.map(words) : v && typeof v === "object" ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, words(x)])) : v);
  return Object.fromEntries(Object.entries(input).map(([k, v]) => {
    if (v && typeof v === "object") return [k, words(v)]; // the rows of a paper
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
    return [k, said(k, v)];
  }));
}

/** Words of the app for the model: neither a name of the plans nor one that this talk has hidden already. */
export const goingOut = (d: Desk, said: string): string => d.ledger.covered(d.names.hidden(said, d.ledger, true));

/** Prepares one change for the person to press. What the model is told holds no real name. */
export async function prepared(d: Desk, def: ChangeDef, raw: Record<string, unknown>): Promise<string> {
  if (d.cards.length >= CARDS_MOST) throw new Refused("No more changes fit under one answer. Say which are ready, and that the rest comes after them.");
  const tool = AI_TOOLS.find((t) => t.name === def.card)!;
  const { paper, ...rest } = raw, given = real(d, def, rest);
  // the person's words are kept with the recording
  const input = def.name === "prepare_records" ? recordsOf(given, photoOf(d, paper), d.asked.slice(0, 4000)) : given;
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
  const what = def.card === "propose_machine_stop" ? JSON.stringify(got.action.changes) : def.card === "propose_delay_note" ? String(input.mo) : def.name === "prepare_records" ? String(input.photo_file_id ?? JSON.stringify(ROW_KINDS.map((k) => input[k]))) : `${input.day} ${input.shift} ${input.dept}`, key = `${def.card} ${what}`;
  const again = d.cards.findIndex((c) => c.key === key);
  if (again >= 0) d.cards.splice(again, 1);
  d.cards.push({ id: got.action.id, key });
  const ready = d.cards.length > 1 ? ` ${d.cards.length} changes are ready under this answer now.` : "";
  return `${again >= 0 ? "Prepared, in the place of the one before." : "Prepared."}${ready} The app shows it whole under your answer, with the button that saves it. Nothing is saved yet: say in one sentence what is ready, and that it is saved when they press.`;
}

/** Its days as the pages write them. */
const dayed = (s: string) => s.replace(/\b\d{4}-\d{2}-\d{2}\b/g, (d) => formatDayShort(d));
const shownOf = (a: AiAction, now: Date, photo: string | null): CardShown => {
  const c = actionCard(a, now), state = CARD_STATE[c.status], snap = a.snapshot as { said?: object } | null;
  // the rows of a paper stand as rows; under them what moves on each order, the pieces of its parts left to its own page
  const paper = a.tool === RECORDS ? paperShown(a.input as Record<string, unknown>, snap?.said ?? {}) : null;
  return {
    id: c.id, title: dayed(c.title), changes: c.changes.filter((x) => !paper || (!ROW_LINE.test(x.label) && x.before !== x.after)).map((x) => ({ field: dayed(x.label), after: dayed(paper ? x.after.split(" · #")[0] : x.after), ...(x.before ? { before: dayed(x.before) } : {}) })), state,
    ...(paper && { paper: { ...paper, ...(photo && { photo }) } }),
    save: CHANGES.find((x) => x.card === a.tool)?.save ?? "Save it",
    error: state === "failed" || state === "old" ? c.error ?? "It was prepared on an earlier day. Ask for it again." : "",
  };
};

/** The cards by their ids, of this person and made here. */
export async function cardsOf(userId: number, ids: readonly number[]): Promise<Map<number, CardShown>> {
  if (!ids.length) return new Map();
  const now = new Date(), rows = await prisma.aiAction.findMany({ where: { id: { in: [...ids] }, userId, toolUseId: { startsWith: MARK } } });
  return new Map(await Promise.all(rows.map(async (a) => {
    const [file] = a.tool === RECORDS ? ((a.snapshot as { files?: { sha256: string }[] } | null)?.files ?? []) : [];
    return [a.id, shownOf(a, now, file ? await paperUrl(file.sha256) : null)] as const;
  })));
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

/** A row of a paper put right by the person: the card is made anew by the same review and stands in the place of the old
 *  one, which can be pressed no more. */
export async function mendCard(user: User, id: number, edit: RowEdit): Promise<CardShown> {
  const under = await prisma.assistantAsk.findFirst({ where: { talk: { userId: user.id }, state: "done", answer: { path: ["cards"], array_contains: [id] } } });
  const was = under && (await prisma.aiAction.findFirst({ where: { id, userId: user.id, tool: RECORDS, toolUseId: { startsWith: MARK } } }));
  if (!was) throw new UserError(GONE, "stale");
  if (was.status !== "proposed") throw new UserError("These rows were saved or left already.", "conflict");
  const next = edited(was.input as Record<string, unknown>, edit);
  if (typeof next === "string") throw new UserError(next);
  const now = new Date(), tool = AI_TOOLS.find((t) => t.name === RECORDS)!, checked = checkToolInput(tool, next);
  if (!checked.ok) throw new UserError(checked.error);
  const hidden = hiddenTabsOf(user);
  if (!toolOpen(tool, hidden) || !toolAllowed(tool, user, checked.input)) throw new UserError("Your account may not record papers.");
  const got = await tool.run(checked.input, { user, hidden, now, todayISO: factoryDayISO(now), toolUseId: `${MARK}${randomUUID()}` });
  if (!got.ok || !got.action) throw new UserError(got.text);
  const made = got.action.id;
  await prisma.$transaction(async (tx) => {
    // two at once: the second finds the old one gone, and what it made is never shown
    const { count } = await tx.aiAction.updateMany({ where: { id, status: "proposed" }, data: { status: "rejected", decidedAt: now } });
    if (!count) throw new UserError("These rows were saved or left already.", "conflict");
    const ask = await tx.assistantAsk.findUniqueOrThrow({ where: { id: under.id }, select: { answer: true } }), answer = ask.answer as { cards?: number[] };
    await tx.assistantAsk.update({ where: { id: under.id }, data: { answer: { ...answer, cards: (answer.cards ?? []).map((c) => (c === id ? made : c)) } } });
  });
  return (await cardsOf(user.id, [made])).get(made)!;
}

/** What became of the cards of this talk, for the model: it does not see the presses. */
export async function cardsTold(d: Desk, ids: readonly number[]): Promise<string> {
  const cards = [...(await cardsOf(d.userId, ids)).values()];
  return cards.length ? `Of the changes you prepared in this talk: ${cards.map((c) => `${goingOut(d, c.title)}: ${CARD_TOLD[c.state]}`).join("; ")}.` : "";
}
