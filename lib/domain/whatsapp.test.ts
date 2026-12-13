import { describe, expect, it } from "vitest";
import { WA_LIMITS, inboundMessages, normalizeWhatsapp, receivedText, relaySender, splitText, textMessages, whatsappText } from "./whatsapp";

const hook = (messages: unknown[], to = "1234567") => ({
  object: "whatsapp_business_account",
  entry: [{ id: "waba", changes: [{ field: "messages", value: { messaging_product: "whatsapp", metadata: { phone_number_id: to }, messages } }] }],
});

describe("ADR 0079: a WhatsApp number is the account's, written with its country code", () => {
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

describe("ADR 0079: what Meta's webhook carries", () => {
  it("reads a text, a photo with its caption, and anything else (a button tap on an old card too)", () => {
    const got = inboundMessages(hook([
      { from: "966551234567", id: "wamid.1", timestamp: "1765550000", type: "text", text: { body: "BOD1 day cut 40 of part 12" } },
      { from: "966551234567", id: "wamid.2", timestamp: "1765550001", type: "image", image: { id: "1001", mime_type: "image/jpeg", caption: "الوردية الصبح" } },
      { from: "966551234567", id: "wamid.3", timestamp: "1765550002", type: "interactive", interactive: { type: "button_reply", button_reply: { id: "ai:approve:42", title: "Confirm" } } },
      { from: "966551234567", id: "wamid.4", timestamp: "1765550003", type: "audio", audio: { id: "9" } },
      { from: "966551234567", id: "wamid.5", timestamp: "1765550004", type: "document", document: { id: "1005", mime_type: "image/png", caption: "sharp" } },
      { from: "966551234567", id: "wamid.6", timestamp: "1765550005", type: "document", document: { id: "1006", mime_type: "application/pdf" } },
    ]));
    expect(got.map((m) => [m.waId, m.kind])).toEqual([["wamid.1", "text"], ["wamid.2", "image"], ["wamid.3", "other"], ["wamid.4", "other"], ["wamid.5", "image"], ["wamid.6", "other"]]);
    expect(got[4].image).toEqual({ id: "1005", mimeType: "image/png" });
    expect(got[0]).toMatchObject({ from: "966551234567", to: "1234567", text: "BOD1 day cut 40 of part 12", at: new Date(1765550000 * 1000) });
    expect(got[1]).toMatchObject({ text: "الوردية الصبح", image: { id: "1001", mimeType: "image/jpeg" } });
    expect(got[3].type).toBe("audio");
  });
  it("leaves out statuses, other objects, and a message with no id or a bad sender", () => {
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

describe("a reply as WhatsApp text", () => {
  it("tells the sender a paper came, by its number (ADR 0079)", () => {
    expect(receivedText(12, "image")).toBe("✅ استلمت الورقة رقم 12، هتتسجل في التطبيق خلال دقايق.");
    expect(receivedText(12, "text")).toBe("✅ استلمت رسالتك رقم 12، هتتسجل في التطبيق خلال دقايق.");
    expect(receivedText(12, "image").length).toBeLessThanOrEqual(WA_LIMITS.text);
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

describe("ADR 0079: the relay (a linked WhatsApp with no buttons)", () => {
  it("reads the sender's number however the relay writes it; an @lid id or a group is not one", () => {
    expect(relaySender("966551234567@s.whatsapp.net")).toBe("966551234567");
    expect(relaySender("+20 100 123 4567")).toBe("201001234567");
    expect(relaySender("966551234567:12@s.whatsapp.net")).toBe("966551234567");
    expect(relaySender("123456789012345@lid")).toBeNull();
    expect(relaySender("120363000000000000@g.us")).toBeNull();
  });
});
