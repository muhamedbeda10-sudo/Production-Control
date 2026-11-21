import { LEGACY_SOURCE_ANCHOR } from "./ai";

// A long chat, as it is sent back to the model: the results its earlier
// look-ups brought back are what grows it — a few hundred rows a time — and
// the model has long since written its answer from them. Before it is sent,
// the big results of every question but the last few are folded to a short
// note, and the model reads the data again when a new question needs it; a
// read kept from when answers cited their sources goes back without its
// source wrapper. What is kept in the database is never touched.
//
// The folded prefix is the same from one question to the next, so the
// prompt cache keeps hitting on it; only the last few questions, which are
// re-read in full, move in and out of the fold.
//
// A chat never has to be left for being long. Past a size, the turns before
// the last few are squeezed to the question and the final answer alone —
// what the person said and what they were told, which carry the chat's
// standing instructions — with every look-up in between dropped; and past
// that, the oldest turns go, behind a note that says so.

/** A content block as this reads it — any block the API takes, by its type
 *  and (a tool result's) content. */
export interface HistoryBlock {
  type?: string;
  content?: unknown;
}

export interface HistoryMessage {
  role: string;
  content: readonly HistoryBlock[] | string;
}

export const AI_HISTORY_FOLD = {
  /** The latest questions sent in full. */
  keepQuestions: 2,
  /** A tool result longer than this (characters) is folded. */
  minChars: 1_500,
  /** The most a chat sends the model, in characters of its messages (about
   *  a third of that in tokens): past it, the older turns are squeezed to
   *  their question and answer, then the oldest dropped. */
  maxChars: 320_000,
} as const;

/** The note left where a chat's oldest turns were dropped. */
export const DROPPED_TURNS_NOTE = "(the earliest turns of this chat were left out for its length — what was asked and answered since is here in full)";

/** The note a folded result leaves. */
export function foldedResult(content: string): string {
  return `(omitted: ${content.length.toLocaleString("en")} characters read earlier in this chat — read it again if this answer needs it)`;
}

type ReadLink = { label: string; href: string };

// a read with the app's links to the screens behind it goes as { data, links }
const withLinks = (data: unknown, links: readonly ReadLink[]) => JSON.stringify({ data, links });

/** What a read sends the model — the tool's own text, with the app's own
 *  links to the screens behind it when it has any — and its data, parsed
 *  once (JSON, else the sentence it is). */
export function readContent(text: string, links: readonly ReadLink[]): { content: string; data: unknown } {
  let data: unknown = text;
  const t = text.trimStart();
  if (t.startsWith("{") || t.startsWith("[")) {
    try {
      data = JSON.parse(text);
    } catch {
      /* not JSON after all — a sentence */
    }
  }
  return { content: links.length ? withLinks(data, links) : text, data };
}

/** A read kept from before 28 Oct 2026 came wrapped with a source to cite
 *  ({ data, source: { citation, links } }) — sent back as a read is now: its
 *  data, with its links when it had any, never the citation. */
export function withoutLegacySource(content: string): string {
  if (!content.startsWith('{"data":') || !content.includes(LEGACY_SOURCE_ANCHOR)) return content;
  try {
    const v = JSON.parse(content) as { data?: unknown; source?: { links?: unknown } } | null;
    if (!v || typeof v !== "object" || !("data" in v) || !v.source || typeof v.source !== "object") return content;
    const links = Array.isArray(v.source.links) ? (v.source.links as ReadLink[]) : [];
    if (links.length) return withLinks(v.data, links);
    return typeof v.data === "string" ? v.data : JSON.stringify(v.data);
  } catch {
    return content;
  }
}

/** The kept messages with the old look-ups folded. A question's turn starts
 *  at its user message that carries no tool results. */
export function compactHistory<T extends HistoryMessage>(messages: readonly T[], o: { keepQuestions?: number; minChars?: number } = {}): T[] {
  const keep = o.keepQuestions ?? AI_HISTORY_FOLD.keepQuestions;
  const min = o.minChars ?? AI_HISTORY_FOLD.minChars;
  const isQuestion = (m: HistoryMessage) => m.role === "user" && (typeof m.content === "string" || !m.content.some((b) => b.type === "tool_result"));
  // where the last `keep` questions begin — nothing from there on is folded
  let from = messages.length;
  let seen = 0;
  for (let i = messages.length - 1; i >= 0; i--) {
    if (!isQuestion(messages[i])) continue;
    seen++;
    from = i;
    if (seen >= keep) break;
  }
  return messages.map((m, i) => {
    if (m.role !== "user" || typeof m.content === "string") return m;
    let changed = false;
    const content = m.content.map((b) => {
      if (b.type !== "tool_result" || typeof b.content !== "string") return b;
      const read = withoutLegacySource(b.content);
      const next = i < from && read.length > min ? foldedResult(read) : read;
      if (next === b.content) return b;
      changed = true;
      return { ...b, content: next };
    });
    // the same message with its folded blocks — the type the caller handed in
    return changed ? ({ ...m, content } as T) : m;
  });
}

/** The size of the messages as sent, in characters. */
const sizeOf = (messages: readonly HistoryMessage[]): number => messages.reduce((n, m) => n + (typeof m.content === "string" ? m.content.length : JSON.stringify(m.content).length), 0);

const isQuestion = (m: HistoryMessage) => m.role === "user" && (typeof m.content === "string" || !m.content.some((b) => b.type === "tool_result"));

/** Where each turn starts — at a question — and ends (exclusive). */
function turnsOf(messages: readonly HistoryMessage[]): { from: number; to: number }[] {
  const starts = messages.flatMap((m, i) => (isQuestion(m) ? [i] : []));
  return starts.map((from, k) => ({ from, to: starts[k + 1] ?? messages.length }));
}

/** A turn squeezed to its question and its final answer's text — the
 *  look-ups, the system context and the thinking between them dropped. A
 *  turn with no final answer (it failed, or was stopped) keeps its question
 *  alone, which the next turn's answer follows. */
function squeezed<T extends HistoryMessage>(messages: readonly T[], t: { from: number; to: number }): T[] {
  const out: T[] = [messages[t.from]];
  for (let i = t.to - 1; i > t.from; i--) {
    const m = messages[i];
    if (m.role !== "assistant" || typeof m.content === "string") continue;
    const text = m.content.filter((b) => b.type === "text");
    if (text.length === 0) continue;
    out.push({ ...m, content: text } as T);
    break;
  }
  return out;
}

/** The kept messages as a chat of any length sends them: the old look-ups
 *  folded (compactHistory); then, while the whole is over maxChars, the
 *  turns before the last keepQuestions squeezed from the oldest on to their
 *  question and final answer; then, if it still is, the oldest turns dropped
 *  behind a note. The last keepQuestions turns always go in full. */
export function trimHistory<T extends HistoryMessage>(messages: readonly T[], o: { keepQuestions?: number; maxChars?: number; minChars?: number } = {}): T[] {
  const keep = o.keepQuestions ?? AI_HISTORY_FOLD.keepQuestions;
  const max = o.maxChars ?? AI_HISTORY_FOLD.maxChars;
  const folded = compactHistory(messages, { keepQuestions: keep, minChars: o.minChars });
  if (sizeOf(folded) <= max) return folded;
  const turns = turnsOf(folded);
  const old = Math.max(0, turns.length - keep);
  // the oldest turns squeezed one by one until the chat fits
  const parts: T[][] = turns.map((t) => folded.slice(t.from, t.to));
  let size = sizeOf(folded);
  for (let k = 0; k < old && size > max; k++) {
    const next = squeezed(folded, turns[k]);
    size += sizeOf(next) - sizeOf(parts[k]);
    parts[k] = next;
  }
  // still too long: the oldest turns go, behind a note on the first kept question
  let dropped = 0;
  while (dropped < old && size > max) {
    size -= sizeOf(parts[dropped]);
    dropped++;
  }
  const rest = parts.slice(dropped).flat();
  if (dropped > 0 && rest.length > 0) {
    const first = rest[0];
    const note = { type: "text", text: DROPPED_TURNS_NOTE };
    rest[0] = (typeof first.content === "string" ? { ...first, content: `${DROPPED_TURNS_NOTE}\n\n${first.content}` } : { ...first, content: [note, ...first.content] }) as T;
  }
  return rest;
}

type LooseBlock = HistoryBlock & { name?: string; source?: { type?: string } };

/** A kept chat holds what the API will no longer take from it: a call of a
 *  tool the assistant no longer has (its changes, files and automations left
 *  the app), or a photo or PDF sent as a reference to a file the app kept. */
function holdsRetired(messages: readonly HistoryMessage[], tools: ReadonlySet<string>): boolean {
  return messages.some((m) => typeof m.content !== "string" && m.content.some((b) => {
    const x = b as LooseBlock;
    return (x.type === "tool_use" && typeof x.name === "string" && !tools.has(x.name)) || x.source?.type === "file";
  }));
}

/** A chat as the model can still be sent it. One that holds what the
 *  assistant no longer has (holdsRetired) goes as its words alone — each
 *  question and answer as text, the look-ups, their results and the files
 *  left out — so it can still be carried on; any other goes as it was kept.
 *  What is kept in the database is never touched. */
export function sendableToday<T extends HistoryMessage>(messages: readonly T[], tools: ReadonlySet<string>): T[] {
  if (!holdsRetired(messages, tools)) return [...messages];
  const out: T[] = [];
  for (const m of messages) {
    if (typeof m.content === "string") {
      out.push(m);
      continue;
    }
    const texts = m.content.filter((b) => b.type === "text");
    if (texts.length === 0) continue;
    const last = out[out.length - 1];
    if (last && last.role === m.role && m.role !== "system" && typeof last.content !== "string") {
      out[out.length - 1] = { ...last, content: [...last.content, ...texts] };
    } else {
      out.push({ ...m, content: texts });
    }
  }
  return out;
}
