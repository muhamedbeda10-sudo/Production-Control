import { describe, it, expect } from "vitest";
import { compareChatContacts } from "./chatTopic";

describe("compareChatContacts", () => {
  it("puts unread first, then the latest chat, then by name", () => {
    const list = [
      { name: "Zed", unread: 0, lastAt: null },
      { name: "Amr", unread: 0, lastAt: null },
      { name: "Old", unread: 0, lastAt: "2026-11-01T08:00:00.000Z" },
      { name: "New", unread: 0, lastAt: "2026-11-09T08:00:00.000Z" },
      { name: "Ping", unread: 3, lastAt: "2026-10-01T08:00:00.000Z" },
    ];
    expect([...list].sort(compareChatContacts).map((c) => c.name)).toEqual(["Ping", "New", "Old", "Amr", "Zed"]);
  });
});
