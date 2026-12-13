// What an answer carries besides its words — pure, for the inbox and the printout alike:
//
//   hidden      the old chat's follow-up and question blocks (fenced "followups" / "questions"), kept in older
//               answers: never drawn as text, dropped from a printout.
//   printable   what a printout carries by default: what was asked for —
//               not the assistant's own warnings and tips, its notes, the
//               scope strip or a quoted question — the suggestions only when
//               they were asked for (or the person chooses them).
//   scope       the line "Scope: …" the assistant closes a numerical answer
//               with (the line, the period, when the data was read) — drawn
//               as a quiet strip wherever the answer is read, never as prose.

import { oneLine } from "./text";
import { calloutOf, sectionOf, withoutLeadingEmoji } from "./aiTable";

// ------------------------------------------------------------- hidden blocks

/** A fenced block's language the answer never draws as text — the follow-ups
 *  and the questions — also while its name is still being streamed ("```follo"). */
export function isHiddenFence(lang: string): boolean {
  const l = lang.toLowerCase();
  if (/^(?:follow[-_]?ups|questions|choices)$/.test(l)) return true;
  return (l.length > 0 && "followups".startsWith(l)) || (l.length >= 3 && ("questions".startsWith(l) || "choices".startsWith(l)));
}
/** Either block — the old chat's own, never text. */
const CHAT_FENCE = /```(?:follow[-_]?ups|questions|choices)[ \t]*\r?\n[\s\S]*?```[ \t]*(?:\r?\n|$)/gi;

// ------------------------------------------------------------- printing

/** What a printout carries: the report alone, the report and the
 *  assistant's suggestions, or everything as the chat shows it. */
export type AiPrintMode = "report" | "suggestions" | "all";

const HEADING = /^ {0,3}(#{1,6})[ \t]+(.*?)[ \t#]*$/;
const FENCE = /^ {0,3}(`{3,}|~{3,})/;
const QUOTE = /^ {0,3}>/;
/** The sections that are the assistant's own advice — its suggestions, its
 *  next steps — and its own notes. */
const NEXT_STEPS = /\bnext steps?\b|\bwhat to do\b|الخطوات (?:الجاية|القادمة|التالية)/i;

type Block =
  | { kind: "heading"; level: number; text: string; lines: string[] }
  | { kind: "quote"; text: string; lines: string[] }
  /** a fenced block (a chart): kept whole, never read */
  | { kind: "fence"; lines: string[] }
  | { kind: "other"; lines: string[] };

/** The answer cut into the blocks a printout keeps or drops. */
function blocksOf(markdown: string): Block[] {
  const out: Block[] = [];
  let fence: string | null = null;
  const add = (kind: "fence" | "other", line: string) => {
    const last = out.at(-1);
    if (last?.kind === kind) last.lines.push(line);
    else out.push({ kind, lines: [line] });
  };
  for (const line of markdown.replace(/^\s*\n/, "").split(/\r?\n/)) {
    if (fence) {
      add("fence", line);
      if (line.trim().startsWith(fence)) fence = null;
      continue;
    }
    const f = FENCE.exec(line);
    if (f) {
      fence = f[1];
      out.push({ kind: "fence", lines: [line] });
      continue;
    }
    const h = HEADING.exec(line);
    if (h) {
      out.push({ kind: "heading", level: h[1].length, text: h[2], lines: [line] });
      continue;
    }
    const last = out.at(-1);
    // a line straight after a quote's, without its ">", still belongs to it
    if (last?.kind === "quote" && (QUOTE.test(line) || line.trim())) {
      last.lines.push(line);
      continue;
    }
    if (QUOTE.test(line)) {
      out.push({ kind: "quote", text: line.replace(/^ {0,3}(?:>\s?)+/, ""), lines: [line] });
      continue;
    }
    add("other", line);
  }
  return out;
}

/** What a block is besides the report: the assistant's advice (a section of
 *  suggestions or next steps), its notes (a callout, a Notes section, the
 *  question a shared answer opens on) — or part of the report (null). */
function roleOf(b: Block, i: number): "advice" | "notes" | null {
  if (b.kind === "heading" && b.level > 1) {
    if (sectionOf(b.text) === "notes") return "notes";
    if (sectionOf(b.text) === "suggestions" || NEXT_STEPS.test(b.text)) return "advice";
  }
  if (b.kind === "quote" && (calloutOf(b.text) || i === 0)) return "notes";
  return null;
}

const isScope = (line: string) => scopeLineOf(line) !== null;

/** What an answer carries besides what was asked for — the choices a
 *  printout offers. */
export function printPartsOf(markdown: string): { suggestions: boolean; notes: boolean } {
  const blocks = blocksOf(markdown);
  const roles = blocks.map(roleOf);
  return {
    suggestions: roles.includes("advice"),
    notes: roles.includes("notes") || blocks.some((b) => b.kind === "other" && b.lines.some(isScope)),
  };
}

/** A question that asks for suggestions — their printout keeps them. */
export const asksForSuggestions = (question: string) => /suggest|recommend|advi[cs]e|\bideas?\b|اقتراح|اقترح|توصي|نصيح|تنصح|انصح|أفكار|افكار/i.test(question);

/** The answer as it prints: what was asked for alone ("report"), with the
 *  assistant's suggestions ("suggestions"), or as the chat shows it ("all").
 *  The report drops the callouts (⚠️ ✅ ❌ 💡), the notes section, the scope
 *  line and the question a shared answer quotes first — and the suggestions
 *  and next steps unless kept. Never empties an answer: one that is all
 *  suggestions prints whole. */
export function printableOf(markdown: string, mode: AiPrintMode): string {
  if (mode === "all") return markdown;
  const kept: string[] = [];
  // the level of the section being dropped — to the next heading as high
  let dropping: number | null = null;
  blocksOf(markdown).forEach((b, i) => {
    if (b.kind === "heading") {
      if (dropping !== null && b.level > dropping) return;
      dropping = null;
    }
    if (dropping !== null) return;
    const role = roleOf(b, i);
    if (role === "notes" || (role === "advice" && mode === "report")) {
      if (b.kind === "heading") dropping = b.level;
      return;
    }
    kept.push(...(b.kind === "other" ? b.lines.filter((l) => !isScope(l)) : b.lines));
  });
  const out = kept.join("\n").replace(/\n{3,}/g, "\n\n").trim();
  return out ? out : markdown;
}

const SCOPE_LINE = /^(?:\*\*)?(?:Scope|النطاق|نطاق)(?:\*\*)?\s*[:：]\s*(?:\*\*)?(.+?)(?:\*\*)?\s*$/iu;

/** The scope an answer closes with — "Scope: TR · 1–26 Oct · read 14:32"
 *  (in Arabic "النطاق: …") — read off one line of it; null for any other
 *  line. The renderer draws such a line as a strip wherever the answer is
 *  read: the chat, the inbox, the printout. */
export function scopeLineOf(line: string): string | null {
  const m = SCOPE_LINE.exec(line.trim());
  if (!m) return null;
  const scope = m[1].trim();
  return scope && scope.length <= 200 ? scope : null;
}

// ------------------------------------------------------------- sharing

/** A link an answer may draw: an in-app path only — nothing outside the
 *  app, no protocol-relative or control characters. */
export const safeHref = (href: string) => href.startsWith("/") && !href.startsWith("//") && !/[\\\u0000-\u001f\u007f]/.test(href) && href.length <= 500;

/** An answer as plain text (a saved report's title): no chart or follow-up
 *  blocks, the Markdown marks off, a table as lines. */
export function chatTextOf(markdown: string): string {
  return markdown.replace(CHAT_FENCE, "")
    .replace(/```[a-z-]*\s*\n[\s\S]*?```/gi, "")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/^\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$\n?/gm, "")
    .replace(/^[ \t]*\|[ \t]*/gm, "").replace(/[ \t]*\|[ \t]*$/gm, "").replace(/[ \t]*\|[ \t]*/g, " · ")
    .replace(/^#{1,6}\s+/gm, "")
    .replace(/\*\*([^*]+)\*\*/g, "$1").replace(/(^|\s)\*([^*\n]+)\*(?=\s|$)/g, "$1$2").replace(/`([^`]+)`/g, "$1")
    .replace(/^>\s?/gm, "")
    .replace(/[ \t]+$/gm, "").replace(/\n{3,}/g, "\n\n").trim();
}

/** The longest report title a printout offers. */
export const AI_REPORT_TITLE_MAX = 120;

/** An answer's own name — the heading it opens on (`# Weekly Cut KPIs`),
 *  read as the chat shows it (no Markdown marks, no leading emoji, one
 *  line) — and the answer without that heading, so a printout that carries
 *  the name in its header does not print it twice. No name when the answer
 *  opens on anything else. */
export function reportTitleOf(markdown: string): { title: string | null; body: string } {
  const m = /^\s*#{1,3}[ \t]+([^\n]+?)[ \t#]*(?:\n|$)/.exec(markdown);
  const title = m && oneLine(withoutLeadingEmoji(chatTextOf(m[1])), AI_REPORT_TITLE_MAX);
  if (!m || !title) return { title: null, body: markdown };
  return { title, body: markdown.slice(m[0].length).replace(/^\s*\n/, "") };
}

// ── codes inside Arabic ─────────────────────────────────────────────────────

// A word of Latin letters and digits, with what a code carries inside it
// ("TN/TC", "36041-002", "PF01/MO/46207-001", "3+3").
const LTR_WORD = "[A-Za-z0-9](?:[A-Za-z0-9/\\\\._#:+×*%&'-]*[A-Za-z0-9%])?";
// "(3+3)", "(10 sets)" — brackets that hold Latin only stay with their code
const LTR_GROUP = `\\(${LTR_WORD}(?:[ +]${LTR_WORD})*\\)`;
// what ties two words of one code: a space, or a dash / equals sign with its spaces
const LTR_JOIN = "(?: ?[-–—=] ?| )";
const LTR_RUN = new RegExp(`${LTR_WORD}(?:${LTR_JOIN}(?:${LTR_WORD}|${LTR_GROUP}))*`, "g");

/** A line of text cut into its runs of Latin and digits — "01564 – CB
 *  00016S11", "TN/TC 12008E14M14 (3+3)" — and the words around them. Inside an
 *  Arabic sentence the browser reorders such a run piece by piece (the number
 *  jumps to the other side of its dash, the BOM away from its item code), so
 *  the answer draws each `ltr` run as one left-to-right unit. A single plain
 *  word or number needs no help and stays part of the text, and so does a run
 *  of digits alone — a range reads the way Arabic orders it. */
export function ltrRuns(text: string): { text: string; ltr: boolean }[] {
  const out: { text: string; ltr: boolean }[] = [];
  const push = (t: string, ltr: boolean) => {
    if (!t) return;
    const last = out[out.length - 1];
    if (last && last.ltr === ltr) last.text += t;
    else out.push({ text: t, ltr });
  };
  let at = 0;
  for (const m of text.matchAll(LTR_RUN)) {
    const run = m[0];
    // digits alone ("3 - 5", "08:00 - 16:00") keep the order Arabic gives them
    if (!/[^A-Za-z0-9]/.test(run) || !/[A-Za-z]/.test(run)) continue;
    push(text.slice(at, m.index), false);
    push(run, true);
    at = m.index + run.length;
  }
  push(text.slice(at), false);
  return out;
}
