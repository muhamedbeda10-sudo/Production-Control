"use server";

import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import Anthropic from "@anthropic-ai/sdk";
import { prisma } from "@/lib/db";
import { requireOwner } from "@/lib/server/auth";
import { AI_CALLS_RANGE, AI_EFFORT_LABEL, AI_MODELS, aiModel, isAiEffort } from "@/lib/domain/ai";
import { apiKeyOf, getAiSettings } from "@/lib/server/ai/access";
import { testReader } from "@/lib/server/ai/reader";
import { apiErrorText } from "@/lib/server/ai/agent";
import { removeScheduler, setupScheduler, tickUrlFor } from "@/lib/server/scheduler";

// The AI assistant's settings — the owner's alone, like Users & Permissions:
// who may use the assistant, its model and how much of the month's spend —
// and the app's clock, set up here. The Claude
// API key is not kept here: it is the server's ANTHROPIC_API_KEY setting.

export interface AiActionResult {
  ok: boolean;
  error?: string;
  message?: string;
}

function done(message?: string): AiActionResult {
  revalidatePath("/admin/ai");
  // the AI button in everyone's bar follows the switch
  revalidatePath("/", "layout");
  return { ok: true, message };
}

/** Asks Claude to list its models — free, and proves the key works. */
async function checkKey(apiKey: string): Promise<{ ok: boolean; refused: boolean; text: string }> {
  try {
    await new Anthropic({ apiKey, maxRetries: 1, timeout: 20_000 }).models.list({ limit: 1 });
    return { ok: true, refused: false, text: "Claude accepted the key." };
  } catch (e) {
    return { ok: false, refused: e instanceof Anthropic.AuthenticationError || e instanceof Anthropic.PermissionDeniedError, text: apiErrorText(e) };
  }
}

/** The whole chain: the key with Claude, and the read-only database login. */
export async function testAi(): Promise<AiActionResult> {
  const g = await requireOwner();
  if (g.error) return { ok: false, error: g.error };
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
  return ok ? { ok: true, message: lines.join(" ") } : { ok: false, error: lines.join(" ") };
}

export async function setAiEnabled(fd: FormData): Promise<AiActionResult> {
  const g = await requireOwner();
  if (g.error) return { ok: false, error: g.error };
  const on = fd.get("on") === "true";
  await getAiSettings();
  await prisma.aiSettings.update({ where: { id: 1 }, data: { enabled: on, updatedBy: g.user!.name } });
  return done(on ? "The assistant is open to the people ticked below." : "The assistant is closed to everyone but you.");
}

/** The model and effort of the chat, for everyone. */
export async function setAiModel(fd: FormData): Promise<AiActionResult> {
  const g = await requireOwner();
  if (g.error) return { ok: false, error: g.error };
  const id = String(fd.get("model") ?? "");
  const effort = fd.get("effort");
  if (!AI_MODELS.some((m) => m.id === id)) return { ok: false, error: "Unknown model." };
  if (!isAiEffort(effort)) return { ok: false, error: "Unknown effort." };
  await getAiSettings();
  await prisma.aiSettings.update({ where: { id: 1 }, data: { chatModel: id, chatEffort: effort, updatedBy: g.user!.name } });
  return done(`Chat, for everyone: ${aiModel(id).label}, ${AI_EFFORT_LABEL[effort]} effort.`);
}

function usdOf(v: FormDataEntryValue | null): number | null {
  const s = String(v ?? "").trim();
  if (s === "") return 0;
  const n = Number(s);
  return Number.isFinite(n) && n >= 0 && n <= 100_000 ? Math.round(n * 100) / 100 : null;
}

/** The plant's caps — a day and a month, in dollars (0 = none) — and the
 *  model calls one question may take. */
export async function setAiLimits(fd: FormData): Promise<AiActionResult> {
  const g = await requireOwner();
  if (g.error) return { ok: false, error: g.error };
  const monthly = usdOf(fd.get("monthlyUsd"));
  const daily = usdOf(fd.get("dailyUsd"));
  const calls = Number(fd.get("maxCalls"));
  if (monthly === null || daily === null) return { ok: false, error: "Enter amounts in dollars (empty = no cap)." };
  if (monthly > 0 && daily > monthly) return { ok: false, error: "The daily cap cannot be more than the monthly one." };
  if (!Number.isInteger(calls) || calls < AI_CALLS_RANGE.min || calls > AI_CALLS_RANGE.max) {
    return { ok: false, error: `Steps per question: a whole number from ${AI_CALLS_RANGE.min} to ${AI_CALLS_RANGE.max}.` };
  }
  await getAiSettings();
  await prisma.aiSettings.update({ where: { id: 1 }, data: { monthlyUsd: monthly, dailyUsd: daily, maxCalls: calls, updatedBy: g.user!.name } });
  return done("Limits saved.");
}

/** One person's access and allowances — a month's and a day's. */
export async function setAiUserAccess(fd: FormData): Promise<AiActionResult> {
  const g = await requireOwner();
  if (g.error) return { ok: false, error: g.error };
  const userId = Number(fd.get("userId"));
  if (!Number.isInteger(userId)) return { ok: false, error: "Invalid user." };
  const target = await prisma.user.findUnique({ where: { id: userId }, select: { isOwner: true } });
  if (!target) return { ok: false, error: "User not found." };
  if (target.isOwner) return { ok: false, error: "The owner always has the assistant." };
  const enabled = fd.get("enabled") === "true";
  const usd = usdOf(fd.get("usd"));
  const dayUsd = usdOf(fd.get("dayUsd"));
  if (usd === null || dayUsd === null) return { ok: false, error: "Enter amounts in dollars (empty = no cap of their own)." };
  if (usd > 0 && dayUsd > usd) return { ok: false, error: "The daily cap cannot be more than the monthly one." };
  await prisma.aiAccess.upsert({
    where: { userId },
    create: { userId, enabled, monthlyUsd: usd, dailyUsd: dayUsd },
    update: { enabled, monthlyUsd: usd, dailyUsd: dayUsd },
  });
  return done();
}

/** Set the app's clock up in the database (Supabase pg_cron + pg_net, the
 *  secret in Vault) — or again, with a new secret. */
export async function setupAppClock(): Promise<AiActionResult> {
  const g = await requireOwner();
  if (g.error) return { ok: false, error: g.error };
  const h = await headers();
  const url = tickUrlFor(h.get("x-forwarded-host") ?? h.get("host"), h.get("x-forwarded-proto"));
  if (!url) return { ok: false, error: "The app's https address could not be worked out — open the settings from the live site (https) and try again." };
  await getAiSettings();
  const r = await setupScheduler(url);
  if (!r.ok) return { ok: false, error: `${r.error} — on Supabase, the two extensions can also be turned on by hand (Database → Extensions: pg_cron and pg_net); then try again.` };
  return done(`Set up: the database calls ${url} every minute through the day and every quarter hour in the small hours.`);
}

/** Take the clock away — it then ticks only while the app is open somewhere. */
export async function removeAppClock(): Promise<AiActionResult> {
  const g = await requireOwner();
  if (g.error) return { ok: false, error: g.error };
  await getAiSettings();
  const r = await removeScheduler();
  if (!r.ok) return { ok: false, error: r.error };
  return done("Removed — the clock now ticks only while the app is open somewhere.");
}
