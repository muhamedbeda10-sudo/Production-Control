import { formatFigure } from "@/lib/domain/format";
import type { LineMade, Why } from "./answer";

// What the app answers by itself while the assistant cannot (#1375, #1420): from its own reads, asked of no model.

export const OWN_ANSWERS = [
  { id: "today", ask: "إنتاج آخر يوم كام؟" },
  { id: "late", ask: "إيه الأوردرات المتأخرة؟" },
  { id: "owed", ask: "إيه الورق الناقص؟" },
  { id: "morning", ask: "ملخص الصبح" },
  { id: "report", ask: "هات إكسيل تقرير الإنتاج" },
] as const;
export type OwnAnswer = (typeof OWN_ANSWERS)[number]["id"];
export const isOwnAnswer = (x: string): x is OwnAnswer => OWN_ANSWERS.some((r) => r.id === x);

/** The assistant did not get to the question: the app's own answers stand ready. */
export const NOT_REACHED: ReadonlySet<Why> = new Set(["month", "away", "key", "credit", "limit"]);

const words = (s: string): Set<string> => new Set(s.split(" "));
/** Words that ask for nothing more: a question with any other word in it (a machine, a day, one order) is not one of
 *  these, and a figure for another question than the one asked is worse than none. */
const SMALL = words("ايه اي كام عندنا عندي لي دلوقتي لو سمحت ممكن عايز قولي قوللي وريني اعرف بتاع بتاعت كله كلها");
const TODAY = words("النهارده انهارده اليوم today"), LAST = words("اخر يوم");
const MADE = words("انتاج الانتاج انتاجيه الانتاجيه انتاجنا انتجنا عملنا خلصنا production");
/** The late ones together; one order that is late is another question. */
const LATE = words("المتاخر المتاخره المتاخرين متاخره متاخرين"), ORDERS = words("اوردرات الاوردرات"), COUNTED = "كام اوردر متاخر";
const FILE = words("اكسيل الاكسيل excel ملف"), REPORT = words("تقرير التقرير ريبورت report"), GIVE = words("هات هاتلي ابعت ابعتلي نزل نزلي");
const PAPERS = words("ورق الورق ورقه"), MISSING = words("ناقص الناقص ناقصه لسه فيه في");
const SUM = words("ملخص الملخص"), MORNING = words("الصبح صباح");
/** One letter in its several ways of writing is one. */
const plain = (s: string): string[] => s.toLowerCase().replace(/[\u064B-\u065F\u0640]/g, "").replace(/[أإآ]/g, "ا").replace(/ة/g, "ه").replace(/ى/g, "ي").split(/[^\p{L}\p{N}]+/u).filter(Boolean);
/** Asked over rows that are ticked, beside one thing or on one order: it is about those. */
const ofOneThing = (place: string): boolean => /^\/trace|[?&](picked|of|look)=/.test(place);

/** The answer of the app's own that a question asks for, and nothing beside it. `place`: where it was asked. */
export function ownFor(question: string, place = ""): OwnAnswer | null {
  if (ofOneThing(place)) return null;
  const said = plain(question), has = (of: Set<string>) => said.some((w) => of.has(w)), only = (...of: Set<string>[]) => said.every((w) => of.some((x) => x.has(w)));
  if (has(MADE) && only(SMALL, TODAY, LAST, MADE) && (has(LAST) ? said.join(" ").includes("اخر يوم") : has(TODAY))) return "today";
  if (has(LATE) && only(SMALL, LATE, ORDERS)) return "late";
  if (said.join(" ").includes(COUNTED) && only(SMALL, words(COUNTED))) return "late";
  if (has(PAPERS) && said.some((w) => w.includes("ناقص")) && only(SMALL, PAPERS, MISSING)) return "owed";
  if (has(SUM) && has(MORNING) && only(SMALL, GIVE, SUM, MORNING)) return "morning";
  if ((has(FILE) || has(REPORT)) && has(MADE) && only(SMALL, GIVE, FILE, REPORT, MADE)) return "report";
  return null;
}

const PAINT_NONE = { paper: "ورق الدهان ناقص", off: "صفوف الدهان اتشالت", work: "مفيش دهان متسجل" } as const;
/** A line's whole units; none of them with no painting recorded is no figure of the work, so it says why (#1425). */
export function finishedSaid({ line, made, target, depts }: LineMade): string {
  const none = made ? null : depts.find((d) => d.key === "paint")?.none;
  return none ? `= ${line} | – | ${PAINT_NONE[none]}` : `= ${line} | ${formatFigure(made)} | ${target ? `التارجت ${formatFigure(target)}` : "من غير تارجت"}`;
}
