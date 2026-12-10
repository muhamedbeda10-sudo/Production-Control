"use server";

import { revalidatePath } from "next/cache";
import Anthropic from "@anthropic-ai/sdk";
import { prisma } from "@/lib/db";
import { action } from "@/lib/server/action";
import { UserError } from "@/lib/server/errors";
import { AI_EFFORT_LABEL, aiModel } from "@/lib/domain/ai";
import { apiKeyOf, getAiSettings, saveAiAccess } from "@/lib/server/ai/access";
import { testReader } from "@/lib/server/ai/reader";
import { apiErrorText } from "@/lib/server/ai/agent";
import { noInput } from "@/lib/schemas/common";
import { setAiChatKeepSchema, setAiEnabledSchema, setAiLimitsSchema, setAiModelSchema, setAiUserAccessSchema } from "@/lib/schemas/aiAdmin";

// The AI assistant's settings — the owner's alone, like Users & Permissions:
// who may use the assistant, its model and how much of the month's spend.
// The Claude API key is not kept here: it is the server's ANTHROPIC_API_KEY setting.
// Each action answers the sentence to show (empty: none).

function done(message = ""): string {
  revalidatePath("/admin/ai");
  // the AI button in everyone's bar follows the switch
  revalidatePath("/", "layout");
  return message;
}

/** Asks Claude to list its models — free, and proves the key works. */
async function checkKey(apiKey: string): Promise<{ ok: boolean; text: string }> {
  try {
    await new Anthropic({ apiKey, maxRetries: 1, timeout: 20_000 }).models.list({ limit: 1 });
    return { ok: true, text: "Claude accepted the key." };
  } catch (e) {
    return { ok: false, text: apiErrorText(e) };
  }
}

/** The whole chain: the key with Claude, and the read-only database login. */
export const testAi = action(noInput, "owner", async () => {
  const key = apiKeyOf();
  const lines: string[] = [];
  let ok = true;
  if (!key) {
    ok = false;
    lines.push("No API key — set ANTHROPIC_API_KEY on the server and restart the app.");
  } else {
    const c = await checkKey(key);
    ok &&= c.ok;
    lines.push(c.text);
  }
  const db = await testReader();
  ok &&= db.ok;
  lines.push(db.text);
  if (!ok) throw new UserError(lines.join(" "), "error");
  return lines.join(" ");
}, "test the assistant");

export const setAiEnabled = action(setAiEnabledSchema, "owner", async ({ on }, { user }) => {
  await getAiSettings();
  await prisma.aiSettings.update({ where: { id: 1 }, data: { enabled: on, updatedBy: user.name } });
  return done(on ? "The assistant is open to the people ticked below." : "The assistant is closed to everyone but you.");
}, "switch the assistant");

/** The model and effort of the chat, for everyone. */
export const setAiModel = action(setAiModelSchema, "owner", async ({ model, effort }, { user }) => {
  await getAiSettings();
  await prisma.aiSettings.update({ where: { id: 1 }, data: { chatModel: model, chatEffort: effort, updatedBy: user.name } });
  return done(`Chat, for everyone: ${aiModel(model).label}, ${AI_EFFORT_LABEL[effort]} effort.`);
}, "save the model");

/** The plant's caps — a day and a month, in dollars (0 = none) — and the
 *  model calls one question may take. */
export const setAiLimits = action(setAiLimitsSchema, "owner", async ({ monthlyUsd, dailyUsd, maxCalls }, { user }) => {
  if (monthlyUsd > 0 && dailyUsd > monthlyUsd) throw new UserError("The daily cap cannot be more than the monthly one.", "invalid", { dailyUsd: "More than the monthly cap." });
  await getAiSettings();
  await prisma.aiSettings.update({ where: { id: 1 }, data: { monthlyUsd, dailyUsd, maxCalls, updatedBy: user.name } });
  return done("Limits saved.");
}, "save the limits");

/** How long a chat is kept after it was last used: empty or 0 keeps every chat (the default); a number of days
 *  lets the app's clock delete the chats untouched that long, pinned ones kept (lib/server/clock.ts). */
export const setAiChatKeep = action(setAiChatKeepSchema, "owner", async ({ days }, { user }) => {
  await getAiSettings();
  await prisma.aiSettings.update({ where: { id: 1 }, data: { chatKeepDays: days, updatedBy: user.name } });
  return done(days === 0 ? "Every chat is kept until its owner deletes it." : `A chat unused for ${days} day${days === 1 ? "" : "s"} is deleted (pinned chats are kept).`);
}, "save how long chats are kept");

/** One person's access and allowances — a month's and a day's. */
export const setAiUserAccess = action(setAiUserAccessSchema, "owner", async ({ userId, enabled, usd, dayUsd }) => {
  const target = await prisma.user.findUnique({ where: { id: userId }, select: { isOwner: true } });
  if (!target) throw new UserError("User not found.");
  if (target.isOwner) throw new UserError("The owner always has the assistant.");
  if (usd > 0 && dayUsd > usd) throw new UserError("The daily cap cannot be more than the monthly one.", "invalid", { dayUsd: "More than the monthly cap." });
  await saveAiAccess(userId, { enabled, monthlyUsd: usd, dailyUsd: dayUsd });
  return done();
}, "save their access");
