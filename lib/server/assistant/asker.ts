import "server-only";
import { createHash } from "node:crypto";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import type { AssistantAnswer, Why } from "@/lib/domain/assistant/answer";
import { TITLE_MOST } from "@/lib/domain/assistant/answer";
import { NOT_REACHED, ownFor } from "@/lib/domain/assistant/ownAnswers";
import { Ledger, type LedgerKept } from "@/lib/domain/assistant/ledger";
import { costOf, FILE_MOST, modelName, ONE_END, ONE_MOST, priced } from "@/lib/domain/assistant/money";
import { papersKept } from "@/lib/domain/assistant/corrections";
import { isSheetFile } from "@/lib/domain/assistant/records";
import { keptAnew, keptSaid } from "@/lib/domain/assistant/kept";
import { PHONE_PATH } from "@/lib/domain/phone";
import { placeSaid } from "@/lib/domain/assistant/places";
import { SYSTEM } from "@/lib/domain/assistant/prompt";
import { lookOf } from "@/lib/domain/assistant/seen";
import { takenApart } from "@/lib/domain/assistant/reply";
import { TOOLS } from "@/lib/domain/assistant/tools";
import { cutTo, cutWord } from "@/lib/domain/assistant/words";
import { factoryClock, factoryDayISO } from "@/lib/domain/dates";
import { userCan } from "@/lib/server/access";
import { logError } from "@/lib/server/errorLog";
import { inputsStamp } from "@/lib/server/tracking";
import { tellAnswer } from "@/lib/server/notices";
import { monthOf, spend, trouble } from "./month";
import { Away, type Block, type Message, type Provider } from "./provider";
import { cardsOf, cardsTold } from "./cards";
import { askedLately, keptOfUser, remembered } from "./kept";
import { modelsNow } from "./models";
import { ownAnswer } from "./ownAnswers";
import { blocksOf, bytesOf, filesSaid, goesOn, keptFiles, withBytes } from "./papers";
import { showOwed } from "./owed";
import { newSince, type Since } from "./since";
import { carriedOut, deskOf, doingOf, type Desk } from "./tools";

// From a question to its answer (ADR 0142): the model asks the app for what it needs, a few times, and then writes. What
// it wrote is shown only when every figure and every name in it is one the app gave (Ledger.faults).

/** Times the model is asked for one answer, and of these, times it may write one again that could not be shown. */
const STEPS_MOST = 10, AGAIN_MOST = 2;
/** Times it is told that it looked up enough; the second time nothing is looked up any more. */
const LAST_SAID = 2;
/** Letters of what was said before: over it a talk begins anew by itself, and what is on the screen stays. */
const TALK_MOST = 150_000;
/** Letters of a question of another talk. */
const LATELY_LETTERS = 120;
const BEAT_MS = 30_000;

const SHORTER = "That was too long to be taken, so nothing of it was. Prepare the papers again two at a time, and go on until all of them are prepared.";
const LAST = "This was the last thing you could look up. Answer now with what you have, and say what is missing.";
const again = (wrong: readonly string[]) => `The app could not show this answer. ${wrong.join(" ")} Write the whole answer again, with the symbols, and nothing about this.`;

/** No answer comes of it: `why` in the words of the page (WHY_SAID). */
class Ended extends Error { constructor(readonly why: Why) { super(why); } }
/** The person stopped it, or removed its talk. */
class Stopped extends Error {}

type Ask = Prisma.AssistantAskGetPayload<{ include: { talk: { include: { user: true } } } }>;

const madeFor = (model: string) => createHash("sha256").update(JSON.stringify([model, SYSTEM, TOOLS])).digest("hex").slice(0, 16);
const isOpen = async (id: number) => (await prisma.assistantAsk.count({ where: { id, state: "working" } })) > 0;
const close = (id: number, data: Prisma.AssistantAskUpdateManyMutationInput) =>
  prisma.assistantAsk.updateMany({ where: { id, state: "working" }, data: { ...data, doing: "", doneAt: new Date() } });

/** The records as they stand: the engine's inputs, the day, and the two that it does not read (their every change is in the
 *  audit log). */
async function stampOf(now: Date): Promise<string> {
  const [at, log] = await Promise.all([inputsStamp(), prisma.auditLog.aggregate({ where: { table: { in: ["MachineDowntime", "QualityAccepted"] } }, _max: { id: true } })]);
  return `${at ?? ""} ${log._max.id ?? ""} ${factoryDayISO(now)}`;
}

/** The questions being answered by this server, for the stop button. */
const going = ((globalThis as { __assistantGoing?: Map<number, AbortController> }).__assistantGoing ??= new Map<number, AbortController>());
export const stopNow = (id: number): void => going.get(id)?.abort();

/** The app's own answer to a question that asks for just that, when the assistant could not be reached (#1420). */
async function byTheApp(id: number, why: Why): Promise<AssistantAnswer | null> {
  try {
    const ask = await prisma.assistantAsk.findUnique({ where: { id }, include: { talk: { include: { user: true } } } }), what = ask && !keptFiles(ask.files).length ? ownFor(ask.question, ask.place) : null;
    return ask && what && ask.talk.user.active ? { ...await ownAnswer(ask.talk.user, what), own: why } : null;
  } catch (e) { logError("the app's own answer", e); return null; }
}

/** Answers one question. Whatever happens, it is closed afterwards and what it cost is written down. Never throws. */
export async function answer(id: number, provider: Provider): Promise<void> {
  const stop = new AbortController();
  going.set(id, stop);
  const beat = setInterval(() => void prisma.assistantAsk.updateMany({ where: { id, state: "working" }, data: { seenAt: new Date() } }).catch(() => {}), BEAT_MS);
  try {
    const ask = await prisma.assistantAsk.findUnique({ where: { id }, include: { talk: { include: { user: true } } } });
    if (!ask) return;
    await asked(ask, provider, stop.signal);
    await trouble("");
  } catch (e) {
    if (e instanceof Stopped || stop.signal.aborted) return;
    let why: Why = "fault";
    if (e instanceof Ended) why = e.why;
    else if (e instanceof Away) why = e.why;
    try {
      if (why === "key" || why === "credit" || why === "limit") await trouble(why);
      // it did answer, only not with something to show
      else if (why === "declined" || why === "unsure" || why === "steps" || why === "long") await trouble("");
      if (why === "fault" && (await isOpen(id))) {
        // its name alone: the message of an error can hold the question
        logError("the assistant's answer", new Error(e instanceof Away ? "the provider did not take what was sent" : e instanceof Error ? `${e.name} in an answer` : "an answer failed"));
        // what was said before can be the very thing that the provider does not take: the next question begins anew
        if (e instanceof Away) await prisma.assistantTalk.updateMany({ where: { asks: { some: { id } } }, data: { said: "[]", ledger: {}, madeFor: "" } });
      }
      const own = NOT_REACHED.has(why) ? await byTheApp(id, why) : null;
      await close(id, own ? { state: "done", answer: own as unknown as Prisma.InputJsonValue } : { state: "failed", why });
    } catch (e2) { logError("closing a question to the assistant", e2); }
  } finally {
    clearInterval(beat);
    going.delete(id);
    void tellAnswer(id);
  }
}

/** What the person said for the change being asked: this question, and those before it since the last one that made a
 *  change (the rows were typed there, and here only the shift that was missing). */
function wordsOf(earlier: readonly { question: string; answer: unknown }[], now: string): string {
  const at = earlier.findLastIndex((a) => ((a.answer as { cards?: unknown[] } | null)?.cards ?? []).length > 0);
  return [...earlier.slice(at + 1).map((a) => a.question), now].join("\n");
}

async function asked(ask: Ask, provider: Provider, stop: AbortSignal): Promise<void> {
  const now = new Date(), { talk } = ask;
  const made = madeFor(provider.model), stamp = await stampOf(now);
  // what was said under other instructions, as after a release, is refused by the provider
  const same = talk.madeFor === made && talk.said.length < TALK_MOST;
  const kept = same ? (JSON.parse(talk.said) as Message[]) : [], files = keptFiles(ask.files);
  const earlier = await prisma.assistantAsk.findMany({ where: { talkId: talk.id, id: { lt: ask.id } }, orderBy: { id: "asc" }, select: { files: true, question: true, answer: true, model: true } });
  const waits = [...(await cardsOf(talk.userId, earlier.flatMap((a) => (a.answer as unknown as AssistantAnswer | null)?.cards ?? []))).values()].some((c) => c.state === "waiting");
  // a talk whose photo is not kept any more, or whose many papers are done with, begins anew
  const before = goesOn(kept, blocksOf(files).length, waits) && (await bytesOf(talk.userId, [...kept, { role: "user", content: blocksOf(files) }])) ? kept : [];
  const ledger = new Ledger(before.length ? (talk.ledger as unknown as LedgerKept) : null);
  const moved = before.length > 0 && talk.stamp !== stamp;
  if (moved) ledger.outdated();
  const sent = [...new Map([...earlier.flatMap((a) => keptFiles(a.files)), ...files].map((f) => [f.id, f])).values()];
  const desk = await deskOf(ledger, now, talk.userId, wordsOf(earlier, ask.question), sent, ask.place.split("?")[0] === PHONE_PATH, [...earlier.map((a) => a.question), ask.question].join("\n"));
  const keeps = await keptOfUser(talk.userId), hide = (s: string) => desk.names.hidden(s, ledger);
  const text = question(ask, desk, { taught: files.some((f) => !isSheetFile(f)) ? papersKept(keeps, hide) : "", runs: runsOn(provider, earlier[earlier.length - 1]?.model, desk), moved, more: ask.detailed && before.length > 0, cards: await lastCards(ask, desk), last: await newSince(talk.userId, now), papers: await filesSaid(desk, files), lately: before.length ? [] : await askedLately(talk.userId, talk.id), kept: keptAnew(keptSaid(keeps, hide), before.flatMap(wordsIn), !!(earlier.findLast((a) => a.answer)?.answer as unknown as AssistantAnswer | null)?.noted) });
  const messages: Message[] = [...before, { role: "user", content: files.length ? [...blocksOf(files), { type: "text", text }] : text }];
  const reply = takenApart(await said(ask, provider, desk, messages, stop));
  const shown = (s: string) => (ledger.faults(s).length ? "" : ledger.filled(s).replace(/\s+/g, " ").trim());
  const title = talk.named ? "" : cutTo(shown(reply.title), TITLE_MOST);
  await papersShown(desk);
  const named = ledger.namesIn(reply.words), models = named.filter((n) => n.k === "B").map((n) => n.label);
  // an item code of several models stands under the same letter and has no page of its own
  const known = models.length ? new Set((await modelsNow()).of.values()) : null, boms = models.filter((m) => known!.has(m));
  const orders = named.filter((n) => n.k === "O").map((n) => n.label);
  // under a change or a thing handed over there is something to look at already
  const look = desk.cards.length || desk.given.length ? null : lookOf(desk.seen, { orders, boms, words: reply.words });
  const got: AssistantAnswer = {
    text: ledger.filled(reply.words), next: reply.choices.length ? [] : reply.next.map(shown).filter(Boolean),
    ...(reply.choices.length ? { choices: reply.choices.map((c) => ({ label: shown(c.label), ...(c.note && { note: shown(c.note) }) })) } : {}),
    buttons: ledger.buttonsIn(reply.words), sources: ledger.readsIn(reply.words),
    orders, ...(boms.length ? { boms } : {}), ...(look ? { look } : {}),
    ...(desk.given.length ? { given: desk.given } : {}),
    ...(desk.cards.length ? { cards: desk.cards.map((c) => c.id) } : {}),
  };
  await prisma.$transaction(async (tx) => {
    const { count } = await tx.assistantAsk.updateMany({ where: { id: ask.id, state: "working" }, data: { state: "done", answer: got as unknown as Prisma.InputJsonValue, doing: "", doneAt: new Date() } });
    if (!count) throw new Stopped(); // nothing of it is shown, so the talk does not speak of it either
    const noted = await remembered(tx, talk.userId, desk.notes);
    if (noted.length) await tx.assistantAsk.update({ where: { id: ask.id }, data: { answer: { ...got, noted } as unknown as Prisma.InputJsonValue } });
    await tx.assistantTalk.update({ where: { id: talk.id }, data: { said: JSON.stringify(messages), ledger: ledger.kept() as unknown as Prisma.InputJsonValue, madeFor: made, stamp, lastAt: new Date() } });
    if (title) await tx.assistantTalk.updateMany({ where: { id: talk.id, named: false }, data: { title } });
  });
}

/** Days whose papers are drawn under a batch. */
const DAYS_MOST = 2;
/** Under several papers the app shows what their days still lack (#1419), asked or not. */
async function papersShown(desk: Desk): Promise<void> {
  const papers = [...(await cardsOf(desk.userId, desk.cards.map((c) => c.id))).values()].flatMap((c) => c.paper ?? []);
  if (papers.length > 1) for (const day of [...new Set(papers.map((p) => p.day))].sort().reverse().slice(0, DAYS_MOST)) showOwed(desk, day);
}

/** `messages` only ever grows: the provider refuses a talk whose past was changed. */
async function said(ask: Ask, provider: Provider, desk: Desk, messages: Message[], stop: AbortSignal): Promise<string> {
  const bytes = await bytesOf(ask.talk.userId, messages);
  if (!bytes) throw new Ended("fault");
  // a shift's papers take more steps and more money than a question, by their number
  const files = keptFiles(ask.files).length, stepsMost = STEPS_MOST + files, room = files * FILE_MOST;
  let rewritten = 0, spent = 0, broken = false, told = 0, shorter = false;
  for (let step = 1; step <= stepsMost; step++) {
    await stillOpen(ask);
    if (spent >= ONE_END + room) throw new Ended("steps");
    const got = await provider.say({ system: SYSTEM, tools: TOOLS, messages: withBytes(messages, bytes) }, stop).catch(async (e: unknown) => {
      // no answer, and paid for all the same
      if (e instanceof Away && e.used) await spend(costOf(provider.model, e.used), step === 1 ? 1 : 0);
      throw e;
    });
    // another one may have answered in its place: it is written down and paid for as itself
    const by = got.model && priced(got.model) ? got.model : provider.model, cost = costOf(by, got.used);
    spent += cost;
    await spend(cost, step === 1 ? 1 : 0);
    await prisma.assistantAsk.updateMany({ where: { id: ask.id }, data: { cost: { increment: cost }, steps: step, model: got.model ?? provider.model, seenAt: new Date() } });
    // words without words or a look-up that names none: an empty message would not be taken back
    const empty = got.stop === "tool_use" ? !got.content.some((b) => b.type === "tool_use") : got.stop === "end_turn" && !got.content.some((b) => b.type === "text" && b.text?.trim());
    if ((got.stop === "schema_enforcement_failed" || empty) && !broken) { broken = true; continue; } // nothing of it is kept, and a second try often goes well
    if (empty) throw new Ended("fault");
    if (got.stop === "max_tokens" && files > 1 && !shorter) { shorter = true; messages.push({ role: "user", content: SHORTER }); continue; }
    if (got.stop !== "tool_use" && got.stop !== "end_turn") throw new Ended(got.stop === "refusal" ? "declined" : got.stop === "max_tokens" ? "long" : "fault");
    messages.push({ role: "assistant", content: got.content });
    if (got.stop === "tool_use") {
      if (told >= LAST_SAID) throw new Ended("steps");
      const last = told > 0 || step >= stepsMost - 1 - AGAIN_MOST || spent >= ONE_MOST + room;
      if (last) told++;
      messages.push({ role: "user", content: await lookedUp(ask, desk, got.content.filter((b) => b.type === "tool_use"), last, told < LAST_SAID) });
      continue;
    }
    const text = got.content.flatMap((b) => (b.type === "text" && b.text ? [b.text] : [])).join("\n\n").trim();
    const { words, choices } = takenApart(text), wrong = words ? choices.length === 1 ? ["One choice is no choice: give two to four, or none."] : desk.ledger.faults([words, ...choices.flatMap((c) => [c.label, c.note ?? ""])].join("\n")) : ["There were no words in it."];
    if (!wrong.length) return text;
    if (++rewritten > AGAIN_MOST) throw new Ended("unsure");
    messages.push({ role: "user", content: again(wrong) });
  }
  throw new Ended("steps");
}

/** Asked again before every step: the person can stop it, lose the right, or reach the month's limit meanwhile. */
async function stillOpen(ask: Ask): Promise<void> {
  if (!(await isOpen(ask.id))) throw new Stopped();
  const user = await prisma.user.findUnique({ where: { id: ask.talk.userId } });
  if (!user?.active || !userCan(user, "assistant.use")) throw new Ended("right");
  const { blocked } = await monthOf();
  if (blocked) throw new Ended(blocked);
}

async function lookedUp(ask: Ask, desk: Desk, calls: readonly Block[], last: boolean, open: boolean): Promise<unknown[]> {
  const out: unknown[] = [];
  for (const c of calls) {
    await prisma.assistantAsk.updateMany({ where: { id: ask.id, state: "working" }, data: { doing: doingOf(c.name ?? "", c.input, desk.papers), seenAt: new Date() } });
    const r = open ? await carriedOut(desk, c.name ?? "", c.input) : { said: LAST, refused: true };
    out.push({ type: "tool_result", tool_use_id: c.id, content: r.said, is_error: r.refused });
  }
  return last ? [...out, { type: "text", text: LAST }] : out;
}

/** Changes of a talk whose state is said again with each question: the newest. */
const TOLD_MOST = 10;
/** What the person did with the changes prepared in this talk: one may be pressed questions later. */
async function lastCards(ask: Ask, desk: Desk): Promise<string> {
  const before = await prisma.assistantAsk.findMany({ where: { talkId: ask.talkId, state: "done", id: { lt: ask.id } }, orderBy: { id: "desc" }, select: { answer: true } });
  return cardsTold(desk, before.flatMap((a) => (a.answer as unknown as AssistantAnswer | null)?.cards ?? []).slice(0, TOLD_MOST));
}

/** The words of the app and the person in a message, for what this talk was told already. */
const wordsIn = (m: Message): string[] => (m.role !== "user" ? [] : typeof m.content === "string" ? [m.content] : m.content.flatMap((b) => { const { type, text } = b as Block; return type === "text" && text ? [text] : []; }));

/** Which model answers and how hard it thinks, as the request in hand is made: a model does not know it by itself. */
function runsOn({ model, effort }: Provider, before: string | undefined, desk: Desk): string {
  const called = (id: string) => desk.ledger.text(modelName(id), "the model that answers");
  return `You are ${called(model)}, made by Anthropic, answering at ${effort} effort.${before && before !== model ? ` The answer before this one was written by ${called(before)}.` : ""}`;
}

/** What stands around the question. A talk can go on after midnight and its past is never changed, so the day is said
 *  every time. */
function question(ask: Ask, desk: Desk, { runs, moved, more, cards, last, papers, lately, kept, taught }: { runs: string; moved: boolean; more: boolean; cards: string; last: Since | null; papers: string; lately: readonly string[]; kept: string; taught: string }): string {
  const c = factoryClock(desk.now);
  const around = [
    `Now it is ${c.weekday} ${c.year}-${c.month}-${c.day} ${c.hour}:${c.minute} at the factory.`,
    runs,
    placeSaid(ask.place, desk.ledger, desk.names),
    moved ? "The records changed since the last answer: its symbols of figures are gone, so read again whatever you need." : "",
    cards,
    papers,
    last?.asked ? `Before today this person asked you last on ${desk.ledger.figure(last.asked, "day", "the day of the last question before today")}. New since then on the orders: orderFollow from ${desk.ledger.figure(last.from, "day", "the day from which the orders are followed")} to ${desk.ledger.figure(last.to, "day", "the last recorded day")}.` : "",
    more ? "The person asks for more detail on your last answer." : "",
    ask.talk.named || ask.talk.madeFor ? "" : "The talk has no title yet.",
  ].filter(Boolean).join(" ");
  const other = lately.length ? `\n\nAsked lately in their other talks, the newest first. They are not to be answered; they show what this person comes back to:\n${lately.map((q) => `- ${cutWord(desk.names.hidden(q, desk.ledger), LATELY_LETTERS)}`).join("\n")}` : "";
  return `${around}${kept && `\n\n${kept}`}${taught && `\n\n${taught}`}${other}\n\n${other && "The question now:\n"}${desk.names.hidden(ask.question, desk.ledger)}`;
}
