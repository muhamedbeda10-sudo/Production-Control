import { describe, expect, it } from "vitest";
import { answerNotice, isPushAddress, isTime, missingOf, morningNotice, noticesOf, openedBy, owedSaid, papersNotice, USUAL_NOTICES } from "./notices";

describe("ADR 0149: the notices of a phone (#1429, #1430)", () => {
  it("reads what an account kept, and the usual where nothing readable is", () => {
    expect(noticesOf(undefined)).toEqual(USUAL_NOTICES);
    expect(noticesOf({ answer: false, papers: null, morning: "06:30" })).toEqual({ answer: false, papers: null, morning: "06:30" });
    expect(noticesOf({ papers: "25:00", morning: 7 })).toEqual(USUAL_NOTICES);
  });
  it("is due at its hour and two hours on, never before it and never when it is off", () => {
    expect(["06:59", "07:00", "09:00", "09:01", "23:59"].map((t) => isTime("07:00", t))).toEqual([false, true, true, false, false]);
    expect(isTime(null, "07:00")).toBe(false);
  });
  it("sends to the browsers' push services alone", () => {
    expect(["https://fcm.googleapis.com/fcm/send/abc", "https://web.push.apple.com/x", "https://updates.push.services.mozilla.com/wpush/v2/x", "https://db5p.notify.windows.com/w/?token=x"].map(isPushAddress)).toEqual([true, true, true, true]);
    expect(["http://fcm.googleapis.com/x", "https://fcm.googleapis.com.evil.co/x", "https://127.0.0.1/x", "https://fcm.googleapis.com:8443/x", "https://a@fcm.googleapis.com/x", "https://evilpush.apple.com.co/", "nonsense", ""].map(isPushAddress)).toEqual(Array(8).fill(false));
  });
  it("names the papers that are missing, and says nothing where none is", () => {
    const rows = [{ dept: "Cutting", Day: "missing", Night: "in" }, { dept: "Welding", Day: "waiting", Night: "missing" }] as const;
    const n = papersNotice({ day: "2026-12-27", rows: [...rows], machines: [] })!;
    expect(n.title).toContain("ناقص 2");
    expect(n.body.replace(/[\u2068\u2069]/g, "")).toBe("Cutting Day، Welding Night");
    expect(openedBy(n.url)).toEqual({ ready: "owed", day: "2026-12-27" });
    const none = papersNotice({ day: "2026-12-27", rows: [{ dept: "Cutting", Day: "missing", Night: "missing" }], machines: [] })!;
    expect(none.title).toContain("لسه ما اتسجلش"); expect(none.body).toContain("Cutting Day + Night");
    expect(papersNotice({ day: "2026-12-27", rows: [{ dept: "Cutting", Day: "in", Night: "later" }], machines: [] })).toBeNull();
  });
  it("says all in only when nothing is missing and nothing is awaited", () => {
    const said = (Day: "in" | "coming" | "later" | "waiting" | "missing") => owedSaid(missingOf({ rows: [{ dept: "Cutting", Day, Night: "in" }] }), "2026-12-27");
    expect(said("in")).toContain("كله وصل");
    expect([said("coming"), said("later"), said("waiting")].every((s) => s.includes("مستنيين 1"))).toBe(true);
    expect(said("missing")).toContain("ناقص 1");
  });
  it("says the morning in three lines, a line with no painting paper as no figure", () => {
    const n = morningNotice({ day: "2026-12-27", lines: [{ line: "TR", made: 22, target: 30, none: null }, { line: "LV", made: 0, target: 10, none: "paper" }], late: { count: 3, first: [] }, owed: { day: "2026-12-27", missing: { count: 1, awaited: 0, named: ["Painting LV Day"], none: false } } });
    expect(n.body.replace(/[\u2068\u2069]/g, "").split("\n")).toEqual(["TR 22 / 30، LV – / 10", "متأخر 3 أوردر", expect.stringContaining("ناقص 1 من ورق")]);
    expect(openedBy(n.url)).toEqual({ ready: "morning" });
  });
  it("opens the conversation of an answer, and nothing it does not know", () => {
    const n = answerNotice({ talk: 12, question: `سجل ${"ورق ".repeat(40)}`, ok: true, files: 3, waiting: 1 });
    expect(openedBy(n.url)).toEqual({ talk: 12 });
    expect(n.body.length).toBeLessThanOrEqual(80);
    expect(["/ask", "/ask?ready=nothing", "/ask?talk=x"].map(openedBy)).toEqual([null, null, null]);
  });
});
