import { z } from "zod";
import { WA_LIMITS } from "@/lib/domain/whatsapp";

// The relay of a linked WhatsApp (ADR 0064; Hermes on Beda's own number): one message a registered number sent, as the
// relay posts it to app/api/whatsapp/relay. The sender is judged by relaySender, a photo's type by its bytes.

/** The largest photo taken as base64: 3.5 MB of file (the Claude API's 5 MB of base64, lib/server/whatsapp/client.ts). */
export const RELAY_MAX_BASE64 = 5 * 1024 * 1024;

export const relayMessageSchema = z.object({
  messageId: z.string().trim().min(1).max(200),
  from: z.string().trim().min(1).max(80),
  text: z.string().max(WA_LIMITS.text).optional().default(""),
  timestamp: z.union([z.number(), z.string()]).optional(),
  type: z.string().max(40).optional(),
  media: z.array(z.object({
    mimeType: z.string().max(100).optional().default(""),
    filename: z.string().max(300).optional(),
    dataBase64: z.string().max(RELAY_MAX_BASE64 + 4).optional(),
  })).max(10).optional().default([]),
  quotedMessageId: z.string().max(200).optional(),
});

export type RelayMessage = z.infer<typeof relayMessageSchema>;
