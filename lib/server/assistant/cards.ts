import "server-only";
import { randomUUID } from "node:crypto";
import type { AiAction, User } from "@prisma/client";
import { prisma } from "@/lib/db";
import { actionCard } from "@/lib/domain/aiActions";
import { Refused } from "@/lib/domain/assistant/ask";
import { CARD_STATE, CARD_TOLD, CARDS_MOST, CHANGES, PAPERS_MOST, type CardShown, type ChangeDef } from "@/lib/domain/assistant/changes";
import { anyway, edited, isSheetFile, newRows, paperIs, paperShown, recordsOf, ROW_KINDS, type RowEdit } from "@/lib/domain/assistant/records";
import { fixedAfter, learnedOf, type Fixed } from "@/lib/domain/assistant/corrections";
import { APP_SAVE } from "@/lib/domain/assistant/appTools";
import { factoryDayISO } from "@/lib/domain/dates";
import { formatDayShort } from "@/lib/domain/format";
import { actingAs, hiddenTabsOf } from "@/lib/server/auth";
import { decideAiAction } from "@/lib/server/ai/actions";
import { AI_ACTIONS, AI_TOOLS, checkToolInput } from "@/lib/server/ai/tools";
import { toolAllowed, toolOpen } from "@/lib/server/ai/tools/types";
import { UserError } from "@/lib/server/errors";
import { logError } from "@/lib/server/errorLog";
import { paperMoved } from "@/lib/server/ai/tools/recordActions";
import { NO_ROWS, type Beside, type By, type Rows } from "@/lib/server/paperHold";
import { paperUrl } from "@/lib/server/uploads";
import { paperDay } from "@/lib/server/tracking";
import { learn } from "./kept";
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
  if (isSheetFile(f)) throw new Refused("An Excel file is no photo of a paper: leave paper out and give its rows as typed ones.");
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
  const dayOf = (k: string, v: string): string => {
    const f = d.ledger.figureOf(v), day = f?.f === "day" ? String(f.v) : v;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) throw new Refused(`"${k}" is a day: write it as year-month-day.`);
    return day;
  };
  const cell = (k: string, v: unknown): unknown => {
    if (typeof v !== "string") return v;
    if (k === "date") return dayOf(k, v);
    const s = d.ledger.cell(v, k === "mo" || k === "bom" || k === "fg");
    if (s.includes("[[")) throw new Refused(`"${k}" of a row holds a symbol that was never given.`);
    return s;
  };
  return Object.fromEntries(Object.entries(input).map(([k, v]) => {
    // the rows of a paper
    if (Array.isArray(v)) return [k, v.map((r: Record<string, unknown>) => Object.fromEntries(Object.entries(r).map(([c, x]) => [c, cell(c, x)])))];
    if (typeof v !== "string") return [k, v];
    if (def.orders?.includes(k)) {
      const n = d.ledger.nameOf(v);
      if (n?.k !== "O") throw new Refused(`"${v}" is no symbol of an order. Look it up with find.`);
      return [k, n.label];
    }
    if (def.days?.includes(k)) return [k, dayOf(k, v)];
    return [k, said(k, v)];
  }));
}

/** Words of the app for the model: neither a name of the plans nor one that this talk has hidden already. */
export const goingOut = (d: Desk, said: string): string => d.ledger.covered(d.names.hidden(said, d.ledger, true));

const shiftsOf = (input: unknown): string[] => [...new Set(ROW_KINDS.flatMap((k) => ((input as Record<string, { date?: string; shift?: string }[]> | null)?.[k] ?? []).map((r) => `${r.date} ${r.shift}`)))];

const FULL = "No more changes fit under one answer. Say which are ready, and that the rest comes after them.";
/** Prepares one change for the person to press. What the model is told holds no real name. */
export async function prepared(d: Desk, def: ChangeDef, raw: Record<string, unknown>): Promise<string> {
  const tool = AI_TOOLS.find((t) => t.name === def.card)!;
  const { paper, ...rest } = raw, given = real(d, def, rest);
  const input = def.name === "prepare_records" ? recordsOf(given, photoOf(d, paper), d.asked.slice(0, 4000)) : given;
  // the reason of a late order is kept on the newest day with papers
  if (def.card === "propose_delay_note") input.day = await paperDay(factoryDayISO(d.now));
  const checked = checkToolInput(tool, input);
  if (!checked.ok) throw new Refused(checked.error);
  // an order has one reason and a shift one mark: put right, it stands in the place of the one before. Two stops are two,
  // unless they are the same letter for letter
  const what = def.card === "propose_machine_stop" ? JSON.stringify(given) : def.card === "propose_delay_note" ? String(input.mo) : def.name === "prepare_records" ? String(input.photo_file_id ?? JSON.stringify(ROW_KINDS.map((k) => input[k]))) : def.card === "propose_no_production" ? `${input.day} ${input.shift} ${input.dept}` : `${input.kind} ${input.name ?? ""}`, key = `${def.card} ${what}`;
  return filed(d, tool, checked.input as Record<string, unknown>, key, def.name === "prepare_records" ? input : undefined);
}

/** Runs one of the app's own tools for whoever asked. The answer is written behind that request, so the page's review sees
 *  that account and its rights. A read and the preparing of a card run so; the press is a request of its own. */
export function asWhoAsked(d: Desk, tool: (typeof AI_TOOLS)[number], input: Record<string, unknown>, no: string, papersBeside?: readonly Beside[]) {
  return actingAs(d.userId, async (user) => {
    const hidden = hiddenTabsOf(user);
    if (!toolOpen(tool, hidden) || !toolAllowed(tool, user, input)) throw new Refused(no);
    return tool.run(input, { user, hidden, now: d.now, todayISO: factoryDayISO(d.now), toolUseId: `${MARK}${randomUUID()}`, papersBeside });
  });
}

/** What a paper is called beside another: its file. */
const nameIn = (snapshot: unknown): string => (snapshot as { files?: { name: string }[] } | null)?.files?.[0]?.name ?? "the typed rows";
/** The papers that wait among these cards, in their order, with the rows each will record: a new one is compared with
 *  them, so one piece of work on two papers of one message is recorded once (#1419). What is recorded stands among the
 *  recorded rows, and one that was left or replaced has no say. */
async function papersIn(userId: number, ids: readonly number[]): Promise<Beside[]> {
  const rows = ids.length ? await prisma.aiAction.findMany({ where: { id: { in: [...ids] }, userId, tool: RECORDS, status: { in: ["proposed", "executing"] } }, select: { id: true, snapshot: true } }) : [];
  return ids.flatMap((id) => {
    const s = rows.find((x) => x.id === id)?.snapshot as unknown as Partial<Beside> | undefined;
    return s ? [{ id, name: nameIn(s), log: s.log ?? [], att: s.att ?? [], extra: s.extra ?? [] }] : [];
  });
}
/** What the paper in this place is compared with: those before it, and what the person said of those after it that are
 *  recorded. */
async function around(userId: number, ids: readonly number[], at: number): Promise<{ papersBeside: Beside[]; papersApart: Rows }> {
  const saved = await prisma.aiAction.findMany({ where: { id: { in: ids.slice(at + 1) }, userId, tool: RECORDS, status: "executed" }, select: { snapshot: true }, orderBy: { id: "asc" } });
  const said = saved.map((a) => (a.snapshot as { another?: Rows } | null)?.another ?? NO_ROWS);
  return { papersBeside: await papersIn(userId, ids.slice(0, at)), papersApart: { log: said.flatMap((x) => x.log), att: said.flatMap((x) => x.att), extra: said.flatMap((x) => x.extra) } };
}
/** Every paper whose rows wait for this person's press: under an answer they were shown, or among `also`. */
export async function waitingPapers(userId: number, also: readonly number[] = []): Promise<Beside[]> {
  const ids = (await prisma.aiAction.findMany({ where: { userId, tool: RECORDS, status: "proposed", toolUseId: { startsWith: MARK }, expiresAt: { gt: new Date() } }, select: { id: true }, orderBy: { id: "asc" } })).map((r) => r.id);
  const asks = ids.length ? await prisma.assistantAsk.findMany({ where: { talk: { userId }, state: "done", OR: ids.map((id) => ({ answer: { path: ["cards"], array_contains: [id] } })) }, select: { answer: true } }) : [];
  const shown = new Set([...also, ...asks.flatMap((a) => (a.answer as { cards?: number[] } | null)?.cards ?? [])]);
  return papersIn(userId, ids.filter((id) => shown.has(id)));
}

/** What the person put right on a paper's rows, and what it teaches: off a photo alone, typed rows were not read. */
const fixedOf = (snapshot: unknown): readonly Fixed[] => (snapshot as { fixed?: readonly Fixed[] } | null)?.fixed ?? [];
const taught = (a: Pick<AiAction, "input" | "snapshot">) => ((a.snapshot as { files?: unknown[] } | null)?.files?.length ? learnedOf(fixedOf(a.snapshot), a.input as Record<string, unknown>) : []);

/** The papers after one that changed, compared again: one whose rows are held back or marked otherwise now is made anew
 *  by the same review. `swap` puts the new card in the place of the old. */
async function relook(user: User, cards: readonly number[], after: number, now: Date, swap: (was: number, made: number) => Promise<void>): Promise<void> {
  const ids = [...cards], tool = AI_TOOLS.find((t) => t.name === RECORDS)!, hidden = hiddenTabsOf(user);
  for (let i = after + 1; i < ids.length; i++) {
    const was = await prisma.aiAction.findFirst({ where: { id: ids[i], userId: user.id, tool: RECORDS, status: "proposed" } });
    if (!was) continue;
    const near = await around(user.id, ids, i);
    if (!(await paperMoved(was.input, was.snapshot, near.papersBeside, near.papersApart))) continue;
    const checked = checkToolInput(tool, was.input as Record<string, unknown>);
    const got = checked.ok ? await tool.run(checked.input, { user, hidden, now, todayISO: factoryDayISO(now), toolUseId: `${MARK}${randomUUID()}`, ...near, fixed: fixedOf(was.snapshot) }) : null;
    // it stays as it was, and its press looks once more
    if (!got?.ok || !got.action) continue;
    await swap(ids[i], got.action.id);
    ids[i] = got.action.id;
  }
}
/** A card taken away by the one made in its place; whether it still waited. */
const replaced = async (db: Pick<typeof prisma, "aiAction">, id: number, now: Date): Promise<boolean> => (await db.aiAction.updateMany({ where: { id, status: "proposed" }, data: { status: "rejected", decidedAt: now } })).count > 0;

export const NOT_ALLOWED = "This account may not make this change. Say so.";
/** Has the page's review make the card and puts it under the answer. `key`: what a second one stands in the place of. */
export async function filed(d: Desk, tool: (typeof AI_TOOLS)[number], input: Record<string, unknown>, key: string, papers?: Record<string, unknown>): Promise<string> {
  const paper = tool.name === RECORDS, again = d.cards.findIndex((c) => c.key === key), was = again >= 0 ? d.cards[again].id : null;
  if (was === null && d.cards.filter((c) => c.key.startsWith(RECORDS) === paper).length >= (paper ? PAPERS_MOST : CARDS_MOST)) throw new Refused(FULL);
  // a paper keeps its rows before those after it
  const got = await asWhoAsked(d, tool, input, NOT_ALLOWED, paper ? await papersIn(d.userId, (was === null ? d.cards : d.cards.slice(0, again)).map((c) => c.id)) : undefined);
  if (!got?.ok || !got.action) throw new Refused(got?.text ?? NOT_ALLOWED);
  if (was !== null && papers) {
    // a file with two shifts has one card: the second must not push the first one out
    const old = await prisma.aiAction.findUnique({ where: { id: was }, select: { input: true } });
    const lost = shiftsOf(old?.input).filter((x) => !shiftsOf(papers).includes(x));
    if (lost.length) { await replaced(prisma, got.action.id, d.now); throw new Refused("This file has a card already, with rows of another day or shift. Prepare all rows of the file together, each with its own date and shift."); }
  }
  // in the place it had: the papers after it were compared with it
  if (was === null) d.cards.push({ id: got.action.id, key });
  else {
    d.cards[again] = { id: got.action.id, key };
    await replaced(prisma, was, d.now);
    if (paper) await actingAs(d.userId, (user) => relook(user, d.cards.map((c) => c.id), again, d.now, async (old, made) => { await replaced(prisma, old, d.now); d.cards = d.cards.map((c) => (c.id === old ? { ...c, id: made } : c)); }));
  }
  if (paper) return `${again >= 0 ? "Prepared, in the place of the one before." : "Prepared."} ${await paperTold(d, got.action.id)}`;
  const ready = d.cards.length > 1 ? ` ${d.cards.length} changes are ready under this answer now.` : "";
  return `${again >= 0 ? "Prepared, in the place of the one before." : "Prepared."}${ready} The app shows it whole under your answer, with the button that saves it. Nothing is saved yet: say in one sentence what is ready, and that it is saved when they press.`;
}

/** What the review found on a paper, for the model: how many rows are new, which are recorded already, which need a look. */
async function paperTold(d: Desk, id: number): Promise<string> {
  const p = (await cardsOf(d.userId, [id])).get(id)?.paper, papers = d.cards.filter((c) => c.key.startsWith(RECORDS)).length;
  if (!p) return "";
  const n = (count: number, what: string) => d.ledger.figure(count, "int", what), held = p.rows.length - newRows(p), looks = p.rows.filter((r) => !r.held && r.looks.length).length;
  return [
    paperIs(p) === "again" ? "All of its rows are recorded already, so it records nothing." : `${n(newRows(p), "its rows to record")} rows to record${held ? `, ${n(held, "its rows recorded already")} held back as recorded already` : ""}${looks ? `, ${n(looks, "its rows to look at")} to look at` : ""}.`,
    `${n(papers, "the papers under this answer")} papers stand under this answer.`,
    "The app shows each with its rows, says why a row is held back, and has one button that saves all the clear papers. Nothing is saved yet. When every paper is prepared, say in one or two sentences what is ready and what needs a look.",
  ].join(" ");
}

/** Its days as the pages write them. */
const dayed = (s: string) => s.replace(/\b\d{4}-\d{2}-\d{2}\b/g, (d) => formatDayShort(d));
const shownOf = (a: AiAction, now: Date, photo: string | null): CardShown => {
  const c = actionCard(a, now), state = CARD_STATE[c.status], snap = a.snapshot as { said?: object; held?: object } | null;
  // the rows of a paper stand as rows; under them what moves on each order, the pieces of its parts left to its own page
  const paper = a.tool === RECORDS ? paperShown(a.input as Record<string, unknown>, snap?.said ?? {}, snap?.held ?? {}) : null;
  return {
    id: c.id, title: dayed(c.title), changes: c.changes.filter((x) => !paper || (!ROW_LINE.test(x.label) && x.before !== x.after)).map((x) => ({ field: dayed(x.label), after: dayed(paper ? x.after.split(" · #")[0] : x.after), ...(x.before ? { before: dayed(x.before) } : {}) })), state,
    ...(paper && { paper: { ...paper, ...(photo && { photo }) } }),
    ...(paper && state === "done" && taught(a).length && { learned: taught(a).map((l) => l.kept) }),
    save: CHANGES.find((x) => x.card === a.tool)?.save ?? APP_SAVE[a.tool] ?? "Save it",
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

/** The answer a card stands under, with its cards in their order. */
async function underOf(userId: number, id: number): Promise<{ id: number; cards: number[] } | null> {
  const a = await prisma.assistantAsk.findFirst({ where: { talk: { userId }, state: "done", answer: { path: ["cards"], array_contains: [id] } }, select: { id: true, answer: true } });
  return a && { id: a.id, cards: (a.answer as { cards?: number[] } | null)?.cards ?? [] };
}
/** Closed with nothing written: the rows of its paper are still to be recorded. */
const UNSAVED = ["stale", "expired", "failed"];

/** The person's press: saved through the page's own write as them, or left. Rows of a paper whose figures moved since
 *  are reviewed again and come back as a new card, with what the person put right on them. */
export async function decideCard(user: User, id: number, save: boolean): Promise<CardShown> {
  // only one that stands under an answer the person was shown
  const under = await underOf(user.id, id), shown = under && (await cardsOf(user.id, [id])).get(id);
  if (!shown) throw new UserError(GONE, "stale");
  if (save && shown.state === "waiting" && shown.paper) {
    const { gone, waiting, total } = await holders(user.id, id);
    if (gone) return { ...(await mendCard(user, id, null)), error: "The paper that had the same rows was left, so they stand here again. Look at them and press once more." };
    // one figure of two papers: recorded alone, it would stand beside the rows it is the total of
    if (waiting.length && total) return { ...shown, error: `A row here is the total of rows on ${waiting.join(" and ")}. Record or discard those first.` };
    // the paper that is saved first has the row: this one takes it, and the other is looked at again after
    if (waiting.length) {
      const own = await mendCard(user, id, null, { alone: true });
      if (!newRows(own.paper!)) return own;
      if (own.paper!.rows.some((r, i) => !r.held && r.looks.length > 0 && !shown.paper!.rows[i]?.looks.length)) return { ...own, error: "The rows that wait on another paper stand here now. Look at them and press once more." };
      const done = await decideCard(user, own.id, true);
      if (done.state === "done") await after(user, own.id, new Date(), true);
      return done;
    }
  }
  const r = await decideAiAction(user, id, save, AI_ACTIONS);
  const now = await prisma.aiAction.findFirst({ where: { id, userId: user.id }, select: { tool: true, status: true, input: true, snapshot: true } });
  if (save && now?.tool === RECORDS && (now.status === "stale" || now.status === "expired")) {
    const anew = await mendCard(user, id, null).catch(() => null);
    if (anew) return { ...anew, error: "Other records came in since, so the figures were taken again. Look at them and press once more." };
  }
  if (!r.ok) throw new UserError(r.error);
  // recorded stands whatever comes of it
  if (save && now?.tool === RECORDS && now.status === "executed") await learn(user.id, taught(now)).catch((e) => logError("what a paper taught", new Error(e instanceof Error ? e.name : "it was not kept")));
  const card = (await cardsOf(user.id, [id])).get(id)!;
  if (shown.paper && (card.state === "discarded" || (card.state === "done" && (await another(user.id, id))))) await after(user, id, new Date(), card.state === "done");
  return card;
}

const papersNow = (userId: number, ids: readonly number[]) => prisma.aiAction.findMany({ where: { id: { in: [...ids] }, userId, tool: RECORDS }, select: { id: true, status: true, snapshot: true } });
/** What the rows held back on this paper wait on: whether a paper that has one is neither waiting nor saved now, the names
 *  of those that wait, and whether one of the rows is a figure of several papers. */
async function holders(userId: number, id: number): Promise<{ gone: boolean; waiting: string[]; total: boolean }> {
  const s = (await papersNow(userId, [id]))[0]?.snapshot as { held?: Partial<Record<string, (string | null)[]>>; by?: Partial<Record<string, (By | null)[]>> } | null;
  const by = ROW_KINDS.flatMap((k) => (s?.by?.[k] ?? []).filter((x, i): x is By => !!x && !!s?.held?.[k]?.[i])), on = by.length ? await papersNow(userId, by.flatMap((x) => x.cards)) : [];
  const waits = on.filter((p) => ["proposed", "executing"].includes(p.status)), ids = new Set(waits.map((p) => p.id));
  return { gone: on.some((p) => !ids.has(p.id) && p.status !== "executed"), waiting: waits.map((p) => nameIn(p.snapshot)), total: by.some((x) => x.total && x.cards.some((c) => ids.has(c))) };
}
/** Whether the person said of a row of it that it is another work than the same row of a paper beside it. */
const another = async (userId: number, id: number): Promise<boolean> => {
  const s = ((await papersNow(userId, [id]))[0]?.snapshot as { another?: Rows } | null)?.another;
  return !!s && s.log.length + s.att.length + s.extra.length > 0;
};

/** The card in the answer it stands under, in the place of the old one; two of one answer at once, one after the other. */
async function put(under: number, was: { id: number; status: string }, made: number, now: Date): Promise<void> {
  await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT 1 FROM "AssistantAsk" WHERE "id" = ${under} FOR UPDATE`;
    const ask = await tx.assistantAsk.findUniqueOrThrow({ where: { id: under }, select: { answer: true } }), answer = ask.answer as { cards?: number[] };
    // the same one twice, or pressed meanwhile: the second finds it gone, and what it made is never shown
    const free = was.status === "proposed" ? await replaced(tx, was.id, now) : true;
    if (!free || !answer.cards?.includes(was.id)) throw new UserError("These rows were saved or left already.", "conflict");
    await tx.assistantAsk.update({ where: { id: under }, data: { answer: { ...answer, cards: answer.cards.map((c) => (c === was.id ? made : c)) } } });
  });
}
/** The papers after this one looked at again, or `all` that wait. What was pressed stands whatever comes of it. */
async function after(user: User, id: number, now: Date, all = false): Promise<void> {
  try {
    const under = await underOf(user.id, id);
    if (under) await relook(user, under.cards, all ? -1 : under.cards.indexOf(id), now, async (was, made) => { try { await put(under.id, { id: was, status: "proposed" }, made, now); } catch (e) { await replaced(prisma, made, now); throw e; } });
  } catch (e) { logError("the papers beside one that changed", e); }
}

/** A row of a paper put right by the person, or put back where it was held back, or its card looked at again (no `edit`):
 *  the card is made anew by the same review and stands in the place of the old one, which can be pressed no more. `yes`:
 *  every row of it is recorded, those held back too; `alone`: whatever waits beside it. */
export async function mendCard(user: User, id: number, edit: RowEdit | null, { yes = false, alone = false } = {}): Promise<CardShown> {
  const under = await underOf(user.id, id);
  const was = under && (await prisma.aiAction.findFirst({ where: { id, userId: user.id, tool: RECORDS, toolUseId: { startsWith: MARK } } }));
  if (!was) throw new UserError(GONE, "stale");
  if (was.status !== "proposed" && !UNSAVED.includes(was.status)) throw new UserError("These rows were saved or left already.", "conflict");
  const next = edit ? edited(was.input as Record<string, unknown>, edit) : (was.input as Record<string, unknown>);
  if (typeof next === "string") throw new UserError(next);
  const now = new Date(), tool = AI_TOOLS.find((t) => t.name === RECORDS)!, checked = checkToolInput(tool, yes ? anyway(next) : next);
  if (!checked.ok) throw new UserError(checked.error);
  const hidden = hiddenTabsOf(user);
  if (!toolOpen(tool, hidden) || !toolAllowed(tool, user, checked.input)) throw new UserError("Your account may not record papers.");
  const near = await around(user.id, under.cards, under.cards.indexOf(id));
  const input = was.input as Record<string, unknown>, fixed = edit ? fixedAfter(fixedOf(was.snapshot), input, edit, next) : fixedOf(was.snapshot);
  const got = await tool.run(checked.input, { user, hidden, now, todayISO: factoryDayISO(now), toolUseId: `${MARK}${randomUUID()}`, ...near, fixed, ...(alone && { papersBeside: [] }) });
  if (!got.ok || !got.action) throw new UserError(got.text);
  const made = got.action.id;
  try { await put(under.id, was, made, now); } catch (e) { await replaced(prisma, made, now); throw e; }
  await after(user, made, now);
  return (await cardsOf(user.id, [made])).get(made)!;
}

/** What became of the cards of this talk, for the model: it does not see the presses. */
export async function cardsTold(d: Desk, ids: readonly number[]): Promise<string> {
  const cards = [...(await cardsOf(d.userId, ids)).values()];
  return cards.length ? `Of the changes you prepared in this talk: ${cards.map((c) => `${goingOut(d, c.title)}: ${CARD_TOLD[c.state]}`).join("; ")}.` : "";
}
