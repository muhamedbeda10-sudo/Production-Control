import { describe, expect, it } from "vitest";
import {
  expirePopups, groupByFactoryDay, headChanged, holdPopups, inboxPreview, INBOX_POPUP_SHOW_MS, INBOX_POPUP_SHOWN, mergePopups, NO_INBOX_HEAD, popupsAfter, tabOfKind,
  type InboxPopupCard, type InboxPopupItem,
} from "./inbox";

describe("headChanged", () => {
  it("is false for the same count and newest item", () => {
    expect(headChanged({ unread: 2, latestId: 9 }, { unread: 2, latestId: 9 })).toBe(false);
  });
  it("sees a new item even when another was read meanwhile (same count)", () => {
    expect(headChanged({ unread: 2, latestId: 9 }, { unread: 2, latestId: 12 })).toBe(true);
  });
  it("sees an item read", () => {
    expect(headChanged({ unread: 2, latestId: 9 }, { unread: 1, latestId: 9 })).toBe(true);
  });
  it("sees the first item", () => {
    expect(headChanged(NO_INBOX_HEAD, { unread: 1, latestId: 3 })).toBe(true);
  });
});

describe("tabOfKind", () => {
  it("puts each kind on its tab", () => {
    expect(tabOfKind("report")).toBe("reports");
    expect(tabOfKind("task")).toBe("tasks");
    expect(tabOfKind("message")).toBe("alerts");
    expect(tabOfKind("suggestion")).toBe("alerts");
  });
});

describe("inboxPreview", () => {
  it("drops Markdown marks, charts and table rules", () => {
    expect(inboxPreview("## Late\n**T-1** is late\n```chart\n{}\n```\n|a|b|\n|---|---|")).toBe("Late T-1 is late a b");
  });
  it("cuts to the length given", () => {
    expect(inboxPreview("a".repeat(50), 10)).toBe(`${"a".repeat(9)}…`);
  });
});

const item = (id: number): InboxPopupItem => ({ id, kind: "message", title: `m${id}`, preview: "", fromName: null, createdAt: "2026-11-11T08:00:00.000Z", taskId: null });
const card = (id: number, until: number): InboxPopupCard => ({ item: item(id), until });
const ids = (cards: readonly InboxPopupCard[]) => cards.map((c) => c.item.id);

describe("popupsAfter", () => {
  it("keeps only what is newer than what had its turn", () => {
    expect(popupsAfter([item(9), item(7), item(5)], 7).map((i) => i.id)).toEqual([9]);
  });
});

describe("mergePopups", () => {
  it("pops nothing that was already waiting", () => {
    const cards: InboxPopupCard[] = [];
    expect(mergePopups(cards, [item(5), item(4)], 5, 1000)).toBe(cards);
  });
  it("pops a new item once, for the show time", () => {
    const first = mergePopups([], [item(6), item(5)], 5, 1000);
    expect(first).toEqual([card(6, 1000 + INBOX_POPUP_SHOW_MS)]);
    // the same fetch again, the item seen: nothing new, the card as it was
    expect(mergePopups(first, [item(6), item(5)], 6, 5000)).toBe(first);
  });
  it("does not bring back a card that went away while its item is unread", () => {
    expect(mergePopups([], [item(6), item(5)], 6, 5000)).toEqual([]);
  });
  it("drops a card read elsewhere and puts the new ones above the rest", () => {
    const cards = [card(6, 9000), card(5, 8000)];
    expect(ids(mergePopups(cards, [item(7), item(6)], 6, 1000))).toEqual([7, 6]);
  });
  it("holds the newest few at most", () => {
    const got = mergePopups([card(3, 9000), card(2, 9000)], [item(6), item(5), item(4)], 3, 1000);
    expect(got).toHaveLength(INBOX_POPUP_SHOWN);
    expect(ids(got)).toEqual([6, 5, 4]);
  });
});

describe("expirePopups", () => {
  it("drops the cards whose time is up", () => {
    expect(ids(expirePopups([card(2, 3000), card(1, 2000)], 2000))).toEqual([2]);
  });
  it("is the same array when none went", () => {
    const cards = [card(2, 3000)];
    expect(expirePopups(cards, 2999)).toBe(cards);
  });
});

describe("holdPopups", () => {
  it("lets every card stay until then at least, never sooner than it would", () => {
    expect(holdPopups([card(2, 9000), card(1, 2000)], 5000)).toEqual([card(2, 9000), card(1, 5000)]);
  });
  it("holds one card only when told which", () => {
    expect(holdPopups([card(2, 1000), card(1, 1000)], 5000, 1)).toEqual([card(2, 1000), card(1, 5000)]);
  });
  it("is the same array when all stay that long already", () => {
    const cards = [card(2, 9000)];
    expect(holdPopups(cards, 5000)).toBe(cards);
  });
});

describe("groupByFactoryDay", () => {
  const now = new Date("2026-11-11T13:00:00Z"); // 15:00 in Cairo
  const at = (iso: string) => ({ at: iso });
  const group = (xs: { at: string }[]) => groupByFactoryDay(xs, (x) => x.at, now).map((g) => [g.label, g.items.length]);
  it("heads each factory day once, in the list's order", () => {
    expect(group([at("2026-11-11T13:00:00Z"), at("2026-11-11T06:00:00Z"), at("2026-11-10T14:00:00Z"), at("2026-11-09T14:00:00Z"), at("2026-11-09T06:00:00Z")]))
      .toEqual([["Today", 2], ["Yesterday", 1], ["Mon 9 Nov", 2]]);
  });
  it("counts the day on the factory's clock, not UTC's", () => {
    // 22:30 UTC on the 10th is 00:30 on the 11th in Cairo
    expect(group([at("2026-11-10T22:30:00Z"), at("2026-11-10T21:30:00Z")])).toEqual([["Today", 1], ["Yesterday", 1]]);
  });
  it("writes the year of a day in another year", () => {
    expect(group([at("2025-12-31T10:00:00Z")])).toEqual([["Wed 31 Dec 2025", 1]]);
  });
  it("keeps an item with no readable time, under a dash", () => {
    expect(group([at("nonsense")])).toEqual([["—", 1]]);
  });
  it("is empty for an empty list", () => {
    expect(group([])).toEqual([]);
  });
});
