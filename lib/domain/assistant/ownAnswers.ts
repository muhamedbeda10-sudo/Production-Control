import type { Why } from "./answer";

// What the app answers by itself while the assistant cannot (#1375, #1420): from its own reads, asked of no model.

export const OWN_ANSWERS = [
  { id: "today", ask: "إنتاج آخر يوم كام؟" },
  { id: "late", ask: "إيه الأوردرات المتأخرة؟" },
  { id: "report", ask: "هات إكسيل تقرير الإنتاج" },
] as const;
export type OwnAnswer = (typeof OWN_ANSWERS)[number]["id"];
export const isOwnAnswer = (x: string): x is OwnAnswer => OWN_ANSWERS.some((r) => r.id === x);

/** The assistant did not get to the question: the app's own answers stand ready. */
export const NOT_REACHED: ReadonlySet<Why> = new Set(["month", "away", "key", "credit", "limit"]);

const words = (s: string): Set<string> => new Set(s.split(" "));
/** Words that ask for nothing more: a question with any other word in it (a machine, a day, a department) is not one of
 *  these, and a figure for another question than the one asked is worse than none. */
const SMALL = words("ايه اي هو هي كام قد في عندنا عندي لي دلوقتي لو سمحت ممكن عايز قولي قوللي وريني اعرف بتاع بتاعت كله كلها");
const DAY = words("النهارده انهارده اليوم يوم اخر today");
const MADE = words("انتاج الانتاج انتاجيه الانتاجيه انتاجنا انتجنا عملنا خلصنا production");
const LATE = words("متاخر المتاخر متاخره المتاخره متاخرين المتاخرين late");
const ORDERS = words("اوردر الاوردر اوردرات الاوردرات orders");
const FILE = words("اكسيل الاكسيل excel ملف"), REPORT = words("تقرير التقرير ريبورت report"), GIVE = words("هات هاتلي ابعت ابعتلي نزل نزلي");
/** One letter in its several ways of writing is one. */
const plain = (s: string): string[] => s.toLowerCase().replace(/[\u064B-\u065F\u0640]/g, "").replace(/[أإآ]/g, "ا").replace(/ة/g, "ه").replace(/ى/g, "ي").split(/[^\p{L}\p{N}]+/u).filter(Boolean);

/** The answer of the app's own that a question asks for, and nothing beside it. */
export function ownFor(question: string): OwnAnswer | null {
  const said = plain(question), has = (of: Set<string>) => said.some((w) => of.has(w)), only = (...of: Set<string>[]) => said.every((w) => of.some((x) => x.has(w)));
  if (has(MADE) && has(DAY) && only(SMALL, DAY, MADE)) return "today";
  if (has(LATE) && only(SMALL, LATE, ORDERS)) return "late";
  if ((has(FILE) || has(REPORT)) && has(MADE) && only(SMALL, GIVE, FILE, REPORT, MADE)) return "report";
  return null;
}
