import { describe, expect, it, vi } from "vitest";
import type { ObjectSchema } from "@/lib/domain/aiInput";
import { EDITS, edited, paperShown, RECORDS_INPUT, recordsOf, ROW_KINDS } from "@/lib/domain/assistant/records";
import { CHANGES } from "@/lib/domain/assistant/changes";

// Each change the assistant prepares is one of the app's cards under fewer words: what its tool takes, the card takes.
vi.mock("server-only", () => ({}));

/** Never the assistant's work, whatever it is asked. */
const NEVER = /account|shift_hours|library|report|table_look/;

describe("the changes the assistant prepares", () => {
  it.each(CHANGES.filter((c) => c.name !== "prepare_records"))("$name fills in a card of the app", async (c) => {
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
  }, 30_000); // the first one loads every tool of the app

  it("the rows of a paper take what the app's card of a paper takes, and lack nothing it needs", async () => {
    const { AI_TOOLS } = await import("@/lib/server/ai/tools"), { checkToolInput } = await import("@/lib/server/ai/input");
    const card = AI_TOOLS.find((t) => t.name === "propose_record_papers")!;
    expect(card.access).toBe("papers.record");
    for (const k of ROW_KINDS) {
      const own = (RECORDS_INPUT.properties[k] as { items: ObjectSchema }).items, takes = (card.schema.properties[k] as { items: ObjectSchema }).items;
      expect(Object.keys(takes.properties)).toEqual(expect.arrayContaining(Object.keys(own.properties)));
      expect(own.required).toEqual(expect.arrayContaining([...(takes.required ?? [])]));
      expect(Object.keys(own.properties)).toEqual(expect.arrayContaining(EDITS[k].map((e) => e.key)));
    }
    const input = recordsOf({ day: "2026-12-20", shift: "Night", production: [{ stage: "Cutting", part: "Tank", qty: 4 }], attendance: [{ dept: "Cutting", present: 5 }] }, 7, "words");
    expect(checkToolInput(card, input)).toMatchObject({ ok: true });
    expect(input).toMatchObject({ photo_file_id: 7, production: [{ date: "2026-12-20", shift: "Night" }] });
  });
});

describe("a paper's rows on their card", () => {
  const input = { production: [{ date: "2026-12-20", shift: "Day", stage: "Cutting", part: "Tank", qty: 4, sure: false, note: "4 or 9", record_anyway: true }, { date: "2026-12-20", shift: "Day", stage: "Welding", part: "Case", qty: 2 }] };
  it("the doubtful ones say why, also what the review said", () => {
    expect(paperShown(input, { production: [[], ["ahead: 2 past Cutting"]] })!.rows.map((r) => r.looks)).toEqual([["4 or 9"], ["ahead: 2 past Cutting"]]);
  });
  it("one put right is sure and asks again for a yes that was given to another figure", () => {
    const [row] = (edited(input, { kind: "production", at: 0, cells: { qty: "1,009", parts_no: "" } }) as typeof input).production;
    expect(row).toEqual({ date: "2026-12-20", shift: "Day", stage: "Cutting", part: "Tank", qty: 1009, note: "4 or 9" });
    expect((edited(input, { kind: "production", at: 0, cells: { qty: "4" } }) as typeof input).production[0].record_anyway).toBe(true);
  });
  it("another order takes its own product with it", () => {
    const one = { production: [{ date: "2026-12-20", shift: "Day", stage: "Cutting", part: "Tank", qty: 4, fg: "FG-OLD", bom: "OLD" }] };
    expect((edited(one, { kind: "production", at: 0, cells: { bom: "NEW", fg: "FG-OLD" } }) as typeof one).production[0]).toEqual({ ...one.production[0], bom: "NEW", fg: undefined });
    expect((edited(one, { kind: "production", at: 0, cells: { bom: "NEW", fg: "FG-NEW" } }) as typeof one).production[0].fg).toBe("FG-NEW");
  });
  it("one is taken out, never the last, and nothing that is no number goes in", () => {
    const one = edited(input, { kind: "production", at: 0, cells: null }) as typeof input;
    expect(one.production).toHaveLength(1);
    expect(edited(one, { kind: "production", at: 0, cells: null })).toMatch(/last row/);
    expect(edited(input, { kind: "production", at: 0, cells: { qty: "-3" } })).toMatch(/number/);
    expect(edited(input, { kind: "production", at: 5, cells: null })).toMatch(/not on the card/);
  });
});
