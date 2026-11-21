// What an answer carries besides its words — pure, for the chat, the inbox
// and the printout alike:
//
//   followups   the next questions the assistant offers, as a fenced block
//               in the language "followups" holding a JSON list of short
//               strings; the chat draws them as buttons under the answer
//               and never as text. A report or a printout drops them.
//   questions   what the assistant needs the person to decide before it goes
//               on, as a fenced block in the language "questions" holding a
//               JSON list of { question, options, multi }; the chat opens
//               them in a pop-up to pick from (or write any other answer)
//               and sends the picks back as the person's next message.
//   printable   what a printout carries by default: what was asked for —
//               not the assistant's own warnings and tips, its notes, the
//               scope strip or a quoted question — the suggestions only when
//               they were asked for (or the person chooses them).
//   scope       the line "Scope: …" the assistant closes a numerical answer
//               with (the line, the period, when the data was read) — drawn
//               as a quiet strip wherever the answer is read, never as prose.
//   depth       how hard one question is worked: the model and its effort
//               and the calls it may take — the owner's, for everyone
//               (AI assistant settings → Models).

import { AI_CALLS_RANGE, DEFAULT_AI_MODEL, aiModel, isAiEffort, type AiEffort } from "./ai";
import { oneLine } from "./aiExplain";
import { calloutOf, sectionOf, withoutLeadingEmoji } from "./aiTable";

export const AI_FOLLOWUPS_MAX = 3;
const FOLLOWUP_MAX_CHARS = 160;

const FOLLOWUPS_FENCE = /```(?:followups|follow-ups|follow_ups)[ \t]*\r?\n([\s\S]*?)```[ \t]*(?:\r?\n|$)/gi;

/** The follow-up questions in an answer — the LAST block wins, each a short
 *  line, at most AI_FOLLOWUPS_MAX, duplicates dropped. Anything that is not
 *  a list of strings is ignored, never trusted to be well formed. */
export function followupsOf(text: string): string[] {
  let last: string | null = null;
  for (const m of text.matchAll(FOLLOWUPS_FENCE)) last = m[1];
  if (last === null) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(last.trim());
  } catch {
    // one question a line is taken too — a model may skip the brackets
    parsed = last.split(/\r?\n/).map((l) => l.replace(/^\s*(?:[-*•]|\d+[.)])\s*/, "").trim()).filter(Boolean);
  }
  const list = Array.isArray(parsed) ? parsed : [];
  const out: string[] = [];
  for (const q of list) {
    if (typeof q !== "string") continue;
    const s = q.replace(/\s+/g, " ").trim().replace(/^["'“”]+|["'“”]+$/g, "").trim();
    if (!s || s.length > FOLLOWUP_MAX_CHARS || out.some((x) => x.toLowerCase() === s.toLowerCase())) continue;
    out.push(s);
    if (out.length >= AI_FOLLOWUPS_MAX) break;
  }
  return out;
}

/** The answer without its follow-up and question blocks — what is printed,
 *  sent as a report, copied or rated. While it streams, a block still being
 *  written is cut off at its opening so the JSON never flashes as text. */
export function withoutFollowups(text: string, streaming = false): string {
  let out = text.replace(CHAT_FENCE, "");
  if (streaming) out = out.replace(CHAT_OPEN, "");
  return out.replace(/\n{3,}/g, "\n\n").trimEnd();
}

// ------------------------------------------------------------- questions

/** The most questions one pop-up asks, and the most options one offers. */
export const AI_QUESTIONS_MAX = 4;
export const AI_QUESTION_OPTIONS_MAX = 6;
const QUESTION_MAX_CHARS = 200;
const OPTION_MAX_CHARS = 100;

/** A fenced block's language the answer never draws as text — the follow-ups
 *  and the questions — also while its name is still being streamed ("```follo"). */
export function isHiddenFence(lang: string): boolean {
  const l = lang.toLowerCase();
  if (/^(?:follow[-_]?ups|questions|choices)$/.test(l)) return true;
  return (l.length > 0 && "followups".startsWith(l)) || (l.length >= 3 && ("questions".startsWith(l) || "choices".startsWith(l)));
}
const QUESTIONS_FENCE = /```(?:questions|choices)[ \t]*\r?\n([\s\S]*?)```[ \t]*(?:\r?\n|$)/gi;
/** Either block — the chat's own, never text — and one still being written. */
const CHAT_FENCE = /```(?:follow[-_]?ups|questions|choices)[ \t]*\r?\n[\s\S]*?```[ \t]*(?:\r?\n|$)/gi;
const CHAT_OPEN = /```(?:follow[-_]?ups|questions|choices)[ \t]*(?:\r?\n[\s\S]*)?$/i;

export interface AiQuestion {
  question: string;
  /** What to pick from, the likely pick first — none: the answer is written. */
  options: string[];
  /** Several options may be picked. */
  multi: boolean;
}

/** One line of a question or an option — too long is not shortened but dropped. */
const cleanLine = (v: unknown, max: number): string | null => {
  if (typeof v !== "string" && typeof v !== "number") return null;
  const s = oneLine(String(v), Number.MAX_SAFE_INTEGER);
  return s && s.length <= max ? s : null;
};

/** The questions an answer asks — the LAST block wins, at most
 *  AI_QUESTIONS_MAX, each with up to AI_QUESTION_OPTIONS_MAX distinct
 *  options. Anything not shaped as a question is dropped, never trusted. */
export function questionsOf(text: string): AiQuestion[] {
  let last: string | null = null;
  for (const m of text.matchAll(QUESTIONS_FENCE)) last = m[1];
  if (last === null) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(last.trim());
  } catch {
    return [];
  }
  const list = Array.isArray(parsed) ? parsed : parsed && typeof parsed === "object" ? [parsed] : [];
  const out: AiQuestion[] = [];
  for (const raw of list) {
    if (!raw || typeof raw !== "object") continue;
    const r = raw as Record<string, unknown>;
    const question = cleanLine(r.question ?? r.q ?? r.text, QUESTION_MAX_CHARS);
    if (!question || out.some((x) => x.question === question)) continue;
    const given = Array.isArray(r.options) ? r.options : Array.isArray(r.choices) ? r.choices : [];
    const options: string[] = [];
    for (const o of given) {
      const s = cleanLine(o, OPTION_MAX_CHARS);
      if (s && !options.some((x) => x.toLowerCase() === s.toLowerCase())) options.push(s);
      if (options.length >= AI_QUESTION_OPTIONS_MAX) break;
    }
    out.push({ question, options, multi: (r.multi ?? r.multiple) === true && options.length > 1 });
    if (out.length >= AI_QUESTIONS_MAX) break;
  }
  return out;
}

/** What the person answered one question with: the options picked and
 *  anything they wrote themselves. */
export interface AiQuestionAnswer {
  picked: string[];
  other: string;
}

/** The person's answers as the message that goes back to the assistant — one
 *  question alone as its answer, several as "question: answer" lines; the
 *  questions left unanswered left out. Empty when nothing was answered. */
export function answersText(questions: readonly AiQuestion[], answers: readonly (AiQuestionAnswer | undefined)[]): string {
  const lines: { q: string; a: string }[] = [];
  questions.forEach((q, i) => {
    const a = answers[i];
    if (!a) return;
    const picked = a.picked.filter((p) => q.options.includes(p));
    const other = a.other.replace(/\s+/g, " ").trim();
    const parts = [...picked, ...(other ? [other] : [])];
    if (parts.length > 0) lines.push({ q: q.question, a: parts.join(", ") });
  });
  if (lines.length === 0) return "";
  if (questions.length === 1) return lines[0].a;
  return lines.map((l) => `${l.q}: ${l.a}`).join("\n");
}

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

/** A chat's name in the list, at most. */
export const AI_CONVERSATION_TITLE_MAX = 80;

/** The most chats one click deletes or pins. */
export const AI_CHATS_BULK_MAX = 200;

/** The chats a bulk delete or pin names: whole positive ids, each once, at
 *  most AI_CHATS_BULK_MAX — anything else from the browser is dropped. */
export function chatIdsOf(ids: unknown): number[] {
  if (!Array.isArray(ids)) return [];
  const out = new Set<number>();
  for (const id of ids) {
    if (typeof id === "number" && Number.isInteger(id) && id > 0) out.add(id);
    if (out.size >= AI_CHATS_BULK_MAX) break;
  }
  return [...out];
}

/** A link an answer may draw: an in-app path only — nothing outside the
 *  app, no protocol-relative or control characters. */
export const safeHref = (href: string) => href.startsWith("/") && !href.startsWith("//") && !/[\\\u0000-\u001f\u007f]/.test(href) && href.length <= 500;

/** An answer as plain text (a saved report's title): no chart or follow-up
 *  blocks, the Markdown marks off, a table as lines. */
export function chatTextOf(markdown: string): string {
  return withoutFollowups(markdown)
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

// ------------------------------------------------------------------ depth

/** The chat's model and effort until the owner sets them (AI assistant
 *  settings → Models, the same for everyone): the strongest model at medium
 *  effort. */
export const DEFAULT_CHAT_MODEL = DEFAULT_AI_MODEL;
export const DEFAULT_CHAT_EFFORT: AiEffort = "medium";

/** The model, effort and calls of one question from the chat's settings
 *  (AI assistant settings → Models; anything unknown falls back to the defaults). Extra-high and max effort
 *  get half again the calls, up to the cap: they look more things up. The
 *  chat route hands it the files' model for a chat that still keeps a file. */
export function chatPlan(o: { model?: unknown; effort?: unknown; maxCalls: number }): { model: string; effort: AiEffort; maxCalls: number } {
  const model = aiModel(typeof o.model === "string" ? o.model : DEFAULT_CHAT_MODEL).id;
  const effort = isAiEffort(o.effort) ? o.effort : DEFAULT_CHAT_EFFORT;
  const maxCalls = effort === "xhigh" || effort === "max" ? Math.min(AI_CALLS_RANGE.max, Math.ceil(o.maxCalls * 1.5)) : o.maxCalls;
  return { model, effort, maxCalls };
}

// --------------------------------------------------------- page suggestions

/** The questions offered on an empty chat, by the screen open beside it —
 *  a question the person is likely to have there, in both languages the
 *  plant writes. The default set is for any other screen. */
export const AI_PAGE_SUGGESTIONS: Record<string, string[]> = {
  dashboard: [
    "إيه اللي هيأخر الخطة؟",
    "أنهي مركز محتاج عمالة لنهاية الشهر؟",
    "Where does the work wait between the stages, and which queue is the biggest?",
    "قارن التزام TR وLV بالخطة، كل خط بمقياسه",
    "اعملي مراجعة بداية اليوم للخطين واقترح أهم 3 أولويات بالأسباب",
  ],
  tracker: [
    "لخصلي الخطة الشهرية حسب الفلاتر الظاهرة، بالإنجاز والمتبقي ومصادر الأرقام",
    "Which lines of the weekly plan are behind, and at which stage?",
    "إيه أكتر الأوردرات اللي هتتأخر عن الـ delivery وليه؟",
    "What do we need to deliver the late orders on time? Give me the steps.",
    "لو زودنا عامل في اللحام واشتغلنا الجمعة، إيه اللي هيتغير في التسليمات؟",
  ],
  handover: [
    "لخصلي إنتاج النهارده بالقسم مقارنة بإمبارح",
    "Which days this week have no output recorded for a department?",
    "قارن إنتاج آخر 7 أيام بالفترة اللي قبلها ووضح فرص التحسين",
  ],
  "worklist.cut": ["إيه الـ sheet jobs اللي واقفة في التقطيع وليه؟", "Which lines on the fabrication worklist have no machine yet?", "وزّع شغل النهارده على الليزرات واعرضلي الخطة"],
  "worklist.welding": ["إيه اللي متأخر في اللحام النهارده؟", "How is welding's coverage against the oven dates this week?", "مين أكتر عامل لحام إنتاجًا الأسبوع ده؟"],
  "worklist.painting": ["إيه اللي واقف في الدهان النهارده؟", "Which orders are painted but not delivered?", "كام قطعة اتدهنت الأسبوع ده مقارنة بالخطة؟"],
  "worklist.machines": ["وزّن حمل الماكينات النهارده", "Which machine is overloaded this week, and what can move?", "إيه الماكينات اللي واقفة دلوقتي ومن إمتى؟"],
  floor3d: ["الأوردر ده قطعه واقفة فين دلوقتي؟", "What is welded and still waiting for shot blast?", "إيه اللي اتدهن ولسه متسلمش، وبقاله قد إيه؟"],
  "worklist.punching": ["إيه اللي واقف في الـ punching النهارده؟", "Which LV panels are behind at punching?"],
  "worklist.bending": ["إيه اللي واقف في الـ bending النهارده؟", "Which LV panels are behind at bending?"],
  "worklist.lv-painting": ["إيه اللي واقف في دهان الـ LV النهارده؟", "Which LV panels are painted but not delivered?"],
  material: ["Which open orders still have no nesting on the Material tab?", "إيه الأوردرات اللي ناقصها خامة وبتأثر على خطة الأسبوع؟", "كام الـ scrap المتوقع في الـ nesting الحالي؟"],
  closeout: ["إيه الـ MOs اللي مستنية تتقفل على السيستم؟", "Which Close-out rows still need their MO typed?", "لخصلي إقفالات الشهر بالمكوّن"],
  shifts: [
    "ليه كفاءة اللحام قلت؟",
    "قارن أداء TR وLV بالساعات المعيارية آخر 7 أيام",
    "كام تانك 630 kVA اتلحم الشهر ده مقابل الخطة؟",
    "How many USS and LSS panels were painted this month against the plan?",
    "Which machine stops cost the most hours this week, by cause — and which machines are stopped now?",
    "إيه الأيام اللي فيها إنتاج من غير ساعات عمالة أو العكس؟",
    "مين غايب النهارده في كل قسم؟",
  ],
  consumables: ["إيه الأصناف اللي قربت تخلص أو عدّت الحد؟", "What did painting draw this month against its limit?", "كام البودرة اللي اتهدرت الشهر ده؟"],
  physical: ["إيه الخامات اللي رصيدها الفعلي أقل من المطلوب للخطة؟", "Which sheets are short for this week's jobs?"],
  calendar: ["إيه الأجازات الجاية وتأثيرها على الخطة؟", "How many working days are left this month?"],
  orders: ["إيه الأوردرات اللي اتضافت الشهر ده ومش في أي خطة؟", "Which orders have no delivery date?"],
  "standard-times": ["إيه المكونات اللي ملهاش standard time؟", "Which centre's capacity is set below its recent output?"],
  machines: ["إيه القواعد الحالية لتوزيع الشغل على الماكينات؟", "Which machine has no rate for a product it runs?"],
};

export const AI_DEFAULT_SUGGESTIONS: string[] = [
  "لخصلي الخطة الشهرية حسب الفلاتر الظاهرة، بالإنجاز والمتبقي ومصادر الأرقام",
  "اعملي مراجعة بداية اليوم للخط المختار واقترح أهم 3 أولويات بالأسباب",
  "راجع جاهزية توقعات المحولات ووضح البيانات الناقصة قبل ما نعتمد عليها",
  "إيه الـ MOs اللي مستنية تتقفل على السيستم؟",
  "قارن إنتاج آخر 7 أيام بالفترة اللي قبلها ووضح فرص التحسين",
  "Which open orders still have no nesting on the Material tab?",
];

/** Whether a screen has questions of its own on an empty chat. */
export const hasPageSuggestions = (tabId: string | null): boolean => !!tabId && (AI_PAGE_SUGGESTIONS[tabId]?.length ?? 0) > 0;

/** The suggestions for a screen, then the defaults it does not repeat — up to `max`. */
export function suggestionsFor(tabId: string | null, max = 6): string[] {
  const own = (tabId && AI_PAGE_SUGGESTIONS[tabId]) || [];
  const out = [...own];
  for (const q of AI_DEFAULT_SUGGESTIONS) {
    if (out.length >= max) break;
    if (!out.includes(q)) out.push(q);
  }
  return out.slice(0, max);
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
