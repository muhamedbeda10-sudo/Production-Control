import { describe, expect, it } from "vitest";
import {
  CARD_BUTTONS, WA_LIMITS, buttonId, cardMessage, cardOutcomeText, cardText, parseDecision, relaySender, inboundMessages, normalizeWhatsapp, parseButtonId, plainAnswer, splitText,
  textMessages, whatsappText,
} from "./whatsapp";

const hook = (messages: unknown[], to = "1234567") => ({
  object: "whatsapp_business_account",
  entry: [{ id: "waba", changes: [{ field: "messages", value: { messaging_product: "whatsapp", metadata: { phone_number_id: to }, messages } }] }],
});

describe("ADR 0063: a WhatsApp number is the account's, written with its country code", () => {
  it("reads the ways an owner types a number", () => {
    expect(normalizeWhatsapp("+966 55 123 4567")).toBe("966551234567");
    expect(normalizeWhatsapp("00201001234567")).toBe("201001234567");
    expect(normalizeWhatsapp("(+20) 100-123-4567")).toBe("201001234567");
    expect(normalizeWhatsapp("  ")).toBeNull();
    expect(whatsappText("966551234567")).toBe("+966551234567");
  });
  it("refuses a local number, letters and a number of the wrong length", () => {
    expect(() => normalizeWhatsapp("0551234567")).toThrow(/country code/);
    expect(() => normalizeWhatsapp("+966 55 abc")).toThrow(/digits only/);
    expect(() => normalizeWhatsapp("+1234")).toThrow(/8 to 15 digits/);
    expect(() => normalizeWhatsapp("+9665512345678901")).toThrow(/8 to 15 digits/);
    expect(() => normalizeWhatsapp("+0551234567")).toThrow();
  });
});

describe("ADR 0063: what Meta's webhook carries", () => {
  it("reads a text, a photo with its caption, a card's button and anything else", () => {
    const got = inboundMessages(hook([
      { from: "966551234567", id: "wamid.1", timestamp: "1765550000", type: "text", text: { body: "BOD1 day cut 40 of part 12" } },
      { from: "966551234567", id: "wamid.2", timestamp: "1765550001", type: "image", image: { id: "1001", mime_type: "image/jpeg", caption: "الوردية الصبح" } },
      { from: "966551234567", id: "wamid.3", timestamp: "1765550002", type: "interactive", interactive: { type: "button_reply", button_reply: { id: "ai:approve:42", title: "Confirm" } } },
      { from: "966551234567", id: "wamid.4", timestamp: "1765550003", type: "audio", audio: { id: "9" } },
      { from: "966551234567", id: "wamid.5", timestamp: "1765550004", type: "document", document: { id: "1005", mime_type: "image/png", caption: "sharp" } },
      { from: "966551234567", id: "wamid.6", timestamp: "1765550005", type: "document", document: { id: "1006", mime_type: "application/pdf" } },
    ]));
    expect(got.map((m) => [m.waId, m.kind])).toEqual([["wamid.1", "text"], ["wamid.2", "image"], ["wamid.3", "button"], ["wamid.4", "other"], ["wamid.5", "image"], ["wamid.6", "other"]]);
    expect(got[4].image).toEqual({ id: "1005", mimeType: "image/png" });
    expect(got[0]).toMatchObject({ from: "966551234567", to: "1234567", text: "BOD1 day cut 40 of part 12", at: new Date(1765550000 * 1000) });
    expect(got[1]).toMatchObject({ text: "الوردية الصبح", image: { id: "1001", mimeType: "image/jpeg" } });
    expect(got[2].button).toEqual({ approve: true, actionId: 42 });
    expect(got[3].type).toBe("audio");
  });
  it("leaves out statuses, other objects, a message with no id or a bad sender, and a button that is not a card's", () => {
    expect(inboundMessages({ object: "page", entry: [] })).toEqual([]);
    expect(inboundMessages({ object: "whatsapp_business_account", entry: [{ changes: [{ field: "messages", value: { statuses: [{ id: "x" }] } }] }] })).toEqual([]);
    const got = inboundMessages(hook([
      { from: "966551234567", type: "text", text: { body: "no id" } },
      { from: "abc", id: "wamid.5", type: "text", text: { body: "bad sender" } },
      { from: "966551234567", id: "wamid.6", type: "interactive", interactive: { type: "button_reply", button_reply: { id: "ai:approve:x; drop" } } },
    ]));
    expect(got.map((m) => [m.waId, m.kind])).toEqual([["wamid.6", "other"]]);
    expect(inboundMessages(null)).toEqual([]);
    expect(inboundMessages("x")).toEqual([]);
  });
});

describe("ADR 0063: a card goes to WhatsApp with Confirm / Reject", () => {
  const card = { id: 42, title: "Record 3 rows: BOD1 day 12-12", summary: "Cutting, day shift, from the paper", changes: [{ label: "MO 1234 part 12", after: "40" }, { label: "MO 1235 part 3", before: "10", after: "12" }] };
  it("names the card, lists what changes, and carries the card's id on each button", () => {
    const m = cardMessage("966551234567", card);
    expect(m.type).toBe("interactive");
    expect(m.interactive.body.text).toContain("*Record 3 rows: BOD1 day 12-12* (#42)");
    expect(m.interactive.body.text).toContain("• MO 1235 part 3: 10 → 12");
    expect(m.interactive.action.buttons.map((b) => b.reply)).toEqual([{ id: "ai:approve:42", title: CARD_BUTTONS.approve }, { id: "ai:reject:42", title: CARD_BUTTONS.reject }]);
    for (const b of m.interactive.action.buttons) expect(b.reply.title.length).toBeLessThanOrEqual(WA_LIMITS.buttonTitle);
  });
  it("keeps a long card inside WhatsApp's body limit, the changes first", () => {
    const long = { ...card, summary: "x".repeat(900), changes: Array.from({ length: 40 }, (_, i) => ({ label: `MO ${i}`, after: `${i}` })) };
    const fits = cardMessage("966551234567", long).interactive.body.text;
    expect(fits).not.toContain("xxxx");
    expect(fits).toContain("• MO 39: 39");
    const huge = { ...long, changes: Array.from({ length: 200 }, (_, i) => ({ label: `MO ${i}`, after: `${i}` })) };
    const text = cardMessage("966551234567", huge).interactive.body.text;
    expect(text.length).toBeLessThanOrEqual(WA_LIMITS.body);
    expect(text).toContain("whole card is in the app");
  });
  it("reads a button back, and nothing else", () => {
    expect(parseButtonId(buttonId({ approve: false, actionId: 7 }))).toEqual({ approve: false, actionId: 7 });
    for (const bad of ["ai:approve:0", "ai:approve:-1", "ai:ok:3", "ai:approve:12345678901", ""]) expect(parseButtonId(bad)).toBeNull();
  });
  it("tells what a tap did, in Arabic, with the card's result or reason", () => {
    const base = { id: 42, title: "Record", result: "3 rows recorded", error: null };
    expect(cardOutcomeText({ ...base, status: "executed" })).toBe("✅ تم: «Record» (#42)\n3 rows recorded");
    expect(cardOutcomeText({ ...base, status: "stale", error: "MO 1234 moved" })).toContain("البيانات اتغيرت");
    expect(cardOutcomeText({ ...base, status: "rejected" })).toContain("اتلغى");
  });
});

describe("the answer as WhatsApp text", () => {
  it("makes Markdown plain: bold, headings, links, lists, table rules", () => {
    expect(plainAnswer("## Cut today\n**40** pieces, see [Trace](/trace?mo=1)\n- a\n- b\n|---|---|")).toBe("*Cut today*\n*40* pieces, see Trace\n• a\n• b");
    expect(plainAnswer('40 قطعة.\n\n```followups\n["كام فاضل؟"]\n```')).toBe("40 قطعة.");
  });
  it("splits a long answer at paragraph ends, each within the limit, the first one quoting the message", () => {
    const text = Array.from({ length: 30 }, (_, i) => `Paragraph ${i} ${"word ".repeat(40)}`).join("\n\n");
    const parts = splitText(text, 1000);
    expect(parts.length).toBeGreaterThan(1);
    for (const p of parts) expect(p.length).toBeLessThanOrEqual(1000);
    expect(parts.join("\n\n").replace(/\s+/g, " ")).toBe(text.replace(/\s+/g, " ").trim());
    const msgs = textMessages("966551234567", "x".repeat(5000), "wamid.1");
    expect(msgs).toHaveLength(2);
    expect(msgs[0].context).toEqual({ message_id: "wamid.1" });
    expect(msgs[1].context).toBeUndefined();
  });
});

describe("ADR 0063: the relay (a linked WhatsApp with no buttons)", () => {
  it("reads the sender's number however the relay writes it; an @lid id or a group is not one", () => {
    expect(relaySender("966551234567@s.whatsapp.net")).toBe("966551234567");
    expect(relaySender("+20 100 123 4567")).toBe("201001234567");
    expect(relaySender("966551234567:12@s.whatsapp.net")).toBe("966551234567");
    expect(relaySender("123456789012345@lid")).toBeNull();
    expect(relaySender("120363000000000000@g.us")).toBeNull();
  });
  it("takes a card decided in words, with its number or not (Arabic digits too)", () => {
    expect(parseDecision("تأكيد")).toEqual({ approve: true, actionId: null });
    expect(parseDecision(" تاكيد 42 ")).toEqual({ approve: true, actionId: 42 });
    expect(parseDecision("إلغاء #٤٣")).toEqual({ approve: false, actionId: 43 });
    expect(parseDecision("Confirm")).toEqual({ approve: true, actionId: null });
    expect(parseDecision("تأكيد الطلبية بكرة")).toBeNull();
    expect(parseDecision("كام قطعة؟")).toBeNull();
  });
  it("writes a card as text that says how to confirm it", () => {
    const t = cardText({ id: 42, title: "Record 3 rows", summary: "From the paper", changes: [{ label: "MO 1234 part 12", after: "40" }] });
    expect(t).toContain("*Record 3 rows* (#42)");
    expect(t).toContain("• MO 1234 part 12: 40");
    expect(t.endsWith("اكتب «تأكيد 42» عشان يتنفذ، أو «إلغاء 42».")).toBe(true);
  });
});
