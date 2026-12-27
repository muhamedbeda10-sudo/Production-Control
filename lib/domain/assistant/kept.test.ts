import { describe, expect, it } from "vitest";
import { keptAnew, keptOf, keptSaid, KEPT_WORDS, noteOn, type Kept } from "./kept";
import { Spoken } from "./spoken";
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
    // the last of the list taken away, and one the assistant changed itself and the person took back
    expect(keptAnew(one, [`${one}\n- more\n\nq`])).toBe(one);
    expect(keptAnew(one, [one], true)).toBe(one);
    expect(keptAnew("", [], true)).toMatch(/nothing any more/);
    const gone = keptAnew("", [one]);
    expect(gone).toMatch(/nothing any more/);
    expect(keptAnew("", [one, gone])).toBe("");
    expect(keptAnew("", [])).toBe("");
  });
});

it("a name is kept once: the same kind first, then the one it takes the place of, then another kind (#1410)", () => {
  const all: Kept[] = [{ id: 1, kind: "habit", name: "المتأخر", words: "a", on: "" }, { id: 2, kind: "way", name: "الصبح", words: "b", on: "" }, { id: 3, kind: "word", name: "الصبح", words: "c", on: "" }];
  expect(noteOn(all, { kind: "decision", name: "المتأخر", words: "x" })?.id).toBe(1);
  expect(noteOn(all, { kind: "word", name: "الصبح", words: "x" })?.id).toBe(3);
  expect(noteOn(all, { kind: "decision", name: "جديد", words: "x", old: "الصبح" })?.id).toBe(2);
  expect(noteOn(all, { kind: "decision", name: "جديد", words: "x" })).toBeUndefined();
});

describe("the numbers of a thing to keep (#1410)", () => {
  it("are the person's own, in digits and in words", () => {
    const said = new Spoken("هات أول خمسة من 4500012896");
    expect(said.strange("عايز أول خمسة")).toBeNull(); expect(said.strange("wants the first 5")).toBeNull();
    expect(said.strange("96 late")).toBe("96"); expect(said.strange("twenty late")).toBe("twenty"); expect(said.strange("فيه عشرين متأخر")).toBe("عشرين");
  });
});

describe("a question asked back (#1384)", () => {
  it("is taken apart into its words and its choices", () => {
    expect(takenApart("أنهي أوردر؟\n\nChoices: [[B3]] :: المتأخر | [[B5]]\nTitle: سؤال")).toEqual({ words: "أنهي أوردر؟", next: [], title: "سؤال", choices: [{ label: "[[B3]]", note: "المتأخر" }, { label: "[[B5]]" }] });
    expect(takenApart("Which?\nChoices: a | b | c | d | e").choices).toHaveLength(4);
    expect(takenApart("The choices: stay in the text").choices).toEqual([]);
  });
});
