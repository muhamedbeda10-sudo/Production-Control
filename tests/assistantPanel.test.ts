import { createElement } from "react";
import { HadiProvider } from "hadi-ui";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import "@/tests/in2026";
import { needsLook, sinceSays } from "@/components/pages/assistant/Opening";
import { shutOf } from "@/components/pages/assistant/OwnAnswers";
import { turnsOf as turns } from "@/components/pages/assistant/turns";
import { withOrders } from "@/lib/domain/assistant/links";
import { ROW_LETTERS, rowSaid, seesSaid } from "@/lib/domain/assistant/picked";
import { askSchema } from "@/lib/schemas/assistant";
import type { AskShown } from "@/lib/server/assistant/talks";

// What the assistant's panel shows and sends (#1330). The figures and the names are the server's; here is only their look.

const turnsOf = (asks: readonly AskShown[]) => turns(asks, () => {}, async () => null);
const asked = (a: Partial<AskShown>): AskShown => ({ id: 1, question: "إيه المتأخر؟", files: [], more: false, state: "done", doing: "", why: null, error: "", answer: null, cards: [], at: "2026-12-27T10:00:00.000Z", ...a });

describe("the orders an answer names", () => {
  it("open their page, the longer name before one it begins with", () => {
    expect(withOrders(["71001", "71001-002"])("71001-002 قبل 71001")).toBe("[71001-002](/trace?mo=71001-002) قبل [71001](/trace?mo=71001)");
  });
  it("are found with an Arabic letter joined before them, and never inside another number", () => {
    expect(withOrders(["71001"])("و71001 مش 710012 ولا A71001 ولا 71001-9")).toBe("و[71001](/trace?mo=71001) مش 710012 ولا A71001 ولا 71001-9");
  });
  it("are escaped in the address, written without the plant's prefix, and with none nothing changes", () => {
    expect(withOrders(["PF01/MO/7 (x)"])("PF01/MO/7 (x)")).toBe("[7 (x)](/trace?mo=PF01%2FMO%2F7+%28x%29)");
    expect(withOrders([])("71001")).toBe("71001");
  });
});

describe("the rows picked on a page", () => {
  it("say each cell under its head, and nothing for an empty one", () => {
    expect(rowSaid([{ head: "", said: "" }, { head: " Order ", said: "71001\n" }, { head: "Qty", said: "5" }, { head: "Note", said: " " }, { head: "", said: "Late" }])).toBe("Order: 71001 · Qty: 5 · Late");
  });
  it("are never longer than the server takes", () => {
    const row = rowSaid([{ head: "Note", said: "ك".repeat(2000) }]);
    expect(row).toHaveLength(ROW_LETTERS);
    expect(askSchema.safeParse({ question: "ليه؟", place: "/orders", picked: [row], pickedOf: 90 }).success).toBe(true);
  });
  it("stand beside the page's name with their count", () => {
    expect([seesSaid("Orders", 0), seesSaid("Orders", 1), seesSaid("Orders", 1200)]).toEqual(["Orders", "Orders, 1 row picked", "Orders, 1,200 rows picked"]);
  });
});

describe("the words the empty panel opens on (#1362)", () => {
  it("say how many orders moved, stopped and will be late, and from which day", () => {
    const since = (from: string, asked: string | null = null) => ({ asked, from, to: "2026-12-26", worked: 1033, finished: 4, stopped: 0, late: 33, willBeLate: 18 }), say = (from: string, asked: string | null = null) => sinceSays(since(from, asked));
    expect(needsLook(since("2026-12-23")).map((x) => x.n)).toEqual([33, 18, 0]);
    expect(say("2026-12-23")).toBe("الأوردرات من \u206623 Dec\u2069 لحد \u206626 Dec\u2069");
    expect(say("2026-12-23", "2026-12-24")).toMatch(/^من آخر مرة سألتني، الأوردرات من/);
    expect(say("2026-12-26")).toBe("الأوردرات يوم \u206626 Dec\u2069");
  });
  it("say why the assistant is shut from what is so now, not from an old question (#1436)", () => {
    const failed = (why: "credit" | "away") => asked({ state: "failed", why });
    expect(shutOf({ why: "credit" }, undefined)).toBe("credit");
    expect(shutOf({ why: null }, failed("credit"))).toBeNull(); // topped up since
    const at = Date.parse(failed("away").at);
    expect(shutOf({ why: null }, failed("away"), at + 60_000)).toBe("away");
    expect(shutOf({ why: null }, failed("away"), at + 86_400_000)).toBeNull(); // a question of yesterday
    expect(shutOf(null, failed("credit"))).toBe("credit");
    expect(shutOf({ why: null }, asked({}))).toBeNull();
  });
});

describe("the turns of a conversation", () => {
  it("show what is being looked up while it is written", () => {
    expect(turnsOf([asked({ state: "working", doing: "Reading the orders" })])).toMatchObject([
      { id: "q1", from: "person", text: "إيه المتأخر؟" }, { id: "a1", from: "assistant", state: "writing", steps: [{ label: "Reading the orders", state: "running" }] },
    ]);
  });
  it("say why there is no answer", () => {
    expect(turnsOf([asked({ state: "failed", error: "Ask for a part of it." })])[1]).toMatchObject({ state: "failed", error: { props: { children: "Ask for a part of it." } } });
  });
  it("take the answer apart, with what it was read from", () => {
    const [, a] = turnsOf([asked({ answer: { text: "71001 متأخر.\n\n= ناقص | 5 | وحدة", next: [], buttons: [{ label: "Open Orders", href: "/orders" }], sources: [{ title: "Orders", said: "status is Delayed", href: "/orders" }, { title: "Rules", said: "", href: null }], orders: ["71001"] } })]);
    expect(a.answer).toMatchObject({ says: "[71001](/trace?mo=71001) متأخر.", figures: [{ label: "ناقص", value: "5", note: "وحدة" }] });
    expect(a.sources).toEqual([{ label: "Orders", note: "status is Delayed", href: "/orders" }, { label: "Rules" }]);
    expect(a.body).toBeTruthy();
  });
  it("keep a head that names an order, and link the words under it", () => {
    const [, a] = turnsOf([asked({ answer: { text: "Two are late.\n\nOrder 71001:\n- 71001 waits", next: [], buttons: [], sources: [], orders: ["71001"] } })]);
    expect(a.answer?.why).toEqual([{ head: "Order 71001", text: "- [71001](/trace?mo=71001) waits" }]);
    expect(a.basis).toBeUndefined(); // nothing was read, so nothing is claimed
  });
  it("draw an answer kept without a part that came later", () => {
    expect(() => turnsOf([asked({ answer: { text: "Yes." } as AskShown["answer"] })])).not.toThrow();
  });
});

describe("the changes under an answer", () => {
  const card = { id: 7, title: "Stop on GR", changes: [{ field: "Duration", after: "2 h" }], state: "waiting" as const, save: "Record the stop", error: "" };
  const drawn = (c: Partial<AskShown["cards"][number]>) => {
    const [, a] = turnsOf([asked({ answer: { text: "Ready.", next: [], buttons: [], sources: [], orders: [] }, cards: [{ ...card, ...c }] })]);
    return renderToStaticMarkup(createElement(HadiProvider, null as never, a.body));
  };
  it("show what will be saved and the button that saves it", () => {
    expect(drawn({})).toMatch(/Stop on GR.*Duration.*2 h.*Record the stop/);
    expect(drawn({ state: "done" })).not.toContain("Record the stop");
  });
  it("say why one was not saved, and offer no press that does nothing", () => {
    expect(drawn({ state: "failed", error: "GR stood then already." })).toMatch(/new-card-over.*GR stood then already\./);
  });
});
