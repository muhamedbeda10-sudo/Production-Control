"use client";

import { useMemo, useState, useSyncExternalStore, useTransition, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { Activity, Bot, Cpu, Gauge, History, KeyRound, MessageSquare, PlugZap, Save, Settings2, Users } from "lucide-react";
import { AI_CALLS_RANGE, AI_CHAT_KEEP_MAX_DAYS, AI_EFFORTS, AI_EFFORT_LABEL, AI_MODELS, aiModel, usdText, type AiEffort, type AiModelDef } from "@/lib/domain/ai";
import { durationText, formatDateTime, formatFigure } from "@/lib/domain/format";
import { setAiChatKeep, setAiEnabled, setAiLimits, setAiModel, setAiUserAccess, testAi } from "@/app/admin/ai/actions";
import type { Result } from "@/lib/domain/result";
import { EmptyState, Note, SectionCard, SettingRow, Switch, Tabs } from "@/components/primitives";
import { toneAt } from "@/lib/domain/tones";
import { Meter } from "@/components/Meter";
import { SheetButton, useSheet, TableFrame } from "@/components/DataTable";
import type { SheetCols } from "@/lib/domain/sheet";
import { IconTag } from "@/components/Badge";
import { LiftedBar } from "@/components/LiftedBar";

// The owner's page for the AI assistant — a plain chat that reads the plant's
// data and answers, with tables and charts, and changes nothing. The figures
// for the day and the month across the top, then its settings in sections —
// down the side on a wide screen, as tabs on a small one. General (the key,
// the switch that opens it to the team, how long chats are kept), Models (the chat's model and
// effort, for everyone), Limits (the plant's caps per day and month, steps
// per question), People (who may use it, each one's caps and spend) and
// Activity (what it was asked).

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
}

export interface AiAdminData {
  /** Whether the server has ANTHROPIC_API_KEY set. */
  hasKey: boolean;
  enabled: boolean;
  /** The chat's model and effort, for everyone. */
  chat: { model: string; effort: string };
  plantCap: number;
  plantDayCap: number;
  maxCalls: number;
  /** How long a chat is kept after it was last used, in days; 0 = every chat until its owner deletes it. */
  chatKeepDays: number;
  plantSpent: number;
  plantQuestions: number;
  plantSpentToday: number;
  plantQuestionsToday: number;
  lastMonthSpent: number;
  updatedBy: string | null;
  users: AiAdminUser[];
  recent: { id: number; at: string; who: string; question: string; model: string; queries: number; tokens: number; costUsd: number; error: string | null; running: boolean; totalMs: number | null; firstTokenMs: number | null }[];
}

type Msg = { ok: boolean; text: string } | null;

/** Runs one server action: pending while it runs, its answer under the control, the page re-read when it worked. */
function useRun() {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<Msg>(null);
  /** Runs an action that answers the sentence to show (empty: `okText`, if any). */
  const run = (fn: () => Promise<Result<string>>, okText?: string, after?: () => void) => {
    setMsg(null);
    start(async () => {
      try {
        const r = await fn();
        setMsg(r.ok ? (r.data || okText ? { ok: true, text: r.data || okText! } : null) : { ok: false, text: r.error });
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
          if (e.key === "Enter" && !e.nativeEvent.isComposing && onEnter) {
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
  { id: "general", label: "General", desc: "The key, open to the team, chat history", icon: Settings2 },
  { id: "models", label: "Models", desc: "Which Claude, how hard it thinks", icon: Cpu },
  { id: "limits", label: "Limits", desc: "Spend caps, steps per question", icon: Gauge },
  { id: "people", label: "People", desc: "Access, caps and spend", icon: Users },
  { id: "activity", label: "Activity", desc: "What it was asked", icon: Activity },
] as const;
type SectionId = (typeof SECTIONS)[number]["id"];

function subscribeHash(cb: () => void) {
  window.addEventListener("hashchange", cb);
  return () => window.removeEventListener("hashchange", cb);
}

export function AiAdmin({ data }: { data: AiAdminData }) {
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
      {/* no name on screen — the screen reader still hears it; the page's state sits in the top bar */}
      <h1 className="sr-only">AI settings</h1>
      <LiftedBar className="page-head">
        <span className={`pill ${data.enabled ? "pill-ok" : "pill-muted"}`}>{data.enabled ? "Open to the team" : "Only you"}</span>
        {data.updatedBy && <span className="text-xs text-muted ms-auto">Last change by {data.updatedBy}</span>}
      </LiftedBar>

      <div className="kpi-strip kpi-strip-ai">
        <Kpi label="This month" value={usdText(data.plantSpent)} sub={data.plantCap > 0 ? `of ${usdText(data.plantCap)}` : "no monthly cap"} share={data.plantCap > 0 ? data.plantSpent / data.plantCap : null} />
        <Kpi label="Today" value={usdText(data.plantSpentToday)} sub={data.plantDayCap > 0 ? `of ${usdText(data.plantDayCap)} · ${data.plantQuestionsToday} question${data.plantQuestionsToday === 1 ? "" : "s"}` : `${data.plantQuestionsToday} question${data.plantQuestionsToday === 1 ? "" : "s"} · no daily cap`} share={data.plantDayCap > 0 ? data.plantSpentToday / data.plantDayCap : null} />
        <Kpi label="Last month" value={usdText(data.lastMonthSpent)} />
        <Kpi label="Questions" value={String(data.plantQuestions)} sub={data.plantQuestions > 0 ? `${usdText(data.plantSpent / data.plantQuestions)} each` : "none yet"} />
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
            <div className="max-w-3xl">
              <ChatModelCard current={data.chat} />
            </div>
          )}
          {section === "limits" && <LimitsCard data={data} />}
          {section === "people" && <PeopleCard data={data} />}
          {section === "activity" && <RecentCard data={data} />}
        </div>
      </div>
    </div>
  );
}

// ---- General ----

function GeneralSection({ data }: { data: AiAdminData }) {
  const team = useRun();
  return (
    <>
      <KeyCard data={data} />
      <SectionCard icon={Bot} title="Assistant" description="It reads the plant's data and answers — with tables and charts — and changes nothing. Who exactly may use it, and each one's caps, is under People.">
        <SwitchRow
          title="Open to the team"
          hint="Off: only you can use it. The people it is open to keep their settings for when it opens again."
          on={data.enabled}
          pending={team.pending}
          msg={team.msg}
          onChange={(v) => team.run(() => setAiEnabled(fd({ on: String(v) })))}
        />
      </SectionCard>
      <ChatKeepCard days={data.chatKeepDays} />
    </>
  );
}

/** How long chats are kept — every chat until its owner deletes it, unless the owner sets a number of days. */
function ChatKeepCard({ days }: { days: number }) {
  const r = useRun();
  const [value, setValue] = useState(days > 0 ? String(days) : "");
  const dirty = value.trim() !== (days > 0 ? String(days) : "");
  return (
    <SectionCard
      icon={History}
      title="Chat history"
      description="Kept until each person deletes their own chats — unless you set a number of days here."
      end={<span className={`pill ${days > 0 ? "pill-warn" : "pill-muted"}`}>{days > 0 ? `${days} day${days === 1 ? "" : "s"}` : "Kept"}</span>}
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          r.run(() => setAiChatKeep(fd({ days: value })));
        }}
      >
        <SettingRow
          title="Keep chats for"
          hint="Empty: every chat is kept. A number: a chat nobody used for that many days is deleted once an hour — pinned chats are kept, and what every chat cost stays under Activity."
        >
          <span className="inline-flex items-center gap-1.5">
            <input
              type="number"
              inputMode="numeric"
              min={1}
              max={AI_CHAT_KEEP_MAX_DAYS}
              step={1}
              value={value}
              onChange={(e) => setValue(e.target.value)}
              placeholder="forever"
              aria-label="Keep chats for this many days"
              className={`w-28 tabnum ${INPUT}`}
            />
            <span className="text-sm text-muted">days</span>
          </span>
        </SettingRow>
        <SaveBar msg={r.msg} pending={r.pending} disabled={!dirty} />
      </form>
    </SectionCard>
  );
}

function KeyCard({ data }: { data: AiAdminData }) {
  const test = useRun();
  const status = data.hasKey ? <span className="pill pill-ok">Set on the server</span> : <span className="pill pill-bad">Not set</span>;
  return (
    <SectionCard
      icon={KeyRound}
      title="Claude API key"
      description="Read from the server's ANTHROPIC_API_KEY setting — it is never shown or kept in the app."
      end={status}
    >
      <div className="flex flex-wrap items-center gap-2">
        {!data.hasKey && <p className="text-sm text-muted flex-1 min-w-0">Set ANTHROPIC_API_KEY on the server and restart the app.</p>}
        <button type="button" className="btn btn-secondary btn-sm ms-auto" disabled={test.pending} onClick={() => test.run(() => testAi())} title="Checks the key, and that the database login is read-only">
          <PlugZap size={14} aria-hidden /> {test.pending ? "Testing…" : "Test"}
        </button>
      </div>
      {test.msg && (
        <div className="mt-2">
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
    <span className={`model-price tabnum ltr ${className}`} title="US dollars per million tokens — in / out">
      <span className="model-price-value">${m.inUsd} / ${m.outUsd}</span>
      <span className="model-price-unit">per 1M tokens</span>
    </span>
  );
}

/** The chat's model and effort — one for everyone; nobody picks one beside the box. */
function ChatModelCard({ current }: { current: { model: string; effort: string } }) {
  const r = useRun();
  const [model, setModel] = useState(current.model);
  const [effort, setEffort] = useState<AiEffort>((AI_EFFORTS as readonly string[]).includes(current.effort) ? (current.effort as AiEffort) : "medium");
  const dirty = model !== current.model || effort !== current.effort;
  return (
    <SectionCard
      icon={MessageSquare}
      title="Chat"
      description="Answers the questions people ask it — one model and effort for everyone; nobody picks one beside the box."
      end={<span className="text-xs text-muted whitespace-nowrap">{aiModel(current.model).label} · {AI_EFFORT_LABEL[current.effort as AiEffort] ?? current.effort}</span>}
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          r.run(() => setAiModel(fd({ model, effort })));
        }}
      >
        <fieldset className="min-w-0">
          <legend className="filter-label mb-2">Model</legend>
          <div className="space-y-1.5">
            {AI_MODELS.map((m) => (
              <label key={m.id} className={`option ${model === m.id ? "option-on" : ""}`}>
                <input type="radio" name="model-chat" value={m.id} checked={model === m.id} onChange={() => setModel(m.id)} className="sr-only" />
                <span className="option-radio" aria-hidden />
                <span className="flex-1 min-w-0">
                  <span className="block text-sm font-bold">{m.label}</span>
                  <span className="block text-xs text-muted">{m.note}</span>
                </span>
                <ModelPrice m={m} className="shrink-0" />
              </label>
            ))}
          </div>
        </fieldset>
        <fieldset className="mt-4 min-w-0">
          <legend className="filter-label mb-2">Effort</legend>
          <div className="segmented segmented-fit w-full">
            {AI_EFFORTS.map((e) => (
              <button key={e} type="button" onClick={() => setEffort(e)} aria-pressed={effort === e}>
                {AI_EFFORT_LABEL[e]}
              </button>
            ))}
          </div>
          <p className="text-xs text-muted mt-2">{EFFORT_HINT[effort]}</p>
        </fieldset>
        <p className="explain text-xs text-muted mt-3">Extra-high and max effort get half again the look-ups. Every answer says which model wrote it.</p>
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
        <SettingRow title="Steps per question" hint={<>{AI_CALLS_RANGE.min}–{AI_CALLS_RANGE.max} look-ups before it must answer. More steps answer harder questions, and cost more.</>}>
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
};

function PeopleCard({ data }: { data: AiAdminData }) {
  const [onlyActive, setOnlyActive] = useState(true);
  const rows = useMemo(() => data.users.filter((u) => !onlyActive || u.active), [data.users, onlyActive]);
  const sheet = useSheet(rows, PEOPLE_COLS);
  return (
    <SectionCard
      icon={Users}
      title="Who may use it"
      description="Each person's access, their own caps, and what they spent."
      padded={false}
      end={
        <label className="chip">
          <input type="checkbox" className="sr-only" checked={onlyActive} onChange={(e) => setOnlyActive(e.target.checked)} />
          {onlyActive ? "Active only" : "Everyone"}
        </label>
      }
    >
      <TableFrame sheet={sheet} className="border-t">
        <table className="w-full min-w-[760px]">
          <thead>
            <tr>
              <th className="text-start ps-4 md:ps-5">Person<SheetButton col="person" name="Person" /></th>
              <th className="text-start">Access<SheetButton col="access" name="Access" /></th>
              <th className="text-start">Daily cap<SheetButton col="dailyCap" name="Daily cap" /></th>
              <th className="text-start">Monthly cap<SheetButton col="monthlyCap" name="Monthly cap" /></th>
              <th className="text-end">Today<SheetButton col="today" name="Spent today" /></th>
              <th className="text-end">This month<SheetButton col="month" name="Spent this month" /></th>
              <th className="text-end pe-4 md:pe-5">Questions<SheetButton col="questions" name="Questions" /></th>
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
  const [on, setOn] = useState(u.enabled);
  const [usd, setUsd] = useState(usdInput(u.monthlyUsd));
  const [dayUsd, setDayUsd] = useState(usdInput(u.dailyUsd));
  const dirty = (Number(usd) || 0) !== u.monthlyUsd || (Number(dayUsd) || 0) !== u.dailyUsd;
  const save = (enabled: boolean, okText: string) => r.run(() => setAiUserAccess(fd({ userId: String(u.id), enabled: String(enabled), usd, dayUsd })), okText);
  const saveCaps = () => dirty && save(on, "Saved.");
  return (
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
      <td className="text-end tabnum pe-4 md:pe-5" title={u.lastAt ? `Last asked ${when(u.lastAt)}` : undefined}>{u.questions || "—"}</td>
    </tr>
  );
}

// ---- Activity ----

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
                <div className="text-label text-muted tabnum">
                  {r.who} · {when(r.at)} · {aiModel(r.model).label}
                  {r.queries > 0 && ` · ${r.queries} look-up${r.queries === 1 ? "" : "s"}`}
                  {r.totalMs !== null && <span title={r.firstTokenMs !== null ? `First word after ${durationText(r.firstTokenMs)}` : "No answer text was written"}> · {durationText(r.totalMs)}{r.firstTokenMs !== null && ` (first word ${durationText(r.firstTokenMs)})`}</span>}
                  {r.running && <span className="text-warn-fg"> · running</span>}
                  {r.error && <span className="text-bad-fg"> · {r.error}</span>}
                </div>
              </div>
              <div className="text-sm font-semibold tabnum shrink-0" title={`${formatFigure(r.tokens)} tokens`}>{usdText(r.costUsd)}</div>
            </li>
          ))}
        </ul>
      )}
    </SectionCard>
  );
}
