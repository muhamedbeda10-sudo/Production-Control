import "server-only";
import type { AiAccess, AiCheck, AiSettings, User } from "@prisma/client";
import { prisma } from "@/lib/db";
import {
  deleteAiCheck, feedbackToRule, saveAiHeadTools, removeAutomationClock, runAiCheck, saveAiCheck, setAiCheckActive, setAiEnabled, setAiLimits, setAiModel, setAiPause, setAiUserAccess,
  setAiUserRights, setAutomationHours, setFeedbackDone, setupAutomationClock, type AiActionResult,
} from "@/app/admin/ai/actions";
import { setPlaybookRuleActive } from "@/app/ai/playbook/actions";
import { daySpend, getAiSettings, hasApiKey, monthSpend, todayStart } from "@/lib/server/ai/access";
import { checkPlaybookInput } from "@/lib/server/ai/playbook";
import { schedulerStatus } from "@/lib/server/automations/scheduler";
import { AI_CALLS_RANGE, AI_EFFORTS, AI_EFFORT_LABEL, AI_MODELS, aiModel, isAiEffort, monthStart } from "@/lib/domain/ai";
import { checkWindow, describeWindow } from "@/lib/domain/automations";
import { AI_HEAD_TOOL, AI_HEAD_TOOLS, parseAiHeadTools, validateAiHeadTools, type AiHeadTool } from "@/lib/domain/aiHeadTools";
import { getSettings } from "@/lib/server/data";
import { AI_PERM_KEYS, parsePerms, permDef } from "@/lib/domain/permissions";
import { AI_CHECK_LIMITS, checkAiCheck } from "@/lib/domain/aiLearn";
import { PLAYBOOK_BODY_MAX, PLAYBOOK_TITLE_MAX, PLAYBOOK_TOPICS, PLAYBOOK_TOPIC_LABEL, isPlaybookTopic } from "@/lib/domain/aiPlaybook";
import type { AiChange } from "@/lib/domain/aiActions";
import type { ObjectSchema } from "@/lib/domain/aiInput";
import { answerOf, formOf, type ReadTool, type WriteTool } from "./types";
import { accountOr } from "./users";

// The assistant's own settings for the assistant — AI assistant settings
// (Admin → AI), the owner's alone as the page is: whether it is open to the
// people ticked, the automations' model, the plant's caps, the owner's
// brakes, when automations run, each person's access, allowances and AI
// rights, the automations' scheduler, and the Quality tab (the notes people
// left on answers and the quality checks). Through the page's own actions
// as the owner; each setting is undone by putting its old value back.
//
// The Claude API key never goes through the assistant: it is a secret, so it
// is neither read nor tested here — it lives in the server's
// ANTHROPIC_API_KEY setting, and its test stays on the page. Turning the assistant off for the
// team leaves the owner's own chat as it is (the owner always has it), but a
// plant cap at or under what is already spent would stop every question at
// once, the owner's included, so the tool refuses it. Pausing the
// assistant's changes is the one switch it cannot take back — while paused
// nothing it prepares runs, its undo included — so it waits for the owner's
// click, and only the page turns changes back on.

const OWNER_ONLY = "Only the owner manages the AI assistant's settings.";
const PAGE = "Admin → AI";

const usd = (n: number) => (n > 0 ? `$${Math.round(n * 100) / 100}` : "no cap");
const cents = (n: number) => Math.round(n * 100) / 100;
const clip = (s: string | null | undefined, n: number) => (!s ? s ?? null : s.length > n ? `${s.slice(0, n - 1)}…` : s);
const rightLabel = (k: string) => permDef(k)?.label ?? k;
/** A right the owner ticks for themselves (the morning review) — every other one they hold already. */
const ownerTicks = (k: string) => !!(permDef(k)?.notify || permDef(k)?.optIn);

// ------------------------------------------------------------------ read

export const getAiSettingsTool: ReadTool<Record<string, never>> = {
  kind: "read",
  name: "get_ai_settings",
  title: "Reading the AI assistant's settings",
  ownerOnly: true,
  // people's spend, rights and notes: for the owner in a live chat, never an unattended run
  liveOnly: true,
  description:
    "The owner's AI assistant settings (Admin → AI): the coloured tiles the assistant's window shows in the middle of its head, in order (headTools), whether a Claude API key is set (never the key or any part of it), whether the assistant is open to the people ticked, the chat's model and effort, the model of a chat that carries an attached file (fileModel) and the automations' model and effort, the plant's monthly and daily caps and the steps one question may take, what was spent this month, today and last month, the owner's switches (changes, automations, morning review, daily planning loop), when automations run, the scheduler, every person's access, allowances, spend and AI rights (with the catalogue of AI rights), and the Quality tab: the latest notes people left on answers and the quality checks with their last result.",
  schema: { type: "object", properties: {}, additionalProperties: false },
  async run(_i, ctx) {
    if (!ctx.user.isOwner) return { ok: false, text: OWNER_ONLY };
    const now = ctx.now;
    const from = monthStart(now);
    const today = todayStart(now);
    const lastFrom = monthStart(new Date(from.getTime() - 86_400_000));
    const [s, users, byUser, byUserToday, plant, plantToday, lastMonth, clock, feedback, openCount, checks] = await Promise.all([
      getAiSettings(),
      prisma.user.findMany({ orderBy: [{ isOwner: "desc" }, { active: "desc" }, { name: "asc" }], select: { id: true, name: true, email: true, isOwner: true, active: true, perms: true, aiAccess: true } }),
      prisma.aiUsage.groupBy({ by: ["userId"], where: { at: { gte: from } }, _sum: { costUsd: true } }),
      prisma.aiUsage.groupBy({ by: ["userId"], where: { at: { gte: today } }, _sum: { costUsd: true } }),
      prisma.aiUsage.aggregate({ where: { at: { gte: from } }, _sum: { costUsd: true }, _count: { _all: true } }),
      prisma.aiUsage.aggregate({ where: { at: { gte: today } }, _sum: { costUsd: true }, _count: { _all: true } }),
      prisma.aiUsage.aggregate({ where: { at: { gte: lastFrom, lt: from } }, _sum: { costUsd: true } }),
      schedulerStatus(),
      prisma.aiFeedback.findMany({ orderBy: [{ status: "desc" }, { id: "desc" }], take: 30, include: { user: { select: { name: true } } } }),
      prisma.aiFeedback.count({ where: { status: "new", rating: "down" } }),
      prisma.aiCheck.findMany({ orderBy: { id: "asc" } }),
    ]);
    const month = new Map(byUser.map((u) => [u.userId, u._sum.costUsd ?? 0]));
    const day = new Map(byUserToday.map((u) => [u.userId, u._sum.costUsd ?? 0]));
    const st = stateOf(s, parseAiHeadTools((await getSettings()).aiHeadTools));
    return {
      ok: true,
      text: JSON.stringify({
        apiKey: hasApiKey() ? "set (the server's ANTHROPIC_API_KEY; never read here)" : "none — the owner sets ANTHROPIC_API_KEY on the server",
        settings: {
          ...st,
          chatModel: `${st.chatModel} (${aiModel(st.chatModel).label})`,
          fileModel: `${st.fileModel} (${aiModel(st.fileModel).label})`,
          automationModel: `${st.automationModel} (${aiModel(st.automationModel).label})`,
          automationHours: describeWindow({ from: st.hoursFrom, to: st.hoursTo, weekdays: st.weekdays }),
          updatedBy: s.updatedBy,
        },
        models: AI_MODELS.map((m) => ({ id: m.id, label: m.label, note: m.note })),
        efforts: AI_EFFORTS,
        maxCallsRange: AI_CALLS_RANGE,
        spend: {
          month: cents(plant._sum.costUsd ?? 0), monthQuestions: plant._count._all,
          today: cents(plantToday._sum.costUsd ?? 0), todayQuestions: plantToday._count._all,
          lastMonth: cents(lastMonth._sum.costUsd ?? 0),
        },
        scheduler: { setUp: clock.scheduled, outdated: clock.outdated, lastTickAt: clock.lastTickAt, lastRuns: clock.lastJobRuns, error: clock.error },
        people: users.map((u) => ({
          name: u.name, email: u.email, owner: u.isOwner, active: u.active,
          assistant: u.isOwner ? "always (the owner)" : u.aiAccess?.enabled ? "on" : "off",
          ...(u.isOwner ? {} : { monthlyUsd: u.aiAccess?.monthlyUsd ?? 0, dailyUsd: u.aiAccess?.dailyUsd ?? 0 }),
          spentMonth: cents(month.get(u.id) ?? 0), spentToday: cents(day.get(u.id) ?? 0),
          aiRights: u.isOwner ? `every right (the owner's), plus: ${rightsOf(u).join(", ") || "none"}` : rightsOf(u),
        })),
        aiRights: AI_PERM_KEYS.map((k) => ({ key: k, label: rightLabel(k), ...(ownerTicks(k) ? { ownerMayTick: true } : {}) })),
        quality: {
          openThumbsDown: openCount,
          notes: feedback.map((f) => ({
            id: f.id, at: f.createdAt.toISOString(), who: f.user?.name ?? "(deleted account)", rating: f.rating, note: f.note,
            question: clip(f.question, 300), answer: clip(f.answer, 300), dealtWith: f.status === "done",
          })),
          checks: checks.map((c) => ({
            id: c.id, question: c.question, expect: c.expect, referenceSql: c.referenceSql, active: c.active,
            lastRunAt: c.lastRunAt?.toISOString() ?? null, lastPass: c.lastPass, lastWhy: c.lastWhy, lastCostUsd: c.lastCostUsd,
          })),
          maxChecks: AI_CHECK_LIMITS.count,
        },
      }),
    };
  },
};

// ------------------------------------------------------------------ settings

/** The settings this tool changes, as the page shows them. */
interface SettingsState {
  enabled: boolean;
  chatModel: string;
  chatEffort: string;
  fileModel: string;
  automationModel: string;
  automationEffort: string;
  monthlyCapUsd: number;
  dailyCapUsd: number;
  maxCalls: number;
  changesPaused: boolean;
  automationsPaused: boolean;
  reviewPaused: boolean;
  loopPaused: boolean;
  hoursFrom: string | null;
  hoursTo: string | null;
  weekdays: number[];
  reviewAt: string;
  planAt: string;
  checkAt: string;
  guardAt: string;
  /** The tiles the assistant's head shows, in order (lib/domain/aiHeadTools). */
  headTools: AiHeadTool[];
}
type SettingsInput = Partial<SettingsState>;
type Key = keyof SettingsState;

function stateOf(s: AiSettings, headTools: AiHeadTool[]): SettingsState {
  return {
    enabled: s.enabled,
    chatModel: s.chatModel,
    chatEffort: s.chatEffort,
    fileModel: s.fileModel,
    automationModel: s.autoModel,
    automationEffort: s.autoEffort,
    monthlyCapUsd: s.monthlyUsd,
    dailyCapUsd: s.dailyUsd,
    maxCalls: s.maxCalls,
    changesPaused: s.actionsPaused,
    automationsPaused: s.automationsPaused,
    reviewPaused: s.reviewPaused,
    loopPaused: s.loopPaused,
    hoursFrom: s.autoFrom,
    hoursTo: s.autoTo,
    weekdays: [...s.autoWeekdays].sort((a, b) => a - b),
    reviewAt: s.reviewAt,
    planAt: s.planAt,
    checkAt: s.checkAt,
    guardAt: s.guardAt,
    headTools,
  };
}
/** The settings as kept now: the assistant's own row, and the head's tiles off the plant's. */
async function readState(): Promise<SettingsState> {
  const [s, plant] = await Promise.all([getAiSettings(), getSettings()]);
  return stateOf(s, parseAiHeadTools(plant.aiHeadTools));
}

const onOff = (b: boolean) => (b ? "off" : "on");
const SETTING_TEXT: Record<Key, [string, (v: never, s: SettingsState) => string]> = {
  enabled: ["Open to the people ticked", (v: boolean) => (v ? "open" : "closed (the owner only)")],
  chatModel: ["Chat's model, for everyone", (v: string) => aiModel(v).label],
  chatEffort: ["Chat's effort, for everyone", (v: string) => (isAiEffort(v) ? AI_EFFORT_LABEL[v] : v)],
  fileModel: ["Photos & files' model", (v: string) => aiModel(v).label],
  automationModel: ["Automations' model", (v: string) => aiModel(v).label],
  automationEffort: ["Automations' effort", (v: string) => (isAiEffort(v) ? AI_EFFORT_LABEL[v] : v)],
  monthlyCapUsd: ["Plant's monthly cap", (v: number) => usd(v)],
  dailyCapUsd: ["Plant's daily cap", (v: number) => usd(v)],
  maxCalls: ["Steps per question", (v: number) => String(v)],
  changesPaused: ["Changes by the assistant", (v: boolean) => (v ? "paused" : "on")],
  automationsPaused: ["Automations", onOff],
  reviewPaused: ["Morning review", onOff],
  loopPaused: ["Daily planning loop", onOff],
  hoursFrom: ["Automation hours", (_v: unknown, s: SettingsState) => describeWindow({ from: s.hoursFrom, to: s.hoursTo, weekdays: s.weekdays })],
  hoursTo: ["Automation hours", (_v: unknown, s: SettingsState) => describeWindow({ from: s.hoursFrom, to: s.hoursTo, weekdays: s.weekdays })],
  weekdays: ["Automation hours", (_v: unknown, s: SettingsState) => describeWindow({ from: s.hoursFrom, to: s.hoursTo, weekdays: s.weekdays })],
  reviewAt: ["Morning review time", (v: string) => v],
  planAt: ["Planning loop: plan time", (v: string) => v],
  checkAt: ["Planning loop: midday check time", (v: string) => v],
  guardAt: ["Planning loop: data guard time", (v: string) => v],
  headTools: ["Tools on its head", (v: AiHeadTool[]) => v.map((id) => AI_HEAD_TOOL[id].label).join(", ")],
};
const KEYS = Object.keys(SETTING_TEXT) as Key[];
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** The page's actions, each with the settings it saves — run in this order. */
const GROUPS: { keys: Key[]; run: (s: SettingsState) => Promise<AiActionResult> }[] = [
  { keys: ["monthlyCapUsd", "dailyCapUsd", "maxCalls"], run: (s) => setAiLimits(formOf({ monthlyUsd: s.monthlyCapUsd, dailyUsd: s.dailyCapUsd, maxCalls: s.maxCalls })) },
  { keys: ["chatModel", "chatEffort"], run: (s) => setAiModel(formOf({ for: "chat", model: s.chatModel, effort: s.chatEffort })) },
  { keys: ["fileModel"], run: (s) => setAiModel(formOf({ for: "files", model: s.fileModel })) },
  { keys: ["automationModel", "automationEffort"], run: (s) => setAiModel(formOf({ model: s.automationModel, effort: s.automationEffort })) },
  { keys: ["enabled"], run: (s) => setAiEnabled(formOf({ on: s.enabled })) },
  { keys: ["headTools"], run: (s) => saveAiHeadTools(formOf({ tools: s.headTools.join(",") })) },
  {
    keys: ["hoursFrom", "hoursTo", "weekdays", "reviewAt", "planAt", "checkAt", "guardAt"],
    run: (s) =>
      setAutomationHours(formOf({ allDay: !s.hoursFrom, from: s.hoursFrom, to: s.hoursTo, weekdays: s.weekdays.join(","), reviewAt: s.reviewAt, planAt: s.planAt, checkAt: s.checkAt, guardAt: s.guardAt })),
  },
];
const PAUSES: [Key, string][] = [["changesPaused", "actions"], ["automationsPaused", "automations"], ["reviewPaused", "review"], ["loopPaused", "loop"]];

interface SettingsPlan {
  prev: SettingsState;
  next: SettingsState;
  changed: Key[];
  changes: AiChange[];
}

async function planSettings(i: SettingsInput, now: Date): Promise<SettingsPlan | { error: string }> {
  const prev = await readState();
  const next: SettingsState = { ...prev };
  for (const k of KEYS) if (i[k] !== undefined) (next as unknown as Record<string, unknown>)[k] = i[k];
  next.monthlyCapUsd = cents(next.monthlyCapUsd);
  next.dailyCapUsd = cents(next.dailyCapUsd);
  next.weekdays = [...new Set(next.weekdays)].sort((a, b) => a - b);
  const changed = KEYS.filter((k) => !same(prev[k], next[k]));
  if (changed.length === 0) return { error: "The AI settings read so already." };

  // the page's own rules, so nothing half-saves
  if (next.monthlyCapUsd > 0 && next.dailyCapUsd > next.monthlyCapUsd) return { error: "The daily cap cannot be more than the monthly one." };
  const w = checkWindow({ from: next.hoursFrom, to: next.hoursTo, weekdays: next.weekdays });
  if (!w.ok) return { error: w.error };
  const tools = validateAiHeadTools(next.headTools);
  if ("error" in tools) return { error: tools.error };
  // a cap already reached stops every question at once — this chat's too
  if (changed.includes("monthlyCapUsd") && next.monthlyCapUsd > 0) {
    const spent = await monthSpend(undefined, now);
    if (spent >= next.monthlyCapUsd) return { error: `The plant has spent ${usd(spent)} this month already — a monthly cap of ${usd(next.monthlyCapUsd)} would stop the assistant for everyone at once, the owner and this chat included. Set it on ${PAGE} if that is meant.` };
  }
  if (changed.includes("dailyCapUsd") && next.dailyCapUsd > 0) {
    const spent = await daySpend(undefined, now);
    if (spent >= next.dailyCapUsd) return { error: `The plant has spent ${usd(spent)} today already — a daily cap of ${usd(next.dailyCapUsd)} would stop the assistant for everyone at once, the owner and this chat included. Set it on ${PAGE} if that is meant.` };
  }

  const seen = new Set<string>();
  const changes: AiChange[] = [];
  for (const k of changed) {
    const [label, text] = SETTING_TEXT[k];
    if (seen.has(label)) continue;
    seen.add(label);
    changes.push({ label, before: text(prev[k] as never, prev), after: text(next[k] as never, next) });
  }
  return { prev, next, changed, changes };
}

const SETTINGS_PROPS: ObjectSchema["properties"] = {
  enabled: { type: "boolean", description: "Open the assistant to the people ticked for it (true) or close it to everyone but the owner (false). The owner always keeps it." },
  chatModel: { type: "string", enum: AI_MODELS.map((m) => m.id), description: "The chat's model, the same for everyone (nobody picks one beside the box)." },
  chatEffort: { type: "string", enum: [...AI_EFFORTS], description: "How hard the chat's model thinks, for everyone." },
  fileModel: { type: "string", enum: AI_MODELS.map((m) => m.id), description: "The model of a chat that carries a photo, a PDF or a sheet someone attached — the question it came with and the ones after it while the file is kept, at the chat's effort." },
  automationModel: { type: "string", enum: AI_MODELS.map((m) => m.id), description: "The model of the automations and the morning review." },
  automationEffort: { type: "string", enum: [...AI_EFFORTS], description: "How hard that model thinks." },
  monthlyCapUsd: { type: "number", minimum: 0, maximum: 100000, description: "The plant's spend cap for a calendar month, US dollars (0 = none)." },
  dailyCapUsd: { type: "number", minimum: 0, maximum: 100000, description: "The plant's cap for a factory day, US dollars (0 = none); never more than the monthly one." },
  maxCalls: { type: "integer", minimum: AI_CALLS_RANGE.min, maximum: AI_CALLS_RANGE.max, description: "The model calls one question (or one automation run) may take." },
  changesPaused: { type: "boolean", description: "true pauses every change by the assistant — it then only reads and advises. Only pausing is possible here, on its own in the call: changes come back on from Admin → AI." },
  automationsPaused: { type: "boolean", description: "true: no automation fires (they stay saved); false: they run again." },
  reviewPaused: { type: "boolean", description: "true: the morning review is off." },
  loopPaused: { type: "boolean", description: "true: the daily planning loop (the morning plan, the midday check, the night's data guard) is off; false: on." },
  hoursFrom: { type: ["string", "null"], format: "time", description: "Automations may start from this time (HH:MM, Cairo) — give hoursTo with it; both null = all day." },
  hoursTo: { type: ["string", "null"], format: "time", description: "…until this time (HH:MM; over midnight when earlier than hoursFrom)." },
  weekdays: { type: "array", minItems: 1, maxItems: 7, items: { type: "integer", minimum: 0, maximum: 6 }, description: "The days automations may run on: 0 = Sunday … 6 = Saturday." },
  reviewAt: { type: "string", format: "time", description: "When the morning review goes out (HH:MM)." },
  planAt: { type: "string", format: "time", description: "The planning loop's morning plan (HH:MM)." },
  checkAt: { type: "string", format: "time", description: "The planning loop's midday check (HH:MM)." },
  guardAt: { type: "string", format: "time", description: "The planning loop's night data guard (HH:MM)." },
  headTools: { type: "array", minItems: 1, maxItems: AI_HEAD_TOOLS.length, items: { type: "string", enum: [...AI_HEAD_TOOLS] }, description: `The coloured tiles in the middle of the assistant's window, for everyone: the ones shown, in order — the whole list each time (${AI_HEAD_TOOLS.map((id) => `${id} = ${AI_HEAD_TOOL[id].label}`).join(", ")}). A tile left out is hidden; "chats" must stay. Each person still sees only the tiles open to them.` },
};

export const setAiSettingsTool: WriteTool<SettingsInput> = {
  kind: "write",
  name: "set_ai_settings",
  title: "Change the AI assistant's settings",
  ownerOnly: true,
  liveOnly: true,
  description:
    "Change the owner's AI assistant settings (Admin → AI): open or close the assistant to the people ticked, which coloured tiles the assistant's window shows in the middle of its head and in what order (headTools — the whole list, Chats always in it), the chat's model and effort (the same for everyone — nobody picks one beside the box), the model of a chat that carries an attached photo, PDF or sheet (fileModel), the automations' model and effort, the plant's monthly and daily caps and the steps per question, the switches (automations, morning review, daily planning loop — and pausing the assistant's own changes), when automations run (hours and weekdays) and the times of the morning review and the planning loop. Only the fields given change; read them with get_ai_settings first. Refuses a plant cap at or under what is already spent (it would stop every question at once). Pausing changes waits for the owner's approval and cannot be undone here — they come back on only from Admin → AI. The API key is never changed here.",
  area: "users",
  risk: (i) => (i.changesPaused === true ? "destructive" : "high"),
  schema: { type: "object", properties: SETTINGS_PROPS, additionalProperties: false },
  parse(r) {
    const i = r as SettingsInput;
    const given = KEYS.filter((k) => i[k] !== undefined);
    if (given.length === 0) return "Say which setting changes.";
    if (i.changesPaused !== undefined && given.length > 1) return "Pause the assistant's changes in a call of its own.";
    if (i.changesPaused === false) return `The assistant cannot turn its own changes back on — the owner does it on ${PAGE}.`;
    if ((i.hoursFrom === undefined) !== (i.hoursTo === undefined)) return "Give hoursFrom and hoursTo together (both null = all day).";
    return i;
  },
  async describe(i, ctx) {
    if (!ctx.user.isOwner) return { error: OWNER_ONLY };
    const p = await planSettings(i, ctx.now);
    if ("error" in p) return p;
    const pause = i.changesPaused === true;
    return {
      title: pause ? "Pause the assistant's changes" : "AI assistant settings",
      summary: pause
        ? `Pause every change by the assistant — from then on it only reads and advises, nothing it prepares can run, and this cannot be undone from the chat: changes come back on from ${PAGE}.`
        : `Change the AI assistant's settings: ${p.changes.map((c) => `${c.label} ${c.before} → ${c.after}`).join("; ")}.`,
      changes: p.changes,
      snapshot: p.prev,
    };
  },
  async execute(i, ctx) {
    const p = await planSettings(i, ctx.now);
    if ("error" in p) return { ok: false, error: p.error };
    const runs: (() => Promise<AiActionResult>)[] = [];
    for (const g of GROUPS) if (g.keys.some((k) => p.changed.includes(k))) runs.push(() => g.run(p.next));
    for (const [k, what] of PAUSES) if (p.changed.includes(k)) runs.push(() => setAiPause(formOf({ what, paused: p.next[k] as boolean })));
    const said: string[] = [];
    for (const [n, run] of runs.entries()) {
      const r = await answerOf(run);
      if (!r.ok) return { ok: false, error: `${n ? `${said.join(" ")} Then the page refused the rest: ` : ""}${r.error ?? "The page refused it."}` };
      said.push((r as AiActionResult).message ?? "Saved.");
    }
    if (i.changesPaused) return { ok: true, message: `${said.join(" ")} Turn them back on from ${PAGE}.` };
    const back: Record<string, unknown> = {};
    for (const k of p.changed) back[k] = p.prev[k];
    // the hours go back as a pair
    if ("hoursFrom" in back || "hoursTo" in back) Object.assign(back, { hoursFrom: p.prev.hoursFrom, hoursTo: p.prev.hoursTo });
    return { ok: true, message: said.join(" "), undo: { tool: "set_ai_settings", input: back } };
  },
};

// ------------------------------------------------------------------ a person's access

interface UserAccessInput {
  user: string;
  enabled?: boolean;
  monthlyUsd?: number;
  dailyUsd?: number;
  grantRights?: string[];
  revokeRights?: string[];
}

type Person = User & { aiAccess: AiAccess | null };
interface AccessState {
  enabled: boolean;
  monthlyUsd: number;
  dailyUsd: number;
}


/** The AI rights stored on an account — the owner's: only the ones they tick. */
function rightsOf(u: { perms: string; isOwner: boolean }): string[] {
  const held = parsePerms(u.perms);
  return AI_PERM_KEYS.filter((k) => held.has(k) && (!u.isOwner || ownerTicks(k)));
}

const accessOf = (u: Person): AccessState => ({ enabled: !!u.aiAccess?.enabled, monthlyUsd: u.aiAccess?.monthlyUsd ?? 0, dailyUsd: u.aiAccess?.dailyUsd ?? 0 });
const accessText = (a: AccessState) => (a.enabled ? "on" : "off");

interface AccessPlan {
  target: Person;
  access: { prev: AccessState; next: AccessState } | null;
  rights: { prev: string[]; next: string[] } | null;
  changes: AiChange[];
}

function planUserAccess(target: Person, i: UserAccessInput): AccessPlan | { error: string } {
  const accessAsked = i.enabled !== undefined || i.monthlyUsd !== undefined || i.dailyUsd !== undefined;
  const rightsAsked = !!(i.grantRights?.length || i.revokeRights?.length);
  const name = target.name;
  const changes: AiChange[] = [];
  let access: AccessPlan["access"] = null;
  if (accessAsked) {
    if (target.isOwner) return { error: "The owner always has the assistant, with no allowance of their own." };
    const prev = accessOf(target);
    const next = { enabled: i.enabled ?? prev.enabled, monthlyUsd: cents(i.monthlyUsd ?? prev.monthlyUsd), dailyUsd: cents(i.dailyUsd ?? prev.dailyUsd) };
    if (next.monthlyUsd > 0 && next.dailyUsd > next.monthlyUsd) return { error: "The daily cap cannot be more than the monthly one." };
    if (prev.enabled !== next.enabled) changes.push({ label: `${name} — AI assistant`, before: accessText(prev), after: accessText(next) });
    if (prev.monthlyUsd !== next.monthlyUsd) changes.push({ label: `${name} — monthly allowance`, before: usd(prev.monthlyUsd), after: usd(next.monthlyUsd) });
    if (prev.dailyUsd !== next.dailyUsd) changes.push({ label: `${name} — daily allowance`, before: usd(prev.dailyUsd), after: usd(next.dailyUsd) });
    if (changes.length) access = { prev, next };
  }
  let rights: AccessPlan["rights"] = null;
  if (rightsAsked) {
    if (target.isOwner) {
      const held = [...(i.grantRights ?? []), ...(i.revokeRights ?? [])].find((k) => !ownerTicks(k));
      if (held) return { error: `The owner holds "${rightLabel(held)}" always — only ${AI_PERM_KEYS.filter(ownerTicks).map(rightLabel).join(", ")} is theirs to tick.` };
    }
    const prev = rightsOf(target);
    const set = new Set(prev);
    for (const k of i.grantRights ?? []) set.add(k);
    for (const k of i.revokeRights ?? []) set.delete(k);
    const next = AI_PERM_KEYS.filter((k) => set.has(k));
    const before = changes.length;
    for (const k of next) if (!prev.includes(k)) changes.push({ label: `${name} — ${rightLabel(k)}`, before: "no", after: "yes" });
    for (const k of prev) if (!next.includes(k)) changes.push({ label: `${name} — ${rightLabel(k)}`, before: "yes", after: "no" });
    if (changes.length > before) rights = { prev, next };
  }
  if (changes.length === 0) return { error: `${name}'s assistant reads so already.` };
  return { target, access, rights, changes };
}

const AI_KEYS = { type: "array", minItems: 1, maxItems: AI_PERM_KEYS.length, items: { type: "string", enum: [...AI_PERM_KEYS] } } as const;
const ALLOWANCE = { type: "number", minimum: 0, maximum: 100000 } as const;

export const setAiUserAccessTool: WriteTool<UserAccessInput> = {
  kind: "write",
  name: "set_ai_user_access",
  title: "Change a person's assistant",
  ownerOnly: true,
  liveOnly: true,
  description:
    "Change one person's assistant on Admin → AI: open or close it to them, their own monthly and daily allowance in dollars (0 = none of their own; the plant's caps still hold), and the AI rights — what the assistant may do for them (each change still needs their own permission for it). The rights named \"AI kept off — …\" (ai.off.<key>) are the other way round: ticked, the assistant may NOT use that one of the person's own permissions for them, right by right — grant one to keep the assistant off it, revoke it to let the assistant use it again. Only what is given changes; read the people and the rights catalogue with get_ai_settings first. The owner always has the assistant and every right; only their morning review is theirs to tick.",
  area: "users",
  risk: "high",
  schema: {
    type: "object",
    properties: {
      user: { type: "string", minLength: 1, maxLength: 120, description: "The account's email, or its exact name." },
      enabled: { type: "boolean", description: "Open (true) or close (false) the assistant to them." },
      monthlyUsd: { ...ALLOWANCE, description: "Their own monthly allowance, US dollars (0 = none of their own)." },
      dailyUsd: { ...ALLOWANCE, description: "Their own daily allowance, US dollars (0 = none of their own); never more than the monthly one." },
      grantRights: { ...AI_KEYS, description: "AI rights to tick for them." },
      revokeRights: { ...AI_KEYS, description: "AI rights to untick." },
    },
    required: ["user"],
    additionalProperties: false,
  },
  parse(r) {
    const i = r as unknown as UserAccessInput;
    const both = (i.grantRights ?? []).find((k) => (i.revokeRights ?? []).includes(k));
    if (both) return `${both} is both granted and revoked.`;
    if (["enabled", "monthlyUsd", "dailyUsd", "grantRights", "revokeRights"].every((k) => (i as unknown as Record<string, unknown>)[k] === undefined)) return "Say what changes for the person.";
    return i;
  },
  async describe(i, ctx) {
    if (!ctx.user.isOwner) return { error: OWNER_ONLY };
    const target = await accountOr(i.user);
    if ("error" in target) return target;
    const p = planUserAccess(target, i);
    if ("error" in p) return p;
    return {
      title: `${target.name}: AI assistant`,
      summary: `Change ${target.name}'s assistant (${target.email}): ${p.changes.map((c) => `${c.label.slice(target.name.length + 3)} ${c.before} → ${c.after}`).join("; ")}.`,
      changes: p.changes,
      snapshot: { userId: target.id, access: target.isOwner ? null : accessOf(target), rights: rightsOf(target) },
    };
  },
  async execute(i) {
    const target = await accountOr(i.user);
    if ("error" in target) return { ok: false, error: target.error };
    const p = planUserAccess(target, i);
    if ("error" in p) return { ok: false, error: p.error };
    if (p.access) {
      const a = p.access.next;
      const r = await setAiUserAccess(formOf({ userId: target.id, enabled: a.enabled, usd: a.monthlyUsd, dayUsd: a.dailyUsd }));
      if (!r.ok) return { ok: false, error: r.error };
    }
    if (p.rights) {
      const fd = formOf({ userId: target.id });
      for (const k of p.rights.next) fd.append("keys", k);
      const r = await setAiUserRights(fd);
      if (!r.ok) return { ok: false, error: `${p.access ? "Their access is saved, but the rights were refused: " : ""}${r.error}` };
    }
    const back: Record<string, unknown> = { user: target.email };
    if (p.access) Object.assign(back, p.access.prev);
    if (p.rights) {
      const { prev, next } = p.rights;
      const grant = prev.filter((k) => !next.includes(k));
      const revoke = next.filter((k) => !prev.includes(k));
      if (grant.length) back.grantRights = grant;
      if (revoke.length) back.revokeRights = revoke;
    }
    return { ok: true, message: `${target.name}'s assistant is saved.`, undo: { tool: "set_ai_user_access", input: back } };
  },
};

// ------------------------------------------------------------------ the scheduler

export const setAutomationClockTool: WriteTool<{ on: boolean }> = {
  kind: "write",
  name: "set_automation_clock",
  title: "Set up or remove the automations' scheduler",
  ownerOnly: true,
  liveOnly: true,
  description:
    "Set up the automations' scheduler (on: true — or set it up again, which gives it a new secret and stops the old one at once) or remove it (on: false — automations then run only while the app is open somewhere), as Admin → AI's Scheduler card does. It works outside the app's own tables — the database's pg_cron and pg_net extensions, a secret kept in its Vault, and jobs that call the app every minute — so it always waits for the owner's approval and is not undone from the chat (the other way round is the opposite call). The secret is made and kept by the app and never shown.",
  area: "users",
  risk: "destructive",
  schema: { type: "object", properties: { on: { type: "boolean", description: "true = set up (again); false = remove." } }, required: ["on"], additionalProperties: false },
  async describe(i, ctx) {
    if (!ctx.user.isOwner) return { error: OWNER_ONLY };
    const s = await schedulerStatus();
    if (s.serverCron) return { error: "The app's own server runs the clock (AUTOMATIONS_TICK_SECRET) — there is nothing to set up or remove here." };
    if (!i.on && !s.scheduled) return { error: "The scheduler is not set up — there is nothing to remove." };
    const before = s.scheduled ? (s.outdated ? "set up (an older set-up)" : "set up") : "not set up";
    return {
      title: i.on ? (s.scheduled ? "Set the scheduler up again" : "Set up the scheduler") : "Remove the scheduler",
      summary: i.on
        ? `${s.scheduled ? "Set the automations' scheduler up again with a new secret (the old one stops at once)" : "Set up the automations' scheduler"}: the database (pg_cron, pg_net, the secret in its Vault) calls the app every minute through the day and every quarter hour at night, so automations run with the app closed.`
        : "Remove the automations' scheduler: its jobs go and its secret stops working — automations then run only while the app is open somewhere.",
      changes: [{ label: "Automations' scheduler", before, after: i.on ? (s.scheduled ? "set up again, new secret" : "set up") : "removed" }],
      snapshot: { scheduled: s.scheduled, outdated: s.outdated },
    };
  },
  async execute(i) {
    const r = await (i.on ? setupAutomationClock() : removeAutomationClock());
    return r.ok ? { ok: true, message: r.message ?? "Done." } : { ok: false, error: r.error };
  },
};

// ------------------------------------------------------------------ quality checks

interface CheckInput {
  id?: number;
  question: string;
  expect: string;
  referenceSql?: string | null;
  feedbackId?: number;
}

/** The reference SQL a save sends: the one given (null clears it), else — a
 *  rewrite that leaves it out — the check's own, kept. */
async function referenceSqlOf(i: { id?: number; referenceSql?: string | null }): Promise<string | null> {
  if (i.referenceSql !== undefined || !i.id) return i.referenceSql ?? null;
  return (await prisma.aiCheck.findUnique({ where: { id: i.id }, select: { referenceSql: true } }))?.referenceSql ?? null;
}

const checkShape = (c: AiCheck) => ({ id: c.id, question: c.question, expect: c.expect, referenceSql: c.referenceSql, active: c.active });
const checkLabel = (c: { id: number; question: string }) => `Check #${c.id}: ${clip(c.question, 60)}`;

export const saveAiCheckTool: WriteTool<CheckInput> = {
  kind: "write",
  name: "save_ai_check",
  title: "Keep a quality check of the assistant",
  ownerOnly: true,
  liveOnly: true,
  description: `Add a quality check of the assistant on Admin → AI (Quality), or rewrite one by id: a question, what a right answer must say, and optionally read-only reference SQL whose figures the answer must agree with. A check run asks the question and grades the answer. From a person's note on an answer (feedbackId), the note is marked dealt with. At most ${AI_CHECK_LIMITS.count} checks.`,
  area: "users",
  risk: "high",
  schema: {
    type: "object",
    properties: {
      id: { type: "integer", minimum: 1, description: "The check to rewrite — leave out to add one." },
      question: { type: "string", minLength: 1, maxLength: AI_CHECK_LIMITS.question },
      expect: { type: "string", minLength: 1, maxLength: AI_CHECK_LIMITS.expect, description: "What a right answer must say or contain." },
      referenceSql: { type: ["string", "null"], maxLength: AI_CHECK_LIMITS.sql, description: "Read-only SQL giving the figures the answer must agree with (null = none; left out on a rewrite = kept)." },
      feedbackId: { type: "integer", minimum: 1, description: "The note on an answer this check comes from." },
    },
    required: ["question", "expect"],
    additionalProperties: false,
  },
  async describe(i, ctx) {
    if (!ctx.user.isOwner) return { error: OWNER_ONLY };
    const clean = checkAiCheck({ question: i.question, expect: i.expect, referenceSql: (await referenceSqlOf(i)) ?? "" });
    if ("error" in clean) return clean;
    const note = i.feedbackId ? await prisma.aiFeedback.findUnique({ where: { id: i.feedbackId } }) : null;
    if (i.feedbackId && !note) return { error: `No note #${i.feedbackId} on an answer.` };
    const noteChange = note && note.status !== "done" ? [{ label: `Note #${note.id}`, before: "new", after: "dealt with" }] : [];
    if (i.id) {
      const c = await prisma.aiCheck.findUnique({ where: { id: i.id } });
      if (!c) return { error: `No quality check #${i.id}.` };
      const changes = ([["question", "Question"], ["expect", "A right answer must"], ["referenceSql", "Reference SQL"]] as const)
        .filter(([k]) => (c[k] ?? null) !== clean[k])
        .map(([k, l]) => ({ label: `Check #${c.id} — ${l}`, before: clip(c[k], 200) ?? "—", after: clip(clean[k], 200) ?? "—" }));
      if (changes.length === 0 && noteChange.length === 0) return { error: `Check #${c.id} reads so already.` };
      return {
        title: `Rewrite quality check #${c.id}`,
        summary: `Rewrite the assistant's quality check #${c.id}: "${clip(clean.question, 200)}" — a right answer must: ${clip(clean.expect, 200)}`,
        changes: [...changes, ...noteChange],
        snapshot: checkShape(c),
      };
    }
    const count = await prisma.aiCheck.count();
    if (count >= AI_CHECK_LIMITS.count) return { error: `Keep at most ${AI_CHECK_LIMITS.count} checks — delete one first.` };
    return {
      title: "New quality check",
      summary: `Add a quality check of the assistant: "${clip(clean.question, 200)}" — a right answer must: ${clip(clean.expect, 200)}${clean.referenceSql ? " (with reference SQL)" : ""}.`,
      changes: [{ label: "New check", before: "—", after: clip(clean.question, 200) ?? "" }, ...noteChange],
      snapshot: { adding: clean.question, count },
    };
  },
  async execute(i, ctx) {
    const before = i.id ? await prisma.aiCheck.findUnique({ where: { id: i.id } }) : null;
    if (i.id && !before) return { ok: false, error: `No quality check #${i.id}.` };
    const r = await saveAiCheck(formOf({ id: i.id, question: i.question, expect: i.expect, referenceSql: (await referenceSqlOf(i)) ?? "", feedbackId: i.feedbackId }));
    if (!r.ok) return { ok: false, error: r.error };
    if (before) {
      return { ok: true, message: r.message ?? "Check saved.", undo: { tool: "save_ai_check", input: { id: before.id, question: before.question, expect: before.expect, referenceSql: before.referenceSql } } };
    }
    // the action does not say the new check's number: the newest of this question by this owner
    const made = await prisma.aiCheck.findFirst({ where: { question: i.question.trim(), createdBy: ctx.user.name }, orderBy: { id: "desc" }, select: { id: true } });
    return { ok: true, message: made ? `Check #${made.id} added.` : (r.message ?? "Check added."), ...(made ? { undo: { tool: "delete_ai_check", input: { id: made.id } } } : {}) };
  },
};

export const setAiCheckActiveTool: WriteTool<{ id: number; active: boolean }> = {
  kind: "write",
  name: "set_ai_check_active",
  title: "Switch a quality check on or off",
  ownerOnly: true,
  liveOnly: true,
  description: "Switch one of the assistant's quality checks (Admin → AI, Quality) off — it is kept but not run with the others — or back on, by its id.",
  area: "users",
  risk: "high",
  schema: { type: "object", properties: { id: { type: "integer", minimum: 1 }, active: { type: "boolean" } }, required: ["id", "active"], additionalProperties: false },
  async describe(i, ctx) {
    if (!ctx.user.isOwner) return { error: OWNER_ONLY };
    const c = await prisma.aiCheck.findUnique({ where: { id: i.id } });
    if (!c) return { error: `No quality check #${i.id}.` };
    if (c.active === i.active) return { error: `Check #${c.id} is ${c.active ? "on" : "off"} already.` };
    return {
      title: `Switch quality check #${c.id} ${i.active ? "on" : "off"}`,
      summary: `Switch the assistant's quality check #${c.id} ("${clip(c.question, 120)}") ${i.active ? "on" : "off"}.`,
      changes: [{ label: checkLabel(c), before: c.active ? "on" : "off", after: i.active ? "on" : "off" }],
      snapshot: { id: c.id, active: c.active },
    };
  },
  async execute(i) {
    const r = await setAiCheckActive(i.id, i.active);
    return r.ok ? { ok: true, message: `Check #${i.id} is ${i.active ? "on" : "off"}.`, undo: { tool: "set_ai_check_active", input: { id: i.id, active: !i.active } } } : { ok: false, error: r.error };
  },
};

export const deleteAiCheckTool: WriteTool<{ id: number }> = {
  kind: "write",
  name: "delete_ai_check",
  title: "Delete a quality check",
  ownerOnly: true,
  liveOnly: true,
  description: "Delete one of the assistant's quality checks (Admin → AI, Quality) by its id. Undone by adding it again with the same question, answer and SQL — under a new number, without its last run. To stop running it but keep it, switch it off instead (set_ai_check_active).",
  area: "users",
  risk: "destructive",
  schema: { type: "object", properties: { id: { type: "integer", minimum: 1 } }, required: ["id"], additionalProperties: false },
  async describe(i, ctx) {
    if (!ctx.user.isOwner) return { error: OWNER_ONLY };
    const c = await prisma.aiCheck.findUnique({ where: { id: i.id } });
    if (!c) return { error: `No quality check #${i.id}.` };
    return {
      title: `Delete quality check #${c.id}`,
      summary: `Delete the assistant's quality check #${c.id}: "${clip(c.question, 200)}".`,
      changes: [{ label: checkLabel(c), before: c.active ? "on" : "off", after: "deleted" }],
      snapshot: checkShape(c),
    };
  },
  async execute(i) {
    const c = await prisma.aiCheck.findUnique({ where: { id: i.id } });
    if (!c) return { ok: false, error: `No quality check #${i.id}.` };
    const r = await deleteAiCheck(i.id);
    if (!r.ok) return { ok: false, error: r.error };
    return { ok: true, message: r.message ?? "Check deleted.", undo: { tool: "save_ai_check", input: { question: c.question, expect: c.expect, referenceSql: c.referenceSql } } };
  },
};

export const runAiCheckTool: WriteTool<{ id: number }> = {
  kind: "write",
  name: "run_ai_check",
  title: "Run a quality check",
  ownerOnly: true,
  liveOnly: true,
  description:
    "Run one of the assistant's quality checks now, as Admin → AI's Quality tab does: its reference SQL is run read-only, the question is asked as the owner with the chat's standard model (reading only, nothing prepared), and a cheap model grades the answer — pass or fail, with why. It takes a minute or two, counts against the month's spend like any question, and keeps the result on the check. One check per call.",
  area: "users",
  risk: "low",
  schema: { type: "object", properties: { id: { type: "integer", minimum: 1 } }, required: ["id"], additionalProperties: false },
  async describe(i, ctx) {
    if (!ctx.user.isOwner) return { error: OWNER_ONLY };
    const c = await prisma.aiCheck.findUnique({ where: { id: i.id } });
    if (!c) return { error: `No quality check #${i.id}.` };
    const last = c.lastRunAt ? `${c.lastPass ? "passed" : "failed"} ${c.lastRunAt.toISOString().slice(0, 10)}` : "never run";
    return {
      title: `Run quality check #${c.id}`,
      summary: `Run the assistant's quality check #${c.id} now ("${clip(c.question, 160)}") — it asks the question and grades the answer, and costs about what a question does.`,
      changes: [{ label: checkLabel(c), before: last, after: "run now" }],
      snapshot: { id: c.id, question: c.question, expect: c.expect, referenceSql: c.referenceSql },
    };
  },
  async execute(i) {
    const r = await runAiCheck(i.id);
    if (!r.ok) return { ok: false, error: r.error };
    return { ok: true, message: `Check #${i.id} ${r.pass ? "passed" : "failed"}: ${r.why} (cost $${r.costUsd.toFixed(3)}).` };
  },
};

// ------------------------------------------------------------------ notes on answers

export const setFeedbackDoneTool: WriteTool<{ id: number; done: boolean }> = {
  kind: "write",
  name: "set_feedback_done",
  title: "Mark a note on an answer",
  ownerOnly: true,
  liveOnly: true,
  description: "Mark a person's note on an answer (a thumbs-down or thumbs-up on Admin → AI, Quality) as dealt with, or as not dealt with again, by its id.",
  area: "users",
  risk: "low",
  schema: { type: "object", properties: { id: { type: "integer", minimum: 1 }, done: { type: "boolean", description: "true = dealt with; false = open again." } }, required: ["id", "done"], additionalProperties: false },
  async describe(i, ctx) {
    if (!ctx.user.isOwner) return { error: OWNER_ONLY };
    const f = await prisma.aiFeedback.findUnique({ where: { id: i.id } });
    if (!f) return { error: `No note #${i.id} on an answer.` };
    const done = f.status === "done";
    if (done === i.done) return { error: `Note #${f.id} is ${done ? "dealt with" : "open"} already.` };
    return {
      title: `Note #${f.id}: ${i.done ? "dealt with" : "open again"}`,
      summary: `Mark the ${f.rating === "up" ? "thumbs-up" : "thumbs-down"} note #${f.id} ("${clip(f.note || f.question, 120)}") as ${i.done ? "dealt with" : "not dealt with"}.`,
      changes: [{ label: `Note #${f.id}`, before: done ? "dealt with" : "new", after: i.done ? "dealt with" : "new" }],
      snapshot: { id: f.id, status: f.status },
    };
  },
  async execute(i) {
    const r = await setFeedbackDone(i.id, i.done);
    return r.ok ? { ok: true, message: `Note #${i.id} is ${i.done ? "dealt with" : "open again"}.`, undo: { tool: "set_feedback_done", input: { id: i.id, done: !i.done } } } : { ok: false, error: r.error };
  },
};

interface RuleInput {
  id: number;
  topic: string;
  title: string;
  body: string;
}

export const feedbackToRuleTool: WriteTool<RuleInput> = {
  kind: "write",
  name: "feedback_to_rule",
  title: "Keep a note on an answer as a playbook rule",
  ownerOnly: true,
  liveOnly: true,
  description: `Turn a person's note on an answer (Admin → AI, Quality, by its id) into a rule of the plant's playbook — told to the assistant with every question from now on, for everyone — and mark the note dealt with. Write the rule as the correction says it, a short paragraph. Topics: ${PLAYBOOK_TOPICS.map((t) => `${t} (${PLAYBOOK_TOPIC_LABEL[t]})`).join(", ")}. Undone by retiring the rule and opening the note again.`,
  area: "users",
  risk: "high",
  schema: {
    type: "object",
    properties: {
      id: { type: "integer", minimum: 1, description: "The note on an answer." },
      topic: { type: "string", enum: PLAYBOOK_TOPICS },
      title: { type: "string", minLength: 1, maxLength: PLAYBOOK_TITLE_MAX },
      body: { type: "string", minLength: 1, maxLength: PLAYBOOK_BODY_MAX },
    },
    required: ["id", "topic", "title", "body"],
    additionalProperties: false,
  },
  async describe(i, ctx) {
    if (!ctx.user.isOwner) return { error: OWNER_ONLY };
    const f = await prisma.aiFeedback.findUnique({ where: { id: i.id } });
    if (!f) return { error: `No note #${i.id} on an answer.` };
    const clean = checkPlaybookInput(i);
    if ("error" in clean) return clean;
    const topic = isPlaybookTopic(clean.topic) ? PLAYBOOK_TOPIC_LABEL[clean.topic] : clean.topic;
    return {
      title: `Playbook rule from note #${f.id}`,
      summary: `Add to the plant's playbook (${topic}) — the assistant is told it from now on, for everyone: "${clean.title}: ${clip(clean.body, 300)}"${f.status !== "done" ? `; note #${f.id} is marked dealt with` : ""}.`,
      changes: [
        { label: clean.title, before: "—", after: clip(clean.body, 300) ?? "" },
        ...(f.status !== "done" ? [{ label: `Note #${f.id}`, before: "new", after: "dealt with" }] : []),
      ],
      snapshot: { id: f.id, status: f.status },
    };
  },
  async execute(i) {
    const f = await prisma.aiFeedback.findUnique({ where: { id: i.id }, select: { status: true } });
    if (!f) return { ok: false, error: `No note #${i.id} on an answer.` };
    const r = await feedbackToRule(formOf({ id: i.id, topic: i.topic, title: i.title, body: i.body }));
    if (!r.ok) return { ok: false, error: r.error };
    // the action names the new rule: "Rule #12 is in the playbook."
    const rule = Number(/#(\d+)/.exec(r.message ?? "")?.[1]);
    const undo = Number.isInteger(rule) && rule > 0 ? { tool: "retire_feedback_rule", input: { rule, feedback: i.id, reopen: f.status !== "done" } } : undefined;
    return { ok: true, message: r.message ?? "The rule is in the playbook.", ...(undo ? { undo } : {}) };
  },
};

/** The undo of feedback_to_rule — never offered to the model: the rule is
 *  retired (it stays on record) and the note opened again if it was open. */
export const retireFeedbackRuleTool: WriteTool<{ rule: number; feedback: number; reopen: boolean }> = {
  kind: "write",
  name: "retire_feedback_rule",
  title: "Retire a rule made from a note",
  internal: true,
  ownerOnly: true,
  description: "Undo feedback_to_rule: retire the playbook rule and open the note again.",
  area: "users",
  risk: "low",
  schema: {
    type: "object",
    properties: { rule: { type: "integer", minimum: 1 }, feedback: { type: "integer", minimum: 1 }, reopen: { type: "boolean" } },
    required: ["rule", "feedback", "reopen"],
    additionalProperties: false,
  },
  async describe(i, ctx) {
    if (!ctx.user.isOwner) return { error: OWNER_ONLY };
    const [e, f] = await Promise.all([prisma.aiPlaybookEntry.findUnique({ where: { id: i.rule } }), prisma.aiFeedback.findUnique({ where: { id: i.feedback } })]);
    if (!e) return { error: `Rule #${i.rule} is not in the playbook.` };
    if (!e.active) return { error: `Rule #${i.rule} is retired already.` };
    const reopen = i.reopen && !!f && f.status === "done";
    return {
      title: `Retire playbook rule #${e.id}`,
      summary: `Retire the playbook rule "${e.title}"${reopen ? ` and open note #${i.feedback} again` : ""}.`,
      changes: [{ label: `#${e.id} ${e.title}`, before: "in force", after: "retired" }, ...(reopen ? [{ label: `Note #${i.feedback}`, before: "dealt with", after: "new" }] : [])],
      snapshot: { rule: e.id, active: e.active, title: e.title, body: e.body, note: f?.status ?? null },
    };
  },
  async execute(i) {
    const r = await setPlaybookRuleActive(formOf({ id: i.rule, active: false }));
    if (!r.ok) return { ok: false, error: r.error };
    if (i.reopen) {
      const f = await setFeedbackDone(i.feedback, false);
      if (!f.ok) return { ok: false, error: `Rule #${i.rule} is retired, but the note was not opened again: ${f.error}` };
    }
    return { ok: true, message: `Rule #${i.rule} is retired${i.reopen ? ` and note #${i.feedback} is open again` : ""}.` };
  },
};

export const AI_ADMIN_TOOLS = [
  getAiSettingsTool,
  setAiSettingsTool,
  setAiUserAccessTool,
  setAutomationClockTool,
  saveAiCheckTool,
  setAiCheckActiveTool,
  deleteAiCheckTool,
  runAiCheckTool,
  setFeedbackDoneTool,
  feedbackToRuleTool,
  retireFeedbackRuleTool,
] as const;
