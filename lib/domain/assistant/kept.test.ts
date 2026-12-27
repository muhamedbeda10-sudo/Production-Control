import { describe, expect, it } from "vitest";
import { keptAnew, keptOf, keptSaid, KEPT_WORDS } from "./kept";
import { takenApart } from "./reply";

describe("what the assistant keeps of a person (#1384)", () => {
  it("takes a thing with a name and words, and says what is wrong with another", () => {
    expect(keptOf({ kind: "way", name: "  مراجعة   الصبح ", words: "ابدأ بالمتأخر\nوبعده الماكينات" })).toEqual({ kind: "way", name: "مراجعة الصبح", words: "ابدأ بالمتأخر وبعده الماكينات" });
    expect(keptOf({ kind: "rule", name: "x", words: "y" })).toMatch(/^Say what it is/);
    expect(keptOf({ kind: "word", name: " . ", words: "y" })).toBe("Give it a name.");
    expect(keptOf({ kind: "word", name: "الكبيرة", words: "x".repeat(KEPT_WORDS + 1) })).toMatch(/letters at most/);
  });
  it("is told once in a talk, again when it changed, and once when it is gone; names go behind symbols", () => {
    const one = keptSaid([{ kind: "word", name: "الكبير", words: "means 44004E13M12" }], (s) => s.replace("44004E13M12", "[[B1]]"));
    expect(one).toContain('Own word, "الكبير": means [[B1]]');
    expect(keptAnew(one, [])).toBe(one);
    expect(keptAnew(one, ["Now it is Monday.\n\n" + one + "\n\nq", "another"])).toBe("");
    expect(keptAnew(`${one}\n- more`, [one])).toContain("- more");
    const gone = keptAnew("", [one]);
    expect(gone).toMatch(/nothing any more/);
    expect(keptAnew("", [one, gone])).toBe("");
    expect(keptAnew("", [])).toBe("");
  });
});

describe("a question asked back (#1384)", () => {
  it("is taken apart into its words and its choices", () => {
    expect(takenApart("أنهي أوردر؟\n\nChoices: [[B3]] :: المتأخر | [[B5]]\nTitle: سؤال")).toEqual({ words: "أنهي أوردر؟", next: [], title: "سؤال", choices: [{ label: "[[B3]]", note: "المتأخر" }, { label: "[[B5]]" }] });
    expect(takenApart("Which?\nChoices: a | b | c | d | e").choices).toHaveLength(4);
    expect(takenApart("The choices: stay in the text").choices).toEqual([]);
  });
});
