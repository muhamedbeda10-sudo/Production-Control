import { describe, expect, it } from "vitest";
import { dictatedText, speechErrorText, speechLangFor, withDictation } from "./speech";

describe("dictating to the assistant", () => {
  it("listens in Egyptian Arabic unless the draft holds English words — a code is not a word", () => {
    expect(speechLangFor("")).toBe("ar-EG");
    expect(speechLangFor("إيه اللي واقف في اللحام")).toBe("ar-EG");
    expect(speechLangFor("MO/123 اتأخر ليه")).toBe("ar-EG");
    expect(speechLangFor("what is late in welding")).toBe("en-US");
    expect(speechLangFor("MO/123?")).toBe("ar-EG");
    expect(speechLangFor("ATC TN 1000")).toBe("ar-EG");
    expect(speechLangFor("Welding late orders")).toBe("en-US");
  });

  it("joins what was heard for sure and what is still being heard", () => {
    expect(dictatedText("اعملي تقرير", "عن اللحام")).toBe("اعملي تقرير عن اللحام");
    expect(dictatedText("heard", "")).toBe("heard");
    expect(dictatedText("", "  ")).toBe("");
  });

  it("puts the dictation in the box, replacing what it put there last and keeping what was typed meanwhile", () => {
    expect(withDictation("", "", "اعملي")).toBe("اعملي");
    expect(withDictation("اعملي", "اعملي", "اعملي تقرير")).toBe("اعملي تقرير");
    expect(withDictation("Draft  ", "", "heard")).toBe("Draft heard");
    expect(withDictation("Draft heard", "heard", "heard more")).toBe("Draft heard more");
    // typed after the mic placed its words: the dictation goes on at the end, the typing stays
    expect(withDictation("Draft heard typed", "heard", "heard more")).toBe("Draft heard typed heard more");
    // the box cleared (sent) while a late result arrives: nothing of the old question comes back
    expect(withDictation("", "heard", "")).toBe("");
    expect(withDictation("Draft heard", "heard", "")).toBe("Draft");
  });

  it("explains the errors that need a word, and keeps quiet on the rest", () => {
    expect(speechErrorText("not-allowed")).toContain("microphone is blocked");
    expect(speechErrorText("not-allowed", "denied")).toContain("microphone is blocked");
    expect(speechErrorText("not-allowed", "prompt")).toContain("Allow the microphone when the browser asks");
    expect(speechErrorText("service-not-allowed", "prompt")).toContain("microphone is blocked");
    expect(speechErrorText("audio-capture")).toContain("No microphone");
    expect(speechErrorText("network")).toContain("internet");
    expect(speechErrorText("no-speech")).toBe("");
    expect(speechErrorText("aborted")).toBe("");
    expect(speechErrorText("whatever")).toContain("try again");
  });
});
