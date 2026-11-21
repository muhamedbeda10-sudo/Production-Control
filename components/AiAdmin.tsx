"use client";

import { useMemo, useState, useSyncExternalStore, useTransition, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import {
  Activity, ArrowDown, ArrowUp, Bot, ChevronDown, LayoutGrid, RotateCcw, ShieldCheck, Clock, Cpu, Gauge, KeyRound, ListChecks, MessageSquare, Paperclip, PlugZap, Save, Settings2, Trash2, Users,
  type LucideIcon,
} from "lucide-react";
import { AI_CALLS_RANGE, AI_EFFORTS, AI_EFFORT_LABEL, AI_MODELS, aiModel, usdText, type AiEffort, type AiModelDef } from "@/lib/domain/ai";
import { WEEKDAY_NAMES, describeWindow } from "@/lib/domain/automations";
import { AI_AREA_RIGHTS, AI_PERM_GROUPS, AI_RIGHTS_APART, aiBlockKey, permDef } from "@/lib/domain/permissions";
import { durationText, formatDateTime } from "@/lib/domain/format";
import {
  removeAiKey, removeAutomationClock, saveAiHeadTools, saveAiKey, setAiEnabled, setAiLimits, setAiModel, setAiPause, setAiUserAccess, setAiUserRights,
  setAutomationHours, setupAutomationClock, testAi, type AiActionResult,
} from "@/app/admin/ai/actions";
import { AutomationsView } from "@/components/AutomationsView";
import { AiQuality, type AiQualityData } from "@/components/AiQuality";
import { EmptyState, Note, SectionCard, SettingRow, Switch, Tabs } from "@/components/primitives";
import { toneAt } from "@/lib/domain/tones";
import { AI_HEAD_TOOL, AI_HEAD_TOOLS, AI_HEAD_TOOL_KEPT, aiHeadToolRows, showAiHeadTool, type AiHeadTool } from "@/lib/domain/aiHeadTools";
import { AI_HEAD_TOOL_ICON } from "@/components/AiHeadToolIcons";
import type { AutomationView } from "@/lib/server/automations/views";
import type { SchedulerStatus } from "@/lib/server/automations/scheduler";
import { Meter } from "@/components/Meter";
import { SheetButton, useSheet, TableFrame } from "@/components/DataTable";
import type { SheetCols } from "@/lib/domain/sheet";
import { IconTag } from "@/components/Badge";

// The owner's page for the AI assistant: the figures for the day and the
// month across the top, then its settings in sections — down the side on a
// wide screen, as tabs on a small one. General (the key and the main
// switches), Models (the chat's model and effort, for everyone, the model of
// a chat that carries a file, and the automations' model and effort),
// Limits (the plant's caps per day and month, steps per question),
// Automations (on/off, the hours they may run in, the morning review, the
// scheduler, everyone's automations), People (who may use it, what it may do
// for each — never more than they may themselves — each one's caps and
// spend) and Activity (what it changed, what it was asked).

export interface AiAdminUser {
  id: number;
  name: string;
  email: string;
  isOwner: boolean;
  active: boolean;
  enabled: boolean;
  monthlyUsd: number;
  dailyUsd: number;
  spent: number;
  spentToday: number;
  questions: number;
  lastAt: string | null;
  /** What the assistant may do for them (the owner's access rights are implied). */
  aiKeys: string[];
  /** The person's own rights (their access keys) — what the assistant could use for them. */
  ownRights: string[];
  /** Of those, the ones the owner kept the assistant off. */
  aiBlocked: string[];
}

export interface AiAdminData {
  hasKey: boolean;
  keyReadable: boolean;
  keyHint: string;
  enabled: boolean;
  /** The tiles on the assistant's head the plant shows, in order (lib/domain/aiHeadTools). */
  headTools: AiHeadTool[];
  auto: { model: string; effort: string };
  /** The chat's model and effort, for everyone. */
  chat: { model: string; effort: string };
  /** The model of a chat that carries a file someone attached. */
  fileModel: string;
  plantCap: number;
  plantDayCap: number;
  maxCalls: number;
  plantSpent: number;
  plantQuestions: number;
  plantSpentToday: number;
  plantQuestionsToday: number;
  lastMonthSpent: number;
  actionsPaused: boolean;
  automationsPaused: boolean;
  hours: { from: string | null; to: string | null; weekdays: number[] };
  reviewAt: string;
  reviewPaused: boolean;
  /** The owner's daily planning loop: off until turned on, and when each run goes. */
  loop: { paused: boolean; planAt: string; checkAt: string; guardAt: string };
  updatedBy: string | null;
  users: AiAdminUser[];
  changes: { id: number; at: string; who: string; title: string; summary: string; status: string; risk: string; auto: boolean; automationId: number | null; error: string | null }[];
  recent: { id: number; at: string; who: string; question: string; model: string; queries: number; tokens: number; costUsd: number; error: string | null; running: boolean; totalMs: number | null; firstTokenMs: number | null }[];
  quality: AiQualityData;
  /** The owner looking — the automations theirs to edit. */
  meId: number;
}

type Msg = { ok: boolean; text: string } | null;

/** Runs one server action: pending while it runs, its answer under the control, the page re-read when it worked. */
function useRun() {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<Msg>(null);
  const run = (fn: () => Promise<AiActionResult>, okText?: string, after?: () => void) => {
    setMsg(null);
    start(async () => {
      try {
        const r = await fn();
        setMsg(r.ok ? (r.message || okText ? { ok: true, text: r.message ?? okText! } : null) : { ok: false, text: r.error ?? "Failed." });
        if (r.ok) {
          after?.();
          router.refresh();
        }
      } catch {
        setMsg({ ok: false, text: "The request failed — refresh the page and try again." });
      }
    });
  };
  return { pending, msg, run };
}

const fd = (o: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(o)) f.set(k, v);
  return f;
};

const when = (iso: string) => formatDateTime(iso);
const usdInput = (v: number) => (v > 0 ? String(v) : "");

const INPUT = "px-2.5 py-1.5 text-base sm:text-sm";

/** A dollar amount — empty for no cap. */
function UsdInput({ value, onChange, label, onEnter }: { value: string; onChange: (v: string) => void; label: string; onEnter?: () => void }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <span className="text-sm font-bold text-muted">$</span>
      <input
        type="number"
        inputMode="decimal"
        min={0}
        step="0.5"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && onEnter) {
            e.preventDefault();
            onEnter();
          }
        }}
        placeholder="no cap"
        aria-label={label}
        className={`w-28 tabnum ${INPUT}`}
      />
    </span>
  );
}

/** One switch with its answer under it. */
function SwitchRow({ title, hint, on, onChange, pending, msg }: { title: string; hint?: ReactNode; on: boolean; onChange: (v: boolean) => void; pending: boolean; msg: Msg }) {
  return (
    <SettingRow
      title={title}
      hint={
        <>
          {hint}
          <Note msg={msg} className="mt-1" />
        </>
      }
    >
      <span className={`text-xs font-bold ${on ? "text-ok-fg" : "text-muted"}`}>{on ? "On" : "Off"}</span>
      <Switch on={on} disabled={pending} onChange={onChange} label={title} />
    </SettingRow>
  );
}

/** A form's foot: the answer, then Save at the end. */
function SaveBar({ msg, pending, disabled = false, label = "Save" }: { msg: Msg; pending: boolean; disabled?: boolean; label?: string }) {
  return (
    <div className="flex flex-wrap items-center gap-2 pt-4 mt-3 border-t">
      <Note msg={msg} />
      <button type="submit" className="btn btn-primary btn-sm ms-auto" disabled={pending || disabled}>
        <Save size={14} aria-hidden /> {pending ? "Saving…" : label}
      </button>
    </div>
  );
}

// ---- The figures ----

function Kpi({ label, value, sub, share }: { label: string; value: string; sub?: string; share?: number | null }) {
  return (
    <div className="kpi">
      <div className="kpi-label">{label}</div>
      <div className="kpi-value ltr">{value}</div>
      {share !== null && share !== undefined && (
        <Meter value={share} color={share >= 1 ? "var(--bad-fg)" : "var(--brand)"} size="sm" label={label} className="mt-2" />
      )}
      {sub && <div className="kpi-sub">{sub}</div>}
    </div>
  );
}

// ---- The sections ----

const SECTIONS = [
  { id: "general", label: "General", desc: "The key and the main switches", icon: Settings2 },
  { id: "models", label: "Models", desc: "Which Claude, how hard it thinks", icon: Cpu },
  { id: "limits", label: "Limits", desc: "Spend caps, steps per question", icon: Gauge },
  { id: "automations", label: "Automations", desc: "Hours, the morning review, the scheduler", icon: Clock },
  { id: "people", label: "People", desc: "Access, caps and rights", icon: Users },
  { id: "activity", label: "Activity", desc: "What it changed and was asked", icon: Activity },
  { id: "quality", label: "Quality", desc: "Thumbs up / down on its answers, quality checks", icon: ShieldCheck },
] as const;
type SectionId = (typeof SECTIONS)[number]["id"];

function subscribeHash(cb: () => void) {
  window.addEventListener("hashchange", cb);
  return () => window.removeEventListener("hashchange", cb);
}

export function AiAdmin({ data, clock, automations }: { data: AiAdminData; clock: SchedulerStatus; automations: AutomationView[] }) {
  // the section lives in the address (#models …), so a refresh stays on it
  const hash = useSyncExternalStore(subscribeHash, () => window.location.hash.slice(1), () => "");
  const section: SectionId = SECTIONS.find((t) => t.id === hash)?.id ?? "general";
  const pick = (t: SectionId) => {
    window.history.replaceState(null, "", `#${t}`);
    window.dispatchEvent(new HashChangeEvent("hashchange"));
  };

  const people = data.users.filter((u) => u.enabled && u.active).length;
  return (
    <div className="space-y-4">
      <div className="page-head">
        {/* no name on screen — the screen reader still hears it */}
        <h1 className="sr-only">AI settings</h1>
        <Bot size={18} className="text-brand-ink" aria-hidden />
        <span className={`pill ${data.enabled ? "pill-ok" : "pill-muted"}`}>{data.enabled ? "Open to the team" : "Only you"}</span>
        {data.updatedBy && <span className="text-xs text-muted ms-auto">Last change by {data.updatedBy}</span>}
      </div>

      <div className="kpi-strip">
        <Kpi label="Today" value={usdText(data.plantSpentToday)} sub={data.plantDayCap > 0 ? `of ${usdText(data.plantDayCap)} · ${data.plantQuestionsToday} question${data.plantQuestionsToday === 1 ? "" : "s"}` : `${data.plantQuestionsToday} question${data.plantQuestionsToday === 1 ? "" : "s"} · no daily cap`} share={data.plantDayCap > 0 ? data.plantSpentToday / data.plantDayCap : null} />
        <Kpi label="This month" value={usdText(data.plantSpent)} sub={data.plantCap > 0 ? `of ${usdText(data.plantCap)}` : "no monthly cap"} share={data.plantCap > 0 ? data.plantSpent / data.plantCap : null} />
        <Kpi label="Questions this month" value={String(data.plantQuestions)} sub={data.plantQuestions > 0 ? `${usdText(data.plantSpent / data.plantQuestions)} each` : "none yet"} />
        <Kpi label="Last month" value={usdText(data.lastMonthSpent)} />
        <Kpi label="People" value={String(people)} sub={data.enabled ? "with the assistant" : "closed — only you"} />
      </div>

      <div className="settings-layout">
        <nav className="settings-nav" aria-label="AI settings sections">
          {SECTIONS.map((s, i) => {
            const on = s.id === section;
            return (
              <button key={s.id} type="button" onClick={() => pick(s.id)} className={`settings-nav-item ${on ? "settings-nav-active" : ""}`} aria-current={on ? "page" : undefined}>
                <span className={`settings-nav-icon tone-tile ${toneAt(i)}`}><s.icon size={15} aria-hidden /></span>
                <span className="min-w-0">
                  <span className="settings-nav-label block">{s.label}</span>
                  <span className="settings-nav-desc block truncate">{s.desc}</span>
                </span>
              </button>
            );
          })}
        </nav>
        <Tabs
          className="settings-tabs"
          label="AI settings sections"
          items={SECTIONS.map((s) => ({ id: s.id, label: s.label, icon: s.icon }))}
          value={section}
          onChange={(id) => pick(id as SectionId)}
        />
        <div className="min-w-0 space-y-4">
          {section === "general" && <GeneralSection data={data} />}
          {section === "models" && (
            <div className="grid grid-cols-[repeat(auto-fit,minmax(min(22rem,100%),1fr))] gap-4 items-start">
              <ModelCard
                forWhat="chat" current={data.chat} icon={MessageSquare} title="Chat"
                description="Answers the questions people ask it — one model and effort for everyone; nobody picks one beside the box."
                note="Extra-high and max effort get half again the look-ups. A chat that carries a file is answered on the Photos & files model. Every answer says which model wrote it."
              />
              <ModelCard
                forWhat="files" current={{ model: data.fileModel }} icon={Paperclip} title="Photos & files"
                description="Answers a chat that carries a photo, a PDF or a sheet someone attached — the question it came with and the ones after it, while the file is kept."
                note="It thinks at the chat's effort. A chat with no file stays on the chat's model."
              />
              <ModelCard forWhat="auto" current={data.auto} icon={Clock} title="Automations & morning review" description="Runs by itself — reports, watches, the morning review." />
            </div>
          )}
          {section === "limits" && <LimitsCard data={data} />}
          {section === "automations" && <AutomationsSection data={data} clock={clock} automations={automations} />}
          {section === "people" && <PeopleCard data={data} />}
          {section === "quality" && <AiQuality data={data.quality} />}
          {section === "activity" && (
            <div className="grid grid-cols-1 xl:grid-cols-2 gap-4 items-start">
              <ChangesCard data={data} />
              <RecentCard data={data} />
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

// ---- General ----

function GeneralSection({ data }: { data: AiAdminData }) {
  const team = useRun();
  const act = useRun();
  return (
    <>
      <KeyCard data={data} />
      <SectionCard icon={Bot} title="Assistant" description="The main switches. Who exactly may use it, and what it may do for each, is under People.">
        <SwitchRow
          title="Open to the team"
          hint="Off: only you can use it. The people it is open to keep their settings for when it opens again."
          on={data.enabled}
          pending={team.pending}
          msg={team.msg}
          onChange={(v) => team.run(() => setAiEnabled(fd({ on: String(v) })))}
        />
        <SwitchRow
          title="Changes by the assistant"
          hint="Off: it only reads and advises — nothing can be prepared or approved, in a chat or by an automation."
          on={!data.actionsPaused}
          pending={act.pending}
          msg={act.msg}
          onChange={(v) => act.run(() => setAiPause(fd({ what: "actions", paused: String(!v) })))}
        />
      </SectionCard>
      <HeadToolsCard data={data} />
    </>
  );
}

/** The tiles in the middle of the assistant's head: which show, and in what order — for everyone. */
function HeadToolsCard({ data }: { data: AiAdminData }) {
  const { pending, msg, run } = useRun();
  const [shown, setShown] = useState<AiHeadTool[]>(data.headTools);
  const rows = aiHeadToolRows(shown);
  const same = (a: readonly AiHeadTool[], b: readonly AiHeadTool[]) => a.length === b.length && a.every((id, i) => id === b[i]);
  // what was saved is said only while the list still reads as saved
  const dirty = !same(shown, data.headTools);
  const move = (i: number, by: number) =>
    setShown((xs) => {
      const next = [...xs];
      [next[i], next[i + by]] = [next[i + by], next[i]];
      return next;
    });
  return (
    <SectionCard
      icon={LayoutGrid}
      title="Tools on the assistant's head"
      description="The coloured tiles in the middle of the assistant's window: which of them show, and in what order — for everyone. A person still sees only the ones open to them."
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          run(() => saveAiHeadTools(fd({ tools: shown.join(",") })));
        }}
      >
        <ol className="ai-ring-picks" aria-label="The tools, in the order the head shows them">
          {rows.map(({ id, on }, i) => {
            const { label, tone, hint } = AI_HEAD_TOOL[id];
            const Icon = AI_HEAD_TOOL_ICON[id];
            return (
              <li key={id} className={`ai-ring-pick ${on ? "" : "ai-head-pick-off"}`}>
                <span className={`tone-tile tone-tile-sm tone-${tone}`} aria-hidden><Icon size={14} /></span>
                <span className="min-w-0 flex-1">
                  <span className="block font-semibold truncate">{label}</span>
                  <span className="block text-[length:var(--fs-sm)] text-muted">{hint}</span>
                </span>
                {on && (
                  <>
                    <button type="button" className="icon-btn" onClick={() => move(i, -1)} disabled={pending || i === 0} aria-label={`Move ${label} earlier`} title="Earlier"><ArrowUp size={14} aria-hidden /></button>
                    <button type="button" className="icon-btn" onClick={() => move(i, 1)} disabled={pending || i === shown.length - 1} aria-label={`Move ${label} later`} title="Later"><ArrowDown size={14} aria-hidden /></button>
                  </>
                )}
                <Switch on={on} disabled={pending || id === AI_HEAD_TOOL_KEPT} onChange={(v) => setShown((xs) => (v ? showAiHeadTool(xs, id) : xs.filter((x) => x !== id)))} label={`Show ${label}`} />
              </li>
            );
          })}
        </ol>
        <div className="flex flex-wrap items-center gap-2 pt-4 mt-3 border-t">
          <Note msg={dirty && msg?.ok ? null : msg} />
          <button type="button" className="btn btn-secondary btn-sm ms-auto" disabled={pending || same(shown, AI_HEAD_TOOLS)} onClick={() => setShown([...AI_HEAD_TOOLS])} title="All of them, in the starting order — then Save">
            <RotateCcw size={14} aria-hidden /> Default
          </button>
          <button type="submit" className="btn btn-primary btn-sm" disabled={pending || !dirty}>
            <Save size={14} aria-hidden /> {pending ? "Saving…" : "Save"}
          </button>
        </div>
      </form>
    </SectionCard>
  );
}

function KeyCard({ data }: { data: AiAdminData }) {
  const save = useRun();
  const test = useRun();
  const [key, setKey] = useState("");
  const status = data.hasKey ? (
    data.keyReadable ? <span className="pill pill-ok ltr">••••{data.keyHint}</span> : <span className="pill pill-bad">Enter it again</span>
  ) : (
    <span className="pill pill-muted">Not set</span>
  );
  return (
    <SectionCard icon={KeyRound} title="Claude API key" description="What the assistant calls Claude with. Kept encrypted — only its last characters are ever shown." end={status}>
      <form
        className="flex flex-col sm:flex-row gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          save.run(() => saveAiKey(fd({ apiKey: key })), undefined, () => setKey(""));
        }}
      >
        <input
          type="password"
          autoComplete="off"
          value={key}
          onChange={(e) => setKey(e.target.value)}
          placeholder={data.hasKey ? "A new key to replace it" : "sk-ant-…"}
          aria-label="Claude API key"
          className={`flex-1 min-w-0 ltr ${INPUT}`}
        />
        <div className="flex gap-2">
          <button type="submit" className="btn btn-primary btn-sm flex-1 sm:flex-none" disabled={save.pending || !key.trim()}>
            {save.pending ? "Checking…" : data.hasKey ? "Replace" : "Save"}
          </button>
          {data.hasKey && (
            <>
              <button type="button" className="btn btn-secondary btn-sm" disabled={test.pending} onClick={() => test.run(() => testAi())} title="Checks the key, and that the database login is read-only">
                <PlugZap size={14} aria-hidden /> {test.pending ? "Testing…" : "Test"}
              </button>
              <button
                type="button"
                className="btn btn-secondary btn-sm text-bad-fg"
                disabled={save.pending}
                onClick={() => confirm("Remove the API key? The assistant stops for everyone until a key is added.") && save.run(() => removeAiKey())}
                aria-label="Remove the key"
                title="Remove the key"
              >
                <Trash2 size={14} aria-hidden />
              </button>
            </>
          )}
        </div>
      </form>
      {(save.msg || test.msg) && (
        <div className="mt-2 space-y-1">
          <Note msg={save.msg} />
          <Note msg={test.msg} />
        </div>
      )}
    </SectionCard>
  );
}

// ---- Models ----

const EFFORT_HINT: Record<AiEffort, string> = {
  low: "Fastest and cheapest — simple look-ups.",
  medium: "Balanced — everyday questions.",
  high: "Thinks harder — plans and analysis.",
  xhigh: "Deep work — slower, costs more.",
  max: "The hardest problems — slowest, costs the most.",
};

/** A model's price, in and out — US dollars per million tokens. */
function ModelPrice({ m, className = "" }: { m: AiModelDef; className?: string }) {
  return (
    <span className={`text-xs text-muted tabnum ltr text-end block ${className}`} title="US dollars per million tokens — in / out">
      ${m.inUsd} / ${m.outUsd}
      <span className="block">per 1M tokens</span>
    </span>
  );
}

/** A model and effort the owner sets: the chat's, for everyone, or the
 *  automations' and the morning review's (an instruction that is the same
 *  every run keeps one model). The files' card sets a model alone: a chat
 *  that carries a file thinks at the chat's effort. */
function ModelCard({ forWhat, current, icon, title, description, note }: {
  forWhat: "chat" | "files" | "auto";
  /** No effort: the card sets a model alone. */
  current: { model: string; effort?: string };
  icon: LucideIcon;
  title: string;
  description: string;
  note?: string;
}) {
  const r = useRun();
  const [model, setModel] = useState(current.model);
  const [effort, setEffort] = useState<AiEffort>((AI_EFFORTS as readonly string[]).includes(current.effort ?? "") ? (current.effort as AiEffort) : "medium");
  const withEffort = current.effort !== undefined;
  const dirty = model !== current.model || (withEffort && effort !== current.effort);
  return (
    <SectionCard
      icon={icon}
      title={title}
      description={description}
      end={<span className="text-xs text-muted whitespace-nowrap">{aiModel(current.model).label}{current.effort !== undefined && ` · ${AI_EFFORT_LABEL[current.effort as AiEffort] ?? current.effort}`}</span>}
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          r.run(() => setAiModel(fd({ for: forWhat, model, ...(withEffort ? { effort } : {}) })));
        }}
      >
        <fieldset>
          <legend className="filter-label mb-2">Model</legend>
          <div className="space-y-1.5">
            {AI_MODELS.map((m) => (
              <label key={m.id} className={`option ${model === m.id ? "option-on" : ""}`}>
                <input type="radio" name={`model-${forWhat}`} value={m.id} checked={model === m.id} onChange={() => setModel(m.id)} className="sr-only" />
                <span className="option-radio" aria-hidden />
                <span className="flex-1 min-w-0">
                  <span className="block text-sm font-bold truncate">{m.label}</span>
                  <span className="block text-xs text-muted truncate">{m.note}</span>
                </span>
                <ModelPrice m={m} className="shrink-0" />
              </label>
            ))}
          </div>
        </fieldset>
        {withEffort && (
          <fieldset className="mt-4">
            <legend className="filter-label mb-2">Effort</legend>
            <div className="segmented w-full">
              {AI_EFFORTS.map((e) => (
                <button key={e} type="button" onClick={() => setEffort(e)} aria-pressed={effort === e}>
                  {AI_EFFORT_LABEL[e]}
                </button>
              ))}
            </div>
            <p className="text-xs text-muted mt-2">{EFFORT_HINT[effort]}</p>
          </fieldset>
        )}
        {note && <p className="explain text-xs text-muted mt-3">{note}</p>}
        <SaveBar msg={r.msg} pending={r.pending} disabled={!dirty} />
      </form>
    </SectionCard>
  );
}

// ---- Limits ----

function LimitsCard({ data }: { data: AiAdminData }) {
  const r = useRun();
  const [daily, setDaily] = useState(usdInput(data.plantDayCap));
  const [monthly, setMonthly] = useState(usdInput(data.plantCap));
  const [calls, setCalls] = useState(String(data.maxCalls));
  return (
    <SectionCard icon={Gauge} title="Plant limits" description="Everyone together, you included. When a cap is reached the assistant answers no one until it resets. Each person's own caps are under People.">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          r.run(() => setAiLimits(fd({ dailyUsd: daily, monthlyUsd: monthly, maxCalls: calls })));
        }}
      >
        <SettingRow title="Daily cap" hint={<>{usdText(data.plantSpentToday)} spent today · a Cairo day, from midnight</>}>
          <UsdInput value={daily} onChange={setDaily} label="Daily cap in dollars" />
        </SettingRow>
        <SettingRow title="Monthly cap" hint={<>{usdText(data.plantSpent)} spent this month · from the 1st</>}>
          <UsdInput value={monthly} onChange={setMonthly} label="Monthly cap in dollars" />
        </SettingRow>
        <SettingRow title="Steps per question" hint={<>{AI_CALLS_RANGE.min}–{AI_CALLS_RANGE.max} look-ups or changes before it must answer. More steps answer harder questions, and cost more.</>}>
          <input
            type="number"
            inputMode="numeric"
            min={AI_CALLS_RANGE.min}
            max={AI_CALLS_RANGE.max}
            step={1}
            value={calls}
            onChange={(e) => setCalls(e.target.value)}
            aria-label="Steps per question"
            className={`w-28 tabnum ${INPUT}`}
          />
        </SettingRow>
        <SaveBar msg={r.msg} pending={r.pending} />
      </form>
    </SectionCard>
  );
}

// ---- Automations ----

function AutomationsSection({ data, clock, automations }: { data: AiAdminData; clock: SchedulerStatus; automations: AutomationView[] }) {
  const onOff = useRun();
  const review = useRun();
  const loop = useRun();
  const live = automations.filter((a) => !a.deleted).length;
  return (
    <>
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4 items-start">
        <div className="space-y-4">
          <SectionCard icon={Clock} title="Automations" description="What the assistant does by itself: reports on a schedule, watches that act, the morning review.">
            <SwitchRow
              title="Automations"
              hint={<>Off: none runs, for anyone. {describeWindow({ from: data.hours.from, to: data.hours.to, weekdays: data.hours.weekdays })}.</>}
              on={!data.automationsPaused}
              pending={onOff.pending}
              msg={onOff.msg}
              onChange={(v) => onOff.run(() => setAiPause(fd({ what: "automations", paused: String(!v) })))}
            />
            <SwitchRow
              title="Morning review"
              hint={<>Its own look at the plant each working day, from {data.reviewAt} — suggestions land in the inbox.</>}
              on={!data.reviewPaused}
              pending={review.pending}
              msg={review.msg}
              onChange={(v) => review.run(() => setAiPause(fd({ what: "review", paused: String(!v) })))}
            />
            <SwitchRow
              title="Daily planning loop"
              hint={<>Yours, each working day: the day&apos;s plan per department at {data.loop.planAt}, a check of what was recorded against it at {data.loop.checkAt}, and the data guard at {data.loop.guardAt} — what looks wrong in the day&apos;s records, each fix prepared or given as a task. All in your inbox, every change waiting for approval.</>}
              on={!data.loop.paused}
              pending={loop.pending}
              msg={loop.msg}
              onChange={(v) => loop.run(() => setAiPause(fd({ what: "loop", paused: String(!v) })))}
            />
          </SectionCard>
          <SchedulerCard clock={clock} />
        </div>
        <div className="space-y-4">
          <HoursCard data={data} />
        </div>
      </div>
      <SectionCard
        icon={ListChecks}
        title="Everyone's automations"
        description="Every automation in the plant, whose it is, and when it last ran. Each is timed, paused, tested and deleted here."
        end={<span className="pill pill-muted tabnum">{live}</span>}
      >
        <AutomationsView automations={automations} showOwner canTime builder={{ meId: data.meId, people: data.users.filter((u) => u.active).map((u) => ({ id: u.id, name: u.name })) }} />
      </SectionCard>
    </>
  );
}

function HoursCard({ data }: { data: AiAdminData }) {
  const r = useRun();
  const [allDay, setAllDay] = useState(!data.hours.from);
  const [from, setFrom] = useState(data.hours.from ?? "07:00");
  const [to, setTo] = useState(data.hours.to ?? "19:00");
  const [days, setDays] = useState<number[]>(data.hours.weekdays.length ? data.hours.weekdays : [0, 1, 2, 3, 4, 5, 6]);
  const [reviewAt, setReviewAt] = useState(data.reviewAt);
  const [loopAt, setLoopAt] = useState({ planAt: data.loop.planAt, checkAt: data.loop.checkAt, guardAt: data.loop.guardAt });
  return (
    <SectionCard icon={Clock} title="When they run" description="Cairo time. Outside these hours a scheduled run is skipped; a watch catches up at its next check inside them.">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          r.run(() => setAutomationHours(fd({ allDay: String(allDay), from, to, weekdays: days.join(","), reviewAt, ...loopAt })));
        }}
      >
        <SettingRow title="All day" hint="Off: only between the hours below.">
          <Switch on={allDay} onChange={setAllDay} label="All day" />
        </SettingRow>
        <SettingRow title="Hours" hint={allDay ? "Any time of day." : "From the first to the last minute they may start in."}>
          <span className={`inline-flex items-center gap-2 text-sm ${allDay ? "opacity-50" : ""}`}>
            <input type="time" value={from} onChange={(e) => setFrom(e.target.value)} disabled={allDay} className="w-32 px-2 py-1.5 text-sm tabnum" aria-label="From" />
            <span className="text-muted">to</span>
            <input type="time" value={to} onChange={(e) => setTo(e.target.value)} disabled={allDay} className="w-32 px-2 py-1.5 text-sm tabnum" aria-label="To" />
          </span>
        </SettingRow>
        <SettingRow title="Days" hint="The days of the week they may run on." stack>
          <div className="flex flex-wrap gap-1.5" role="group" aria-label="Days">
            {WEEKDAY_NAMES.map((n, d) => (
              <label key={n} className={`chip ${days.includes(d) ? "chip-on" : ""}`}>
                <input
                  type="checkbox"
                  className="sr-only"
                  checked={days.includes(d)}
                  onChange={(e) => setDays((ds) => (e.target.checked ? [...ds, d].sort() : ds.filter((x) => x !== d)))}
                />
                {n.slice(0, 3)}
              </label>
            ))}
          </div>
        </SettingRow>
        <SettingRow title="Morning review at" hint="Each working day. It waits for the hours above.">
          <input type="time" value={reviewAt} onChange={(e) => setReviewAt(e.target.value)} className="w-32 px-2 py-1.5 text-sm tabnum" aria-label="Morning review at" />
        </SettingRow>
        <SettingRow title="Daily planning loop" hint="The day's plan, the midday check and the night's data guard — each working day at its own hour, paused automations or not and outside their hours too." stack>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
            {([["planAt", "Plan"], ["checkAt", "Check"], ["guardAt", "Guard"]] as const).map(([key, label]) => (
              <label key={key} className="inline-flex items-center gap-2">
                {label} <input type="time" value={loopAt[key]} onChange={(e) => setLoopAt({ ...loopAt, [key]: e.target.value })} className="w-32 px-2 py-1.5 text-sm tabnum" />
              </label>
            ))}
          </div>
        </SettingRow>
        <SaveBar msg={r.msg} pending={r.pending} disabled={!allDay && (!from || !to)} />
      </form>
    </SectionCard>
  );
}

function SchedulerCard({ clock }: { clock: SchedulerStatus }) {
  const r = useRun();
  const failing = clock.lastJobRuns.find((x) => x.status !== "succeeded");
  return (
    <SectionCard
      icon={PlugZap}
      title="Scheduler"
      description={clock.serverCron ? "The app's own server calls it every minute, so automations run with the app closed." : clock.scheduled ? "The database calls the app every minute through the day and every quarter hour in the small hours, so automations run with the app closed." : "Without it, automations run only while the app is open somewhere."}
      end={<span className={`pill ${clock.scheduled ? "pill-ok" : "pill-warn"}`}>{clock.scheduled ? "On time" : "Not set up"}</span>}
    >
      {(clock.lastTickAt || clock.outdated || failing || clock.error) && (
        <div className="text-sm space-y-1 mb-3">
          {clock.lastTickAt && <p className="text-muted">Last tick {when(clock.lastTickAt)}.</p>}
          {clock.outdated && <p className="text-warn-fg font-semibold">Set up again once: the clock still ticks every minute all night and never clears its run log.</p>}
          {failing && <p className="text-bad-fg font-semibold">Last run {failing.status}{failing.message ? ` — ${failing.message}` : ""}</p>}
          {clock.error && <p className="text-bad-fg font-semibold">{clock.error}</p>}
        </div>
      )}
      {!clock.serverCron && <div className="flex flex-wrap gap-2 items-center">
        <button
          type="button"
          className={`btn btn-sm ${clock.scheduled ? "btn-secondary" : "btn-primary"}`}
          disabled={r.pending}
          onClick={() => (!clock.scheduled || confirm("Set the scheduler up again? It gets a new secret; the old one stops at once.")) && r.run(() => setupAutomationClock())}
        >
          {r.pending ? "Working…" : clock.scheduled ? "Set up again" : "Set up"}
        </button>
        {clock.scheduled && (
          <button type="button" className="btn btn-sm btn-ghost" disabled={r.pending} onClick={() => confirm("Remove the scheduler? Automations will then run only while the app is open.") && r.run(() => removeAutomationClock())}>
            Remove
          </button>
        )}
        <Note msg={r.msg} />
      </div>}
    </SectionCard>
  );
}

// ---- People ----

// the people's heads sort and filter like a spreadsheet's
const PEOPLE_COLS: SheetCols<AiAdminUser> = {
  person: (u) => `${u.name} ${u.email}`,
  access: (u) => (u.isOwner ? "Always" : u.enabled ? "On" : "Off"),
  dailyCap: (u) => (u.isOwner ? null : u.dailyUsd),
  monthlyCap: (u) => (u.isOwner ? null : u.monthlyUsd),
  today: (u) => u.spentToday,
  month: (u) => u.spent,
  questions: (u) => u.questions,
  rights: (u) => (u.isOwner ? "Everything" : `${u.aiKeys.length} right${u.aiKeys.length === 1 ? "" : "s"}`),
};

function PeopleCard({ data }: { data: AiAdminData }) {
  const [onlyActive, setOnlyActive] = useState(true);
  const rows = useMemo(() => data.users.filter((u) => !onlyActive || u.active), [data.users, onlyActive]);
  const sheet = useSheet(rows, PEOPLE_COLS);
  return (
    <SectionCard
      icon={Users}
      title="Who may use it"
      description="Each person's access, their own caps, and what the assistant may do for them — never more than they may do themselves."
      padded={false}
      end={
        <label className="chip">
          <input type="checkbox" className="sr-only" checked={onlyActive} onChange={(e) => setOnlyActive(e.target.checked)} />
          {onlyActive ? "Active only" : "Everyone"}
        </label>
      }
    >
      <TableFrame sheet={sheet} className="@container border-t">
        <table className="w-full min-w-[880px]">
          <thead>
            <tr>
              <th className="text-start ps-4 md:ps-5">Person<SheetButton col="person" name="Person" /></th>
              <th className="text-start">Access<SheetButton col="access" name="Access" /></th>
              <th className="text-start">Daily cap<SheetButton col="dailyCap" name="Daily cap" /></th>
              <th className="text-start">Monthly cap<SheetButton col="monthlyCap" name="Monthly cap" /></th>
              <th className="text-end">Today<SheetButton col="today" name="Spent today" /></th>
              <th className="text-end">This month<SheetButton col="month" name="Spent this month" /></th>
              <th className="text-end">Questions<SheetButton col="questions" name="Questions" /></th>
              <th className="text-end pe-4 md:pe-5">What it may do<SheetButton col="rights" name="What it may do" /></th>
            </tr>
          </thead>
          <tbody>
            {sheet.rows.map((u) => <PersonRow key={u.id} u={u} />)}
          </tbody>
        </table>
      </TableFrame>
    </SectionCard>
  );
}

function PersonRow({ u }: { u: AiAdminUser }) {
  const r = useRun();
  const [rights, setRights] = useState(false);
  const shownKeys = u.isOwner ? u.aiKeys.filter((k) => permDef(k)?.notify || permDef(k)?.optIn) : u.aiKeys;
  const [on, setOn] = useState(u.enabled);
  const [usd, setUsd] = useState(usdInput(u.monthlyUsd));
  const [dayUsd, setDayUsd] = useState(usdInput(u.dailyUsd));
  const dirty = (Number(usd) || 0) !== u.monthlyUsd || (Number(dayUsd) || 0) !== u.dailyUsd;
  const save = (enabled: boolean, okText: string) => r.run(() => setAiUserAccess(fd({ userId: String(u.id), enabled: String(enabled), usd, dayUsd })), okText);
  const saveCaps = () => dirty && save(on, "Saved.");
  return (
    <>
      <tr className={u.active ? "" : "opacity-60"}>
        <td className="ps-4 md:ps-5">
          <div className="font-semibold flex items-center gap-1.5">
            <span className="truncate">{u.name}</span>
            {u.isOwner && <IconTag kind="owner" />}
            {!u.active && <IconTag kind="inactive" />}
          </div>
          <div className="text-xs text-muted ltr truncate max-w-[16rem] mx-auto">{u.email}</div>
          <Note msg={r.msg} />
        </td>
        {u.isOwner ? (
          <td colSpan={3} className="text-xs text-muted">Always — the plant&apos;s limits apply</td>
        ) : (
          <>
            <td>
              <Switch
                size="sm"
                on={on}
                disabled={r.pending}
                label={`AI for ${u.name}`}
                onChange={(next) => {
                  setOn(next);
                  save(next, next ? "Opened." : "Closed.");
                }}
              />
            </td>
            <td><UsdInput value={dayUsd} onChange={setDayUsd} label={`${u.name}'s daily cap in dollars`} onEnter={saveCaps} /></td>
            <td>
              <span className="inline-flex items-center gap-2">
                <UsdInput value={usd} onChange={setUsd} label={`${u.name}'s monthly cap in dollars`} onEnter={saveCaps} />
                {dirty && <button type="button" className="btn btn-primary btn-sm" disabled={r.pending} onClick={saveCaps}>{r.pending ? "…" : "Save"}</button>}
              </span>
            </td>
          </>
        )}
        <td className="text-end tabnum">
          {usdText(u.spentToday)}
          {u.dailyUsd > 0 && <span className="text-xs text-muted"> / {usdText(u.dailyUsd)}</span>}
        </td>
        <td className="text-end tabnum">
          {usdText(u.spent)}
          {u.monthlyUsd > 0 && <span className="text-xs text-muted"> / {usdText(u.monthlyUsd)}</span>}
        </td>
        <td className="text-end tabnum" title={u.lastAt ? `Last asked ${when(u.lastAt)}` : undefined}>{u.questions || "—"}</td>
        <td className="text-end pe-4 md:pe-5">
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => setRights((v) => !v)} aria-expanded={rights}>
            {u.isOwner ? "Everything" : `${shownKeys.length} right${shownKeys.length === 1 ? "" : "s"}${u.aiBlocked.length ? ` · ${u.aiBlocked.length} kept off` : ""}`}
            <ChevronDown size={14} className={`transition-transform ${rights ? "rotate-180" : ""}`} aria-hidden />
          </button>
        </td>
      </tr>
      {rights && (
        <tr>
          <td colSpan={8} className="cell-panel !p-0 bg-surface-2/50">
            {/* as wide as the frame shows and held in view: the table scrolls sideways under it on a narrow screen */}
            <div className="sticky start-0 w-[100cqw] px-4 md:px-5">
              <RightsEditor u={u} onDone={() => setRights(false)} />
            </div>
          </td>
        </tr>
      )}
    </>
  );
}

/** "AI — the simulator" → "The simulator". */
const rightLabel = (label: string) => {
  const t = label.replace(/^AI — /, "");
  return t.charAt(0).toUpperCase() + t.slice(1);
};

/** What the assistant may do for one person — never more than they may do
 *  themselves: each change also needs their own permission for it. */
function RightsEditor({ u, onDone }: { u: AiAdminUser; onDone: () => void }) {
  const r = useRun();
  const [keys, setKeys] = useState<Set<string>>(() => new Set(u.aiKeys));
  const [blocked, setBlocked] = useState<Set<string>>(() => new Set(u.aiBlocked));
  const groups = u.isOwner ? AI_PERM_GROUPS.filter((g) => g.title === "Choices") : AI_PERM_GROUPS;
  const toggle = (k: string, on: boolean) =>
    setKeys((s) => {
      const n = new Set(s);
      if (on) n.add(k);
      else n.delete(k);
      return n;
    });
  return (
    <div className="py-3 space-y-3">
      {!u.enabled && !u.isOwner && <p className="text-xs font-semibold text-warn-fg">The assistant is closed to {u.name} — these apply once it is opened.</p>}
      {u.isOwner && <p className="text-xs text-muted">You hold every right; only your own choices are here.</p>}
      {/* the long list takes two thirds, its items in columns; the short groups stack beside it — no empty boxes */}
      <div className={`grid grid-cols-1 gap-3 items-start ${groups.length > 1 ? "lg:grid-cols-3" : ""}`}>
        {groups.slice(0, 1).map((g) =>
          u.isOwner ? (
            <RightsGroup key={g.title} title={g.title} keys={g.keys} on={keys} onToggle={toggle} />
          ) : (
            <KindsWithRights key={g.title} u={u} kinds={g.keys} on={keys} onToggle={toggle} blocked={blocked} onBlocked={setBlocked} />
          ),
        )}
        {groups.length > 1 && (
          <div className="space-y-3">
            {groups.slice(1).map((g) => <RightsGroup key={g.title} title={g.title} keys={g.keys} on={keys} onToggle={toggle} />)}
          </div>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-xs text-muted">Never more than {u.isOwner ? "you" : u.name} may do on the app — each change also needs that permission.</span>
        <Note msg={r.msg} />
        <button type="button" className="btn btn-sm btn-ghost ms-auto" onClick={onDone} disabled={r.pending}>Close</button>
        <button
          type="button"
          className="btn btn-primary btn-sm"
          disabled={r.pending}
          onClick={() => {
            const f = new FormData();
            f.set("userId", String(u.id));
            for (const k of keys) f.append("keys", k);
            // a right kept off is stored as its block; the owner keeps every right
            if (!u.isOwner) for (const k of blocked) if (u.ownRights.includes(k)) f.append("keys", aiBlockKey(k));
            r.run(() => setAiUserRights(f));
          }}
        >
          <Save size={14} aria-hidden /> {r.pending ? "Saving…" : "Save"}
        </button>
      </div>
    </div>
  );
}

/** One group of the assistant's keys, as ticks. */
function RightsGroup({ title, keys, on, onToggle }: { title: string; keys: readonly string[]; on: Set<string>; onToggle: (k: string, on: boolean) => void }) {
  return (
    <fieldset className="border rounded-lg p-3 bg-surface">
      <legend className="px-1 filter-label">{title}</legend>
      {keys.map((k) => {
        const d = permDef(k);
        return (
          <label key={k} className="flex items-start gap-2 text-sm cursor-pointer py-0.5" title={d?.desc}>
            <input type="checkbox" checked={on.has(k)} onChange={(e) => onToggle(k, e.target.checked)} className="mt-0.5" />
            <span className="font-semibold">{rightLabel(d?.label ?? k)}</span>
          </label>
        );
      })}
    </fieldset>
  );
}

/** Why a kind of change lists none of the person's rights. */
const NO_RIGHTS_NOTE: Record<string, string> = {
  "ai.act.dashboards": "Needs no right of its own.",
  "ai.act.stores": "Needs no right of its own — deleting rows or a table also needs Deletions.",
  "ai.act.delete": "Covers every kind above — always waits for an approval.",
};

/** One list: each kind of change the assistant may make, and under it the
 *  person's own rights it works through (AI_AREA_RIGHTS). The kind's tick
 *  lets it act there at all; a right's tick lets it use that right for them
 *  — unticked, it is kept off it everywhere (ai.off.<key>), so a right shown
 *  under two kinds is the same tick in both. */
function KindsWithRights({ u, kinds, on, onToggle, blocked, onBlocked }: { u: AiAdminUser; kinds: readonly string[]; on: Set<string>; onToggle: (k: string, on: boolean) => void; blocked: Set<string>; onBlocked: (s: Set<string>) => void }) {
  const own = new Set(u.ownRights);
  const held = (ks: readonly string[]) => ks.filter((k) => own.has(k));
  const apart = held(AI_RIGHTS_APART);
  // in use: not kept off, and under a ticked kind (or one no kind works through)
  const reachable = new Set([...apart, ...kinds.filter((k) => on.has(k)).flatMap((k) => AI_AREA_RIGHTS[k] ?? [])]);
  const inUse = u.ownRights.filter((k) => !blocked.has(k) && reachable.has(k)).length;
  const setRights = (ks: readonly string[], use: boolean) => {
    const n = new Set(blocked);
    for (const k of ks) if (use) n.delete(k); else n.add(k);
    onBlocked(n);
  };
  // under an unticked kind a right stays tickable (to set it ahead), dimmed: the kind is off
  const right = (k: string, kindOn: boolean) => {
    const d = permDef(k);
    return (
      <label key={k} className={`flex items-start gap-2 text-sm py-0.5 cursor-pointer ${kindOn ? "" : "text-muted"}`} title={d?.desc}>
        <input type="checkbox" checked={!blocked.has(k)} onChange={(e) => setRights([k], e.target.checked)} className="mt-0.5" />
        <span>{d?.label ?? k}</span>
      </label>
    );
  };
  return (
    <fieldset className="border rounded-lg p-3 bg-surface lg:col-span-2">
      <legend className="px-1 filter-label">Changes it may prepare</legend>
      <div className="flex flex-wrap items-center gap-2 pb-2">
        <span className="flex-1 min-w-[12rem] text-xs text-muted">
          {u.ownRights.length === 0
            ? `${u.name} holds no rights on Users & Permissions — the assistant can only read for them.`
            : `Under each kind, ${u.name}'s own rights it may use: ${inUse} of ${u.ownRights.length}. A right under two kinds is one tick; one under an unticked kind is not used.`}
        </span>
        {u.ownRights.length > 0 && (
          <span className="inline-flex gap-1 ms-auto">
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setRights(u.ownRights, true)}>All rights</button>
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setRights(u.ownRights, false)}>None</button>
          </span>
        )}
      </div>
      {/* columns that fill top to bottom: a short kind sits under a long one, never beside a gap */}
      <div className="sm:columns-2 gap-6">
        {kinds.map((k) => {
          const d = permDef(k);
          const needs = AI_AREA_RIGHTS[k] ?? [];
          const rights = held(needs);
          // a kind that works through rights the person holds none of: nothing to tick — its stored key is kept as it is
          if (needs.length > 0 && rights.length === 0) {
            return (
              <div key={k} className="break-inside-avoid mb-2 ps-6 text-muted" title={d?.desc}>
                <div className="text-sm py-0.5">{rightLabel(d?.label ?? k)}</div>
                <p className="text-xs">None of {u.name}&apos;s rights.</p>
              </div>
            );
          }
          const active = on.has(k);
          return (
            <div key={k} className="break-inside-avoid mb-2">
              <label className="flex items-start gap-2 text-sm cursor-pointer py-0.5" title={d?.desc}>
                <input type="checkbox" checked={active} onChange={(e) => onToggle(k, e.target.checked)} className="mt-0.5" />
                <span className="font-semibold">{rightLabel(d?.label ?? k)}</span>
              </label>
              {rights.length > 0 ? (
                <div className="ps-6">{rights.map((rk) => right(rk, active))}</div>
              ) : (
                NO_RIGHTS_NOTE[k] && <p className="ps-6 text-xs text-muted">{NO_RIGHTS_NOTE[k]}</p>
              )}
            </div>
          );
        })}
        {apart.length > 0 && (
          <div className="break-inside-avoid mb-2">
            <div className="text-sm font-semibold py-0.5">Reads and tasks</div>
            <div className="ps-6">{apart.map((rk) => right(rk, true))}</div>
          </div>
        )}
      </div>
    </fieldset>
  );
}

// ---- Activity ----

const CHANGE_TONE: Record<string, string> = {
  proposed: "pill-info",
  executing: "pill-muted",
  executed: "pill-ok",
  failed: "pill-bad",
  rejected: "pill-muted",
  stale: "pill-warn",
  expired: "pill-muted",
  undone: "pill-muted",
};

/** Every change the assistant prepared or made, newest first. */
function ChangesCard({ data }: { data: AiAdminData }) {
  const [status, setStatus] = useState("");
  const rows = data.changes.filter((c) => !status || c.status === status);
  return (
    <SectionCard
      icon={ListChecks}
      title="Changes by the assistant"
      description="Everything it prepared or made, newest first — in a chat or by an automation."
      padded={false}
      end={
        <select value={status} onChange={(e) => setStatus(e.target.value)} className="ctl" aria-label="Filter by status">
          <option value="">Status: All</option>
          {Object.keys(CHANGE_TONE).map((s) => <option key={s} value={s}>{s}</option>)}
        </select>
      }
    >
      {rows.length === 0 ? (
        <EmptyState compact icon={ListChecks} title={data.changes.length === 0 ? "No changes yet" : "None with that status"} />
      ) : (
        <ul className="divide-y max-h-[640px] overflow-y-auto border-t">
          {rows.map((c) => (
            <li key={c.id} className="px-4 md:px-5 py-2.5">
              <div className="text-sm font-semibold flex flex-wrap items-center gap-1.5" dir="auto">
                <span className="truncate">{c.title}</span>
                <span className={`pill ${CHANGE_TONE[c.status] ?? "pill-muted"} text-[11px]`}>{c.status}</span>
                {c.risk === "destructive" && <IconTag kind="deletion" />}
                {c.auto && <IconTag kind="auto" />}
                {c.automationId && <span className="pill pill-muted text-[11px]">automation #{c.automationId}</span>}
              </div>
              <div className="text-xs text-muted truncate" dir="auto" title={c.summary}>{c.summary}</div>
              <div className="text-[11px] text-muted tabnum">
                #{c.id} · {c.who} · {when(c.at)}
                {c.error && <span className="text-bad-fg"> · {c.error}</span>}
              </div>
            </li>
          ))}
        </ul>
      )}
    </SectionCard>
  );
}

function RecentCard({ data }: { data: AiAdminData }) {
  return (
    <SectionCard icon={Activity} title="Latest questions" description="What people asked it, what each answer cost, and how long it took." padded={false}>
      {data.recent.length === 0 ? (
        <EmptyState compact icon={MessageSquare} title="No questions yet" />
      ) : (
        <ul className="divide-y max-h-[640px] overflow-y-auto border-t">
          {data.recent.map((r) => (
            <li key={r.id} className="px-4 md:px-5 py-2.5 flex items-start gap-3">
              <div className="flex-1 min-w-0">
                <div className="text-sm truncate" dir="auto" title={r.question}>{r.question}</div>
                <div className="text-[11px] text-muted tabnum">
                  {r.who} · {when(r.at)} · {aiModel(r.model).label}
                  {r.queries > 0 && ` · ${r.queries} look-up${r.queries === 1 ? "" : "s"}`}
                  {r.totalMs !== null && <span title={r.firstTokenMs !== null ? `First word after ${durationText(r.firstTokenMs)}` : "No answer text was written"}> · {durationText(r.totalMs)}{r.firstTokenMs !== null && ` (first word ${durationText(r.firstTokenMs)})`}</span>}
                  {r.running && <span className="text-warn-fg"> · running</span>}
                  {r.error && <span className="text-bad-fg"> · {r.error}</span>}
                </div>
              </div>
              <div className="text-sm font-semibold tabnum shrink-0" title={`${r.tokens.toLocaleString("en")} tokens`}>{usdText(r.costUsd)}</div>
            </li>
          ))}
        </ul>
      )}
    </SectionCard>
  );
}
