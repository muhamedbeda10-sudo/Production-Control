// A number written in words, in English and in Arabic: the assistant writes no figure of its own, in words neither
// (ADR 0142, Hadi's "No figure of its own"). "one" passes in both languages, and so do words that only order things.

const EN = "zero two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen twenty thirty forty fifty sixty seventy eighty ninety hundred hundreds thousand thousands million millions half halves quarter quarters thirds dozen dozens twice double doubled triple tripled couple billion billions trillion twofold threefold tenfold".split(" ");

/** Arabic is compared without its marks and with one form of alef, yeh and teh marbuta, so a spelling makes no way round. */
export const evenArabic = (s: string): string => s.replace(/[\u064b-\u065f\u0670\u0640]/g, "").replace(/[أإآٱ]/g, "ا").replace(/ى/g, "ي").replace(/ة/g, "ه");

const AR = new Set([
  "صفر", "اتنين", "اثنين", "اثنان", "اثنتين", "تنين",
  "تلاته", "ثلاثه", "تلات", "ثلاث", "تلت", "اربعه", "اربع", "خمسه", "خمس", "سته", "ست", "سبعه", "سبع", "تمانيه", "ثمانيه", "تمنيه", "تمن", "تمان", "ثماني", "ثمان", "تسعه", "تسع", "عشره", "عشر",
  "حداشر", "اتناشر", "تلتاشر", "تلاتاشر", "اربعتاشر", "خمستاشر", "ستاشر", "سبعتاشر", "تمنتاشر", "تسعتاشر",
  "عشرين", "عشرون", "تلاتين", "ثلاثين", "ثلاثون", "اربعين", "اربعون", "خمسين", "خمسون", "ستين", "ستون", "سبعين", "سبعون", "تمانين", "ثمانين", "ثمانون", "تسعين", "تسعون",
  "ميه", "مئه", "مائه", "ميت", "ميتين", "مئتين", "مئتان", "تلتميه", "ربعميه", "خمسميه", "ستميه", "سبعميه", "تمنميه", "تسعميه", "الف", "الاف", "تلاف", "الفين", "مليون", "ملايين", "مليار",
  "نص", "نصف", "تلتين", "ثلثين", "ثلثي", "تلتي", "ثلث", "ربع", "ضعف", "ضعفين",
  // the form for two, of what is counted here
  "يومين", "يومان", "اسبوعين", "شهرين", "ساعتين", "دقيقتين", "مرتين", "ورديتين", "طلبين", "اوردرين", "امرين", "وحدتين", "قطعتين", "حتتين", "مكنتين", "ماكينتين", "مرحلتين", "محطتين", "قسمين", "خطين", "صندوقين", "محولين", "لوحتين", "مكونين", "جزئين", "جزءين", "سطرين", "ورقتين", "تقريرين", "سببين", "عاملين",
]);
// the same two in written Arabic: وحدتان beside وحدتين
for (const w of [...AR]) if (/تين$|[^ر]ين$/.test(w) && w.length > 4) AR.add(`${w.slice(0, -2)}ان`);
/** 300 to 900 and 3,000 to 10,000 in one word, as they are said before a noun: تلتميت، أربعمائة، خمستلاف. */
const JOINED = /^(?:تلت|تلات|ثلاث|ربع|اربع|خمس|ست|سبع|تمن|تمان|ثمان|ثماني|تسع|عشر)(?:و?(?:ميه|ميت|مئه|مائه|مئت|مائت|ميات)|ت?(?:الاف|تلاف))$/;
/** A share of them: نصفهم. */
const SHARE_OF = /^(نص|نصف|ثلث|تلت|ربع|ضعف)(?:هم|ها|ه|هما)$/;
const isArabic = (w: string): boolean => AR.has(w) || JOINED.test(w) || SHARE_OF.test(w);
/** "a third of": an order's place, "the third", is no number. */
const PART = /\b(?:a|one)\s+(third|fourth|fifth|sixth|seventh|eighth|ninth|tenth)\b/i;
/** Kinds of meter box, and no number there. */
const KIND = /\b(?:double|triple)(?=[\s-]+(?:meter|mb|box))/gi;
const EN_SET = new Set(EN);
const WORD = /(?:(?=\p{scx=Arabic})[\p{L}\p{M}])+|(?:(?!\p{scx=Arabic})\p{L})+/gu;

/** The first number written in words, as it stands there, or null. */
export function numberWordIn(said: string): string | null {
  const part = PART.exec(said);
  if (part) return part[0];
  for (const [word] of said.replace(KIND, "").matchAll(WORD)) {
    if (EN_SET.has(word.toLowerCase())) return word;
    if (!/\p{Script=Arabic}/u.test(word)) continue;
    const w = evenArabic(word);
    // what Arabic writes together with the word that follows: and, then for / with / as, then the
    for (const m of ["", "و", "ف", "ب", "ل", "ك", "ال", "وال", "بال", "لل", "وب", "ول", "وبال", "ولل", "فال", "كال"]) if (w.startsWith(m) && isArabic(w.slice(m.length))) return word;
  }
  return null;
}
