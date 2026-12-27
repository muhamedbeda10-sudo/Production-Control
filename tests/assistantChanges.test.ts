import { describe, expect, it, vi } from "vitest";
import { CHANGES } from "@/lib/domain/assistant/changes";

// Each change the assistant prepares is one of the app's cards under fewer words: what its tool takes, the card takes.
vi.mock("server-only", () => ({}));

/** Never the assistant's work, whatever it is asked. */
const NEVER = /account|shift_hours|library|report|table_look/;

describe("the changes the assistant prepares", () => {
  it.each(CHANGES)("$name fills in a card of the app", async (c) => {
    const { AI_TOOLS } = await import("@/lib/server/ai/tools");
    const card = AI_TOOLS.find((t) => t.name === c.card)!;
    expect(card.kind).toBe("propose");
    expect(card.access).toBeTruthy();
    expect(c.card).not.toMatch(NEVER);
    const takes = card.schema.properties, own = c.input_schema.properties;
    for (const [k, v] of Object.entries(own)) {
      expect(Object.keys(takes)).toContain(k);
      const some = (s: object) => ("enum" in s ? (s.enum as unknown[]) : []);
      for (const x of some(v)) expect(some(takes[k])).toContain(x);
    }
    // the day of a delay reason is the app's to say: the newest with papers
    for (const k of card.schema.required ?? []) if (!(c.card === "propose_delay_note" && k === "day")) expect(c.input_schema.required).toContain(k);
    for (const k of [...(c.orders ?? []), ...(c.days ?? [])]) expect(Object.keys(own)).toContain(k);
  });
});
