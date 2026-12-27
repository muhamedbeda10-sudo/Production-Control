// The app on a phone is the assistant alone (Beda 27-12, #1375): he asks and it answers, and no page of the app opens.

/** Where a phone stands; nothing on it leads anywhere else. */
export const PHONE_PATH = "/ask";

/** A phone, by what its browser says of itself. A tablet, and a phone asked for the desktop site, get the pages. */
export function isPhone(h: { get(name: string): string | null }): boolean {
  const said = h.get("sec-ch-ua-mobile"), agent = h.get("user-agent") ?? "";
  return said ? said === "?1" : /iPhone|iPod|Android.*Mobile|Mobile.*Firefox/i.test(agent);
}

/** Told to the model with a question asked there. */
export const PHONE_SAID = "The person is on the phone, where the assistant is the whole application: no page opens there. Do not use open_page, give no button, and never send the person to a page. Answer whole in the chat, and use hand_over for the photo of a paper, the picture of an order or a report's Excel file. What cannot be done from the chat is done on the computer: say so in one sentence.";

/** What the app answers by itself while the assistant cannot: from its own reads, asked of no model. */
export const PHONE_READY = [
  { id: "today", ask: "إنتاج آخر يوم كام؟" },
  { id: "late", ask: "إيه الأوردرات المتأخرة؟" },
  { id: "report", ask: "هات إكسيل تقرير الإنتاج" },
] as const;
export type PhoneReady = (typeof PHONE_READY)[number]["id"];
export const isPhoneReady = (x: string): x is PhoneReady => PHONE_READY.some((r) => r.id === x);
