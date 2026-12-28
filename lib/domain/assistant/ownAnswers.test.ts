import { describe, expect, it } from "vitest";
import { isOwnAnswer, OWN_ANSWERS, ownFor } from "./ownAnswers";

describe("the questions the app answers by itself", () => {
  it("knows its own list", () => {
    expect(["today", "delete"].map(isOwnAnswer)).toEqual([true, false]);
    expect(OWN_ANSWERS.map((r) => ownFor(r.ask))).toEqual(OWN_ANSWERS.map((r) => r.id));
  });
  it.each([["ايه انتاجيه النهارده", "today"], ["إنتاجية النهاردة كام؟", "today"], ["عملنا كام النهارده", "today"], ["إيه المتأخر", "late"], ["كام أوردر متأخر دلوقتي؟", "late"], ["فيه ورق ناقص؟", "owed"], ["ابعتلي إكسيل تقرير الإنتاج", "report"]])(
    "%s is %s", (q, id) => expect(ownFor(q)).toBe(id));
  it("leaves a question over one order or ticked rows to the assistant", () => expect(["/trace?mo=1", "/orders?look=x", "/records?picked=a&of=1", "/orders"].map((at) => ownFor("إيه المتأخر", at))).toEqual([null, null, null, "late"]));
  // another word asks for something else, and the day's figures of the lines are no answer to it
  it.each(["انتاجية Punch 2 النهارده", "إنتاج المحولات النهارده", "انتاج امبارح", "إنتاج يوم 5", "ليه الانتاج قليل النهارده", "إيه المتأخر، ومين أكلمه؟", "سجل انتاج النهارده", "ورق اللحام الناقص", "الورق الناقص امبارح", "الأوردر متأخر كام؟", "هو متأخر؟", "عملنا كام يوم", "انتاجنا كام في اليوم", "الإنتاج", "", "؟"])(
    "%s waits for the assistant", (q) => expect(ownFor(q)).toBeNull());
});
