import { OWED_SHIFTS, type OwedShown } from "./assistant/owed";
import { isOwnAnswer, type OwnAnswer } from "./assistant/ownAnswers";
import { formatDayShort, formatFigure } from "./format";
import type { ProductLine } from "./lines";

// The notices a phone gets (#1429, #1430, ADR 0149): an answer that is ready, the papers still missing, the morning's
// summary. Which of them come and when is the person's own (`new:notices`); what they say is written here, from figures the
// app's own reads give.

export interface NoticeSet { /** An answer that took a while is ready. */ answer: boolean; /** The hour the missing papers are told, "10:00"; null = never. */ papers: string | null; /** The hour of the morning's summary. */ morning: string | null }
export const USUAL_NOTICES: NoticeSet = { answer: true, papers: "10:00", morning: "07:00" };
export const NOTICE_HOUR = /^([01]\d|2[0-3]):[0-5]\d$/;
const hourOf = (v: unknown, usual: string | null): string | null => (v === null ? null : typeof v === "string" && NOTICE_HOUR.test(v) ? v : usual);
/** What an account kept, the usual one where it kept nothing readable. */
export function noticesOf(kept: unknown): NoticeSet {
  const v = (kept && typeof kept === "object" ? kept : {}) as Partial<NoticeSet>;
  return { answer: v.answer !== false, papers: hourOf(v.papers, USUAL_NOTICES.papers), morning: hourOf(v.morning, USUAL_NOTICES.morning) };
}

/** One that its hour found the server away still goes, up to this late; after it the day has moved on. */
const LATE_MIN = 120;
const minutes = (hhmm: string): number => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3));
/** Whether one set for `hour` is to go at `clock`, both the factory's own ("07:00"). */
export const isTime = (hour: string | null, clock: string): boolean => hour !== null && minutes(clock) >= minutes(hour) && minutes(clock) <= minutes(hour) + LATE_MIN;

/** What a phone shows; `url` = what a press on it opens, `tag` = the one before it of the same kind that it takes the place of. */
export interface Notice { title: string; body: string; url: string; tag: string }

/** The push services of the browsers. Nothing is sent to another address, whatever a phone gives. */
const SERVICES = [/^fcm\.googleapis\.com$/, /^([a-z0-9-]+\.)*push\.services\.mozilla\.com$/, /^([a-z0-9-]+\.)*push\.apple\.com$/, /^([a-z0-9-]+\.)*notify\.windows\.com$/];
export function isPushAddress(address: string): boolean {
  try { const u = new URL(address); return u.protocol === "https:" && !u.port && !u.username && SERVICES.some((s) => s.test(u.hostname)); } catch { return false; }
}

// an English name or a figure with its sign among Arabic words is held together, or its parts change places
const held = (s: string) => `\u2068${s}\u2069`;
const day = (iso: string) => held(formatDayShort(iso));
const MOST_NAMED = 4;

export interface MissingShown { /** Department shifts whose paper is missing. */ count: number; /** Those not in and not asked about yet: said to be coming, waiting for a press, or their shift is not over. */ awaited: number; /** A department each, "Cutting Day", "Welding Day + Night". */ named: string[]; /** No department's paper of the day is in yet. */ none: boolean }
export function missingOf(owed: Pick<OwedShown, "rows">): MissingShown {
  const by = owed.rows.map((r) => ({ dept: r.dept, shifts: OWED_SHIFTS.filter((s) => r[s] === "missing") })).filter((r) => r.shifts.length);
  return { count: by.reduce((n, r) => n + r.shifts.length, 0), awaited: owed.rows.reduce((n, r) => n + OWED_SHIFTS.filter((s) => r[s] === "coming" || r[s] === "later" || r[s] === "waiting").length, 0), named: by.map((r) => `${r.dept} ${r.shifts.join(" + ")}`), none: by.length > 0 && !owed.rows.some((r) => OWED_SHIFTS.some((s) => r[s] === "in" || r[s] === "waiting")) };
}
const some = (list: readonly string[]) => list.slice(0, MOST_NAMED).map(held).join("، ") + (list.length > MOST_NAMED ? ` و${formatFigure(list.length - MOST_NAMED)} كمان` : "");
/** How the papers of a day stand, in one line; "all in" only when nothing is missing and nothing is awaited. */
export const owedSaid = (m: MissingShown, iso: string): string => (m.none ? `ورق ${day(iso)} لسه ما اتسجلش` : m.count ? `ناقص ${formatFigure(m.count)} من ورق ${day(iso)}` : m.awaited ? `مستنيين ${formatFigure(m.awaited)} من ورق ${day(iso)}` : `ورق ${day(iso)} كله وصل`);

/** An answer is told when the person is likely to have left the phone: it had files, or it took this long. */
export const SLOW_MS = 20_000;
export function answerNotice(a: { talk: number; question: string; ok: boolean; files: number; waiting: number }): Notice {
  const about = a.question.replace(/\s+/g, " ").trim(), short = about.length > 80 ? `${about.slice(0, 79).trimEnd()}…` : about;
  return {
    title: !a.ok ? "المساعد ما قدرش يجاوب" : a.waiting ? (a.files ? "الورق اتقرا ومستني تأكيدك" : "فيه تعديل مستني تأكيدك") : "إجابة المساعد جاهزة",
    body: short, url: `/ask?talk=${a.talk}`, tag: `talk-${a.talk}`,
  };
}

export function papersNotice(owed: OwedShown): Notice | null {
  const m = missingOf(owed);
  if (!m.count) return null;
  return { title: owedSaid(m, owed.day), body: some(m.named), url: `/ask?ready=owed&day=${owed.day}`, tag: "papers" };
}

/** The morning's summary (#1430): what was made on the newest recorded day, who is late, and what the last working day still owes. */
export interface MorningShown {
  day: string; lines: { line: ProductLine; made: number; target: number | null; /** Why there is no figure to speak of. */ none: "paper" | "off" | "work" | "unread" | null }[];
  late: { count: number; first: { bom: string; mo: string; line: ProductLine; daysLate: number }[] } | null;
  owed: { day: string; missing: MissingShown } | null;
}
export function morningNotice(m: MorningShown): Notice {
  const made = m.lines.map((l) => held(`${l.line} ${l.none ? "–" : formatFigure(l.made)}${l.target ? ` / ${formatFigure(l.target)}` : ""}`)).join("، ");
  return {
    title: `ملخص الصبح، إنتاج ${day(m.day)}`,
    body: [made, m.late && (m.late.count ? `متأخر ${formatFigure(m.late.count)} أوردر` : "مفيش أوردرات متأخرة"), m.owed && owedSaid(m.owed.missing, m.owed.day)].filter(Boolean).join("\n"),
    url: "/ask?ready=morning", tag: "morning",
  };
}

/** What a notice opens (#1429): a conversation, or an answer of the app's own (of a day). */
export type Opened = { talk: number } | { ready: OwnAnswer; day?: string };
export function openedBy(address: string): Opened | null {
  const q = new URL(address, "https://app").searchParams, talk = q.get("talk") ?? "", ready = q.get("ready") ?? "", day = q.get("day") ?? "";
  if (/^\d{1,9}$/.test(talk)) return { talk: Number(talk) };
  return isOwnAnswer(ready) ? { ready, ...(/^\d{4}-\d{2}-\d{2}$/.test(day) ? { day } : {}) } : null;
}
