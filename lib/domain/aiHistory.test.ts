import { describe, expect, it } from "vitest";
import { DROPPED_TURNS_NOTE, compactHistory, foldedResult, readContent, sendableToday, trimHistory, withoutLegacySource } from "./aiHistory";

const rows = { columns: ["mo"], rows: Array.from({ length: 400 }, (_, i) => [i]) };
const big = JSON.stringify(rows);
// a read kept from when answers cited their sources
const legacy = JSON.stringify({ data: rows, source: { id: "r1", citation: "#ai-source-r1", links: [] } });
const q = (text: string) => ({ role: "user", content: [{ type: "text", text }] });
const sys = { role: "system", content: "context" };
const call = (id: string) => ({ role: "assistant", content: [{ type: "tool_use", id, name: "query_database", input: {} }] });
const result = (id: string, content: string) => ({ role: "user", content: [{ type: "tool_result", tool_use_id: id, content }] });
const answer = { role: "assistant", content: [{ type: "text", text: "Ten." }] };
const contentOf = (m: { content: unknown }) => (m.content as { content: string }[])[0].content;

describe("folding an old chat's look-ups", () => {
  it("folds big results of all but the last questions to a note", () => {
    const chat = [q("One?"), sys, call("a"), result("a", big), answer, q("Two?"), sys, call("b"), result("b", big), answer, q("Three?"), sys, call("c"), result("c", big), answer];
    const out = compactHistory(chat);
    expect(contentOf(out[3])).toMatch(/^\(omitted: /);
    // the last two questions go in full
    expect(out[8]).toBe(chat[8]);
    expect(out[13]).toBe(chat[13]);
    // nothing else changes, and the kept rows are not touched
    expect(out[0]).toBe(chat[0]);
    expect(contentOf(chat[3])).toBe(big);
  });
  it("leaves short results, text and a short chat alone", () => {
    const chat = [q("One?"), sys, call("a"), result("a", "Nothing is late."), answer, q("Two?"), sys, answer, q("Three?"), sys, answer];
    expect(compactHistory(chat)).toEqual(chat);
    expect(compactHistory([q("One?"), sys, call("a"), result("a", big), answer])).toEqual([q("One?"), sys, call("a"), result("a", big), answer]);
  });
  it("sends a read kept with a source to cite without it — folded or in full — so no citation reaches the model", () => {
    const chat = [q("One?"), sys, call("a"), result("a", legacy), answer, q("Two?"), sys, call("b"), result("b", legacy), answer];
    const out = compactHistory(chat, { keepQuestions: 1 });
    expect(contentOf(out[3])).toMatch(/^\(omitted: /);
    expect(contentOf(out[8])).toBe(big);
    expect(JSON.stringify(out)).not.toContain("ai-source-");
  });
  it("folds a plain result to a note", () => {
    expect(foldedResult("x".repeat(2000))).toMatch(/^\(omitted: 2,000 characters/);
  });
});

describe("a chat of any length", () => {
  const turn = (n: number) => [q(`Q${n}?`), sys, call(`t${n}`), result(`t${n}`, big), { role: "assistant", content: [{ type: "thinking", thinking: "…" }, { type: "text", text: `A${n}.` }] }];
  const chat = Array.from({ length: 6 }, (_, i) => turn(i + 1)).flat();
  const texts = (out: { role: string; content: unknown }[]) => out.map((m) => (typeof m.content === "string" ? m.content : (m.content as { type: string; text?: string }[]).map((b) => b.text ?? b.type).join("|")));

  it("sends a chat that fits with its old look-ups folded, and nothing more", () => {
    expect(trimHistory(chat, { maxChars: 1_000_000 })).toEqual(compactHistory(chat));
  });
  it("squeezes the turns before the last ones to their question and final answer, oldest first, until it fits", () => {
    const folded = compactHistory(chat);
    const size = (ms: typeof folded) => JSON.stringify(ms.map((m) => m.content)).length;
    // room for the last two turns in full and the rest squeezed
    const out = trimHistory(chat, { maxChars: size(folded) - 200 });
    expect(texts(out.slice(0, 2))).toEqual(["Q1?", "A1."]);
    // the thinking and the look-ups of a squeezed turn are gone, the answer's text stays
    expect(out[1]).toEqual({ role: "assistant", content: [{ type: "text", text: "A1." }] });
    // the last two turns are whole
    expect(out.slice(-10)).toEqual(folded.slice(-10));
    expect(size(out)).toBeLessThanOrEqual(size(folded) - 200);
  });
  it("drops the oldest turns behind a note only when squeezing is not enough, and keeps the last turns whole", () => {
    const out = trimHistory(chat, { maxChars: 2 * 5 * 200 + 400 });
    // the last two turns stay whole; the note rides on the first kept question
    expect(out).toHaveLength(10);
    expect(out[0]).toEqual({ role: "user", content: [{ type: "text", text: DROPPED_TURNS_NOTE }, { type: "text", text: "Q5?" }] });
    expect(out.slice(1)).toEqual(compactHistory(chat).slice(-9));
  });
  it("keeps a turn that never got its answer as its question alone", () => {
    const broken = [q("Q1?"), sys, call("a"), result("a", big), ...turn(2), ...turn(3)];
    const out = trimHistory(broken, { maxChars: 100 });
    expect(texts(out).some((t) => t.includes("Q1?") || t.includes("Q2?"))).toBe(true);
    expect(out.slice(-5)).toEqual(compactHistory(broken).slice(-5));
  });
});

describe("what a read sends the model", () => {
  it("is the tool's own text, with the app's links beside its data when it has any", () => {
    expect(readContent('{"remaining":6}', [])).toEqual({ content: '{"remaining":6}', data: { remaining: 6 } });
    expect(JSON.parse(readContent('{"remaining":6}', [{ label: "MO A", href: "/trace?mo=A" }]).content)).toEqual({ data: { remaining: 6 }, links: [{ label: "MO A", href: "/trace?mo=A" }] });
    expect(JSON.parse(readContent("No orders.", [{ label: "Tracker", href: "/tracker" }]).content)).toEqual({ data: "No orders.", links: [{ label: "Tracker", href: "/tracker" }] });
    // a sentence is its own data; broken JSON stays as it came
    expect(readContent("{ not json", []).data).toBe("{ not json");
  });
  it("drops an old read's source wrapper and citation, keeping its data and links", () => {
    expect(withoutLegacySource(legacy)).toBe(big);
    const linked = JSON.stringify({ data: "Six left.", source: { id: "r2", citation: "#ai-source-r2", links: [{ label: "MO A", href: "/trace?mo=A" }] } });
    expect(JSON.parse(withoutLegacySource(linked))).toEqual({ data: "Six left.", links: [{ label: "MO A", href: "/trace?mo=A" }] });
    expect(withoutLegacySource(JSON.stringify({ data: "Plain", source: { id: "r3", citation: "#ai-source-r3" } }))).toBe("Plain");
    // anything else goes as it is
    expect(withoutLegacySource(big)).toBe(big);
    expect(withoutLegacySource("see #ai-source-x in text")).toBe("see #ai-source-x in text");
  });
});

describe("sendableToday", () => {
  const tools = new Set(["query_database"]);
  it("sends a chat of today's tools as it was kept", () => {
    const chat = [
      { role: "user", content: [{ type: "text", text: "q" }] },
      { role: "assistant", content: [{ type: "tool_use", name: "query_database", id: "a" }] },
      { role: "user", content: [{ type: "tool_result", content: "rows" }] },
      { role: "assistant", content: [{ type: "text", text: "answer" }] },
    ];
    expect(sendableToday(chat, tools)).toEqual(chat);
  });
  it("sends a chat with a retired tool's call as its words alone", () => {
    const chat = [
      { role: "user", content: [{ type: "text", text: "hold it" }] },
      { role: "system", content: "context" },
      { role: "assistant", content: [{ type: "text", text: "Holding." }, { type: "tool_use", name: "set_order_hold", id: "b" }] },
      { role: "user", content: [{ type: "tool_result", content: "Done" }] },
      { role: "assistant", content: [{ type: "text", text: "Done." }] },
      { role: "user", content: [{ type: "text", text: "next" }] },
    ];
    expect(sendableToday(chat, tools)).toEqual([
      { role: "user", content: [{ type: "text", text: "hold it" }] },
      { role: "system", content: "context" },
      { role: "assistant", content: [{ type: "text", text: "Holding." }, { type: "text", text: "Done." }] },
      { role: "user", content: [{ type: "text", text: "next" }] },
    ]);
  });
  it("takes out a photo kept as a reference to the app's file", () => {
    const chat = [
      { role: "user", content: [{ type: "image", source: { type: "file", file_id: "ai-file:3" } }, { type: "text", text: "read this" }] },
      { role: "assistant", content: [{ type: "text", text: "ok" }] },
    ];
    expect(sendableToday(chat, tools)).toEqual([
      { role: "user", content: [{ type: "text", text: "read this" }] },
      { role: "assistant", content: [{ type: "text", text: "ok" }] },
    ]);
  });
});
