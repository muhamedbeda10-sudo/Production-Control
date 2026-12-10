import { z } from "zod";
import { AI_CALLS_RANGE, AI_CHAT_KEEP_MAX_DAYS, AI_MODELS, chatKeepDaysOf, isAiEffort, type AiEffort } from "@/lib/domain/ai";
import { formTick, id } from "./common";

// Admin → AI assistant (app/admin/ai/actions.ts): the switch, the model, the plant's caps, how long chats are kept and
// one person's access.

/** Dollars typed: empty = 0 (no cap), else 0 to 100 000, to the cent; `message` when it is not one. */
const usd = (message: string) => z.preprocess((v) => {
  const s = String(v ?? "").trim();
  if (s === "") return 0;
  const n = Number(s);
  return Number.isFinite(n) && n >= 0 && n <= 100_000 ? Math.round(n * 100) / 100 : null;
}, z.number({ error: message }));

const on = formTick("true");

export const setAiEnabledSchema = z.object({ on });

export const setAiModelSchema = z.object({
  model: z.custom<string>((v) => AI_MODELS.some((m) => m.id === v), { error: "Unknown model." }),
  effort: z.custom<AiEffort>(isAiEffort, { error: "Unknown effort." }),
});

const CALLS = `Steps per question: a whole number from ${AI_CALLS_RANGE.min} to ${AI_CALLS_RANGE.max}.`;
const CAP = "Enter amounts in dollars (empty = no cap).";
export const setAiLimitsSchema = z.object({
  monthlyUsd: usd(CAP),
  dailyUsd: usd(CAP),
  maxCalls: z.preprocess(Number, z.number({ error: CALLS }).int({ error: CALLS }).min(AI_CALLS_RANGE.min, { error: CALLS }).max(AI_CALLS_RANGE.max, { error: CALLS })),
});

export const setAiChatKeepSchema = z.object({
  days: z.preprocess(chatKeepDaysOf, z.number({ error: `Days: a whole number from 1 to ${AI_CHAT_KEEP_MAX_DAYS} (empty = keep every chat).` })),
});

const OWN_CAP = "Enter amounts in dollars (empty = no cap of their own).";
export const setAiUserAccessSchema = z.object({ userId: id("Invalid user."), enabled: on, usd: usd(OWN_CAP), dayUsd: usd(OWN_CAP) });
