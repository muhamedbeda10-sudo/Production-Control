import { describe, expect, it } from "vitest";
import { AI_CHATS_BULK_MAX, AI_QUESTIONS_MAX, AI_QUESTION_OPTIONS_MAX, AI_REPORT_TITLE_MAX, AI_DEFAULT_SUGGESTIONS, answersText, asksForSuggestions, chatIdsOf, printPartsOf, printableOf, questionsOf, chatPlan, chatTextOf, followupsOf, reportTitleOf, hasPageSuggestions, ltrRuns, scopeLineOf, safeHref, suggestionsFor, withoutFollowups } from "./aiAnswer";

describe("follow-up questions in an answer", () => {
  it("reads the JSON list of the last followups block, at most three, no duplicates", () => {
    const text = 'Done.\n\n```followups\n["إيه اللي واقف في اللحام؟", "Which tanks failed?", "which tanks failed?", "Four", "Five"]\n```\n';
    expect(followupsOf(text)).toEqual(["إيه اللي واقف في اللحام؟", "Which tanks failed?", "Four"]);
  });
  it("takes one question a line when the brackets are missing, and ignores anything else", () => {
    expect(followupsOf("```followups\n- Why?\n2. How?\n```")).toEqual(["Why?", "How?"]);
    expect(followupsOf('```followups\n{"a":1}\n```')).toEqual([]);
    expect(followupsOf("no block")).toEqual([]);
  });
  it("strips the block from what is printed, and a half-written one while streaming", () => {
    expect(withoutFollowups('Answer.\n\n```followups\n["A"]\n```\n')).toBe("Answer.");
    expect(withoutFollowups("Answer.\n\n```followups\n[\"A\"", true)).toBe("Answer.");
    expect(withoutFollowups("Answer.\n\n```chart\n{}\n```", true)).toBe("Answer.\n\n```chart\n{}\n```");
  });
});

describe("the scope line", () => {
  it("reads a Scope line, in either language, and nothing else", () => {
    expect(scopeLineOf("Scope: TR · 1–26 Oct · read 14:32")).toBe("TR · 1–26 Oct · read 14:32");
    expect(scopeLineOf("**النطاق:** TR · أكتوبر")).toBe("TR · أكتوبر");
    expect(scopeLineOf("The scope of the plan is wide.")).toBeNull();
    expect(scopeLineOf(`Scope: ${"x".repeat(201)}`)).toBeNull();
  });
  it("safeHref is the one rule for a link the assistant may draw — in-app paths only", () => {
    expect(safeHref("/tracker?view=monthly#row-3")).toBe(true);
    for (const bad of ["//evil.test", "https://evil.test", "javascript:alert(1)", "/\\evil", "/trace\n", "/a\u0000b", "tracker", "", "/" + "x".repeat(500)]) {
      expect(safeHref(bad), JSON.stringify(bad)).toBe(false);
    }
  });
  it("drops a follow-up longer than a line", () => {
    expect(followupsOf(`\`\`\`followups\n["${"x".repeat(161)}", "Short"]\n\`\`\``)).toEqual(["Short"]);
  });
});

describe("the model and effort of a question", () => {
  it("takes what the person picked, and the strongest model at high effort when nothing was", () => {
    expect(chatPlan({ maxCalls: 14 })).toEqual({ model: "claude-opus-5-5", effort: "medium", maxCalls: 14 });
    expect(chatPlan({ model: "claude-haiku-5-5", effort: "low", maxCalls: 14 })).toEqual({ model: "claude-haiku-5-5", effort: "low", maxCalls: 14 });
    expect(chatPlan({ model: "claude-3-retired", effort: "ultra", maxCalls: 14 })).toEqual({ model: "claude-opus-5-5", effort: "medium", maxCalls: 14 });
  });
  it("extra-high and max effort get half again the calls, up to the cap", () => {
    expect(chatPlan({ effort: "xhigh", maxCalls: 14 })).toEqual({ model: "claude-opus-5-5", effort: "xhigh", maxCalls: 21 });
    expect(chatPlan({ effort: "max", maxCalls: 28 }).maxCalls).toBe(30);
  });
});

describe("the suggestions on an empty chat", () => {
  it("puts the screen's own questions first, then the defaults, six in all", () => {
    const s = suggestionsFor("closeout");
    expect(s[0]).toContain("MOs");
    expect(s).toHaveLength(6);
    expect(new Set(s).size).toBe(6);
    expect(suggestionsFor(null)).toEqual(AI_DEFAULT_SUGGESTIONS);
    expect(hasPageSuggestions("closeout")).toBe(true);
    expect(hasPageSuggestions("worklist.painting")).toBe(false); // the Floor pages left the app
    expect(hasPageSuggestions("analytics")).toBe(false);
    expect(hasPageSuggestions(null)).toBe(false);
    expect(suggestionsFor("nowhere", 4)).toEqual(AI_DEFAULT_SUGGESTIONS.slice(0, 4));
  });
});

describe("an answer as plain text", () => {
  it("drops charts and follow-ups, and flattens tables and marks", () => {
    const md = "**Ten late**.\n\n| MO | Days |\n|---|---:|\n| 4471 | 3 |\n\n```chart\n{\"type\":\"kpi\"}\n```\n\n> ⚠️ Check it\n\n```followups\n[\"Why?\"]\n```";
    expect(chatTextOf(md)).toBe("Ten late.\n\nMO · Days\n4471 · 3\n\n⚠️ Check it");
  });
});

describe("chatIdsOf", () => {
  it("keeps whole positive ids once each and drops the rest", () => {
    expect(chatIdsOf([3, 3, 7, 0, -2, 1.5, "4", null, Number.NaN, 9])).toEqual([3, 7, 9]);
  });
  it("reads nothing from what is not a list", () => {
    expect(chatIdsOf("1,2")).toEqual([]);
    expect(chatIdsOf(undefined)).toEqual([]);
  });
  it("stops at the bulk limit", () => {
    const many = Array.from({ length: AI_CHATS_BULK_MAX + 50 }, (_, i) => i + 1);
    expect(chatIdsOf(many)).toHaveLength(AI_CHATS_BULK_MAX);
  });
});

describe("an answer's own name, for its printout", () => {
  it("is the heading the answer opens on, taken off the body", () => {
    expect(reportTitleOf("# Weekly Cut KPIs\n\nThe cut ran 94%.")).toEqual({ title: "Weekly Cut KPIs", body: "The cut ran 94%." });
  });
  it("drops the heading's Markdown marks, leading emoji and closing hashes", () => {
    expect(reportTitleOf("## **Scrap** review `Oct` ##\ntext").title).toBe("Scrap review Oct");
    expect(reportTitleOf("# 📊 [Cut](/plan) *KPIs*\ntext").title).toBe("Cut KPIs");
  });
  it("reads an Arabic heading as it is", () => {
    expect(reportTitleOf("# ملخص الإنتاج — أكتوبر\nنص").title).toBe("ملخص الإنتاج — أكتوبر");
  });
  it("is no name when the answer opens on text", () => {
    const text = "The cut ran 94%.\n\n# Later heading";
    expect(reportTitleOf(text)).toEqual({ title: null, body: text });
  });
  it("is no name for a deeper heading or an empty one", () => {
    expect(reportTitleOf("#### Detail\ntext").title).toBeNull();
    expect(reportTitleOf("#   \ntext").title).toBeNull();
  });
  it("keeps a long name to the printout's length", () => {
    expect(reportTitleOf(`# ${"x".repeat(300)}`).title).toHaveLength(AI_REPORT_TITLE_MAX);
  });
});

describe("questions the assistant asks", () => {
  const text = 'I need two things first.\n\n```questions\n[{"question":"Which month?","options":["October","November","october"]},{"q":"Which lines?","choices":["TR","LV"],"multi":true},{"question":"How many?"}]\n```\n';
  it("reads the last block: options deduplicated, multi only with options to pick", () => {
    expect(questionsOf(text)).toEqual([
      { question: "Which month?", options: ["October", "November"], multi: false },
      { question: "Which lines?", options: ["TR", "LV"], multi: true },
      { question: "How many?", options: [], multi: false },
    ]);
  });
  it("caps the questions and the options, and ignores anything not shaped as a question", () => {
    const many = Array.from({ length: 9 }, (_, i) => ({ question: `Q${i}`, options: Array.from({ length: 9 }, (_, j) => `o${j}`) }));
    const got = questionsOf("```questions\n" + JSON.stringify(many) + "\n```");
    expect(got).toHaveLength(AI_QUESTIONS_MAX);
    expect(got[0].options).toHaveLength(AI_QUESTION_OPTIONS_MAX);
    expect(questionsOf("```questions\nnot json\n```")).toEqual([]);
    expect(questionsOf('```questions\n[1, "x", {"options":["a"]}]\n```')).toEqual([]);
    expect(questionsOf("no block")).toEqual([]);
  });
  it("is never shown, copied or printed as text, even while it streams", () => {
    expect(withoutFollowups(text)).toBe("I need two things first.");
    expect(withoutFollowups("Which one?\n\n```questions\n[{\"quest", true)).toBe("Which one?");
  });
  it("sends the answers back: one question as its answer, several as lines, the unanswered left out", () => {
    const qs = questionsOf(text);
    expect(answersText(qs.slice(0, 1), [{ picked: ["November"], other: "" }])).toBe("November");
    expect(answersText(qs, [{ picked: ["October"], other: "" }, { picked: ["TR", "LV", "Bogus"], other: " only  tanks " }, undefined])).toBe("Which month?: October\nWhich lines?: TR, LV, only tanks");
    expect(answersText(qs, [{ picked: [], other: "  " }])).toBe("");
  });
});

describe("what a printout carries", () => {
  const answer = [
    "> اعطني تقرير يومية",
    "",
    "The month closed at **92%**.",
    "",
    "> ⚠️ Two days look wrong in the log.",
    "",
    "## الخلاصة",
    "",
    "| Dept | Eff |",
    "|---|---|",
    "| Cut | 90% |",
    "",
    "```chart",
    '{"type":"bar"}',
    "```",
    "",
    "## اقتراحات",
    "",
    "1. Record attendance every day",
    "",
    "### A part of it",
    "",
    "more advice",
    "",
    "## Notes",
    "",
    "- Not checked: overtime",
    "",
    "## Figures",
    "",
    "kept",
    "",
    "النطاق: TR · 1–29 Oct · read 16:09",
  ].join("\n");
  it("prints what was asked alone: no callouts, notes, scope, quoted question or suggestions", () => {
    const out = printableOf(answer, "report");
    expect(out).toContain("The month closed at **92%**.");
    expect(out).toContain("| Cut | 90% |");
    expect(out).toContain('```chart\n{"type":"bar"}\n```');
    expect(out).toContain("## Figures\n\nkept");
    for (const gone of ["اعطني", "⚠️", "اقتراحات", "Record attendance", "more advice", "Not checked", "النطاق"]) expect(out).not.toContain(gone);
  });
  it("keeps the suggestions when chosen, and everything as the chat shows it", () => {
    const out = printableOf(answer, "suggestions");
    expect(out).toContain("## اقتراحات");
    expect(out).toContain("more advice");
    expect(out).not.toContain("⚠️");
    expect(printableOf(answer, "all")).toBe(answer);
  });
  it("says what an answer carries besides the report", () => {
    expect(printPartsOf(answer)).toEqual({ suggestions: true, notes: true });
    expect(printPartsOf("Just **12** late.\n\n## Details\n\n- a")).toEqual({ suggestions: false, notes: false });
    expect(printPartsOf("Done.\n\nScope: TR · today · read 10:00")).toEqual({ suggestions: false, notes: true });
  });
  it("never touches a fenced block, and never prints an empty page", () => {
    expect(printableOf("```chart\n> ⚠️ not a callout\nScope: x\n```", "report")).toBe("```chart\n> ⚠️ not a callout\nScope: x\n```");
    expect(printableOf("Lead.\n\n> ⚠️ Two days look wrong\nin the log.\n\nMore.", "report")).toBe("Lead.\n\nMore.");
    expect(printableOf("Lead.\n\n## المطلوب إنتاجه\n\n- 12 tanks\n\n## Next steps\n\n- push", "report")).toBe("Lead.\n\n## المطلوب إنتاجه\n\n- 12 tanks");
    expect(printableOf("## Suggestions\n\n1. Do this", "report")).toBe("## Suggestions\n\n1. Do this");
    expect(printableOf("# Suggestions for November\n\n1. Do this", "report")).toContain("1. Do this");
  });
  it("knows a question that asks for suggestions", () => {
    expect(asksForSuggestions("وفي الآخر أهم 3 اقتراحات")).toBe(true);
    expect(asksForSuggestions("What do you recommend?")).toBe(true);
    expect(asksForSuggestions("اعطني تقرير الكفاءة")).toBe(false);
  });
});

describe("ltrRuns", () => {
  const runs = (t: string) => ltrRuns(t).filter((r) => r.ltr).map((r) => r.text);

  it("keeps an order's number, dash and code as one run", () => {
    expect(runs("01564 – CB 00016S11 (قطعة واحدة): كل أوردراته مقفولة")).toEqual(["01564 – CB 00016S11"]);
    expect(runs("الأوردر TN/TC 12008E14M14 (3+3) – 01561 مقفول")).toEqual(["TN/TC 12008E14M14 (3+3) – 01561"]);
  });

  it("splits runs at Arabic words and punctuation", () => {
    expect(runs("فيها: 36041 و36041-002 و36525، و36734")).toEqual([]);
    expect(runs("الأوردر PF01/MO/46207-001 لسه فاضل CB 19")).toEqual(["PF01/MO/46207-001", "CB 19"]);
  });

  it("leaves a single word or number in the text", () => {
    expect(ltrRuns("نزلت 11 قطعة على Delivered")).toEqual([{ text: "نزلت 11 قطعة على Delivered", ltr: false }]);
  });

  it("leaves digits alone, so a range reads as Arabic orders it", () => {
    expect(runs("من 3 - 5 أيام، من 08:00 - 16:00")).toEqual([]);
  });

  it("gives the whole text back, in order", () => {
    const t = "مسجّل (Cut = 0) على BOM 39611-005 بس";
    expect(ltrRuns(t).map((r) => r.text).join("")).toBe(t);
    expect(runs(t)).toEqual(["Cut = 0", "BOM 39611-005"]);
  });
});
