"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Flag, Save } from "lucide-react";
import { FLAG_STATES, FLAG_STATE_LABEL, type FlagKey, type FlagState } from "@/lib/domain/flags";
import { formatDateTime } from "@/lib/domain/format";
import { setFeatureFlag } from "@/app/admin/flags/actions";
import { Note, SectionCard, SettingRow } from "@/components/primitives";
import { FilterSelect } from "@/components/FilterControls";
import { Badge } from "@/components/Badge";
import { LiftedBar } from "@/components/LiftedBar";

// Admin → Feature flags (ADR 0029): each registered flag in a card — what it does, who it is on for (off, the owner,
// chosen accounts, everyone), a note, and who changed it last. Saved one flag at a time; Change history keeps each.

export interface FlagAdminRow {
  key: FlagKey;
  label: string;
  description: string;
  issue: number;
  kind: "rollout" | "switch";
  removeBy: string | null;
  state: FlagState;
  userIds: number[];
  note: string;
  updatedBy: string | null;
  updatedAt: string | null;
}

export interface FlagAdminAccount {
  id: number;
  name: string;
}

const STATE_OPTIONS = FLAG_STATES.map((s) => ({ value: s, label: FLAG_STATE_LABEL[s] }));
const STATE_TONE = { off: "neutral", owner: "info", users: "warning", all: "success" } as const;

export function FlagsAdmin({ flags, accounts }: { flags: FlagAdminRow[]; accounts: FlagAdminAccount[] }) {
  const on = flags.filter((f) => f.state !== "off").length;
  return (
    <div className="space-y-4">
      <h1 className="sr-only">Feature flags</h1>
      <LiftedBar className="page-head">
        <span className="pill pill-muted">{on} of {flags.length} on</span>
      </LiftedBar>
      <div className="max-w-3xl space-y-4">
        {flags.map((f) => <FlagCard key={f.key} flag={f} accounts={accounts} />)}
      </div>
    </div>
  );
}

function FlagCard({ flag, accounts }: { flag: FlagAdminRow; accounts: FlagAdminAccount[] }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [state, setState] = useState<FlagState>(flag.state);
  const [picked, setPicked] = useState<ReadonlySet<number>>(new Set(flag.userIds));
  const [note, setNote] = useState(flag.note);
  const ids = [...picked].sort((a, b) => a - b);
  const dirty = state !== flag.state || note.trim() !== flag.note || ids.join(",") !== flag.userIds.join(",");

  const toggle = (id: number) =>
    setPicked((s) => {
      const next = new Set(s);
      if (!next.delete(id)) next.add(id);
      return next;
    });

  const save = () => {
    setMsg(null);
    const fd = new FormData();
    fd.set("key", flag.key);
    fd.set("state", state);
    fd.set("userIds", ids.join(","));
    fd.set("note", note);
    start(async () => {
      try {
        const r = await setFeatureFlag(fd);
        setMsg(r.ok ? { ok: true, text: r.message ?? "Saved." } : { ok: false, text: r.error ?? "Failed." });
        if (r.ok) router.refresh();
      } catch {
        setMsg({ ok: false, text: "The request failed — refresh the page and try again." });
      }
    });
  };

  return (
    <SectionCard
      icon={Flag}
      title={flag.label}
      description={flag.description}
      end={
        <>
          <Badge tone={STATE_TONE[flag.state]}>{FLAG_STATE_LABEL[flag.state]}</Badge>
          <Badge tone="neutral" title={flag.kind === "switch" ? "A lasting switch" : `A rollout, removed by ${flag.removeBy}`}>
            {flag.kind === "switch" ? "Switch" : `Until ${flag.removeBy}`} · #{flag.issue}
          </Badge>
        </>
      }
    >
      <SettingRow title="Who has it" hint="The owner is always in once it is on for anyone.">
        <FilterSelect label="On for" value={state} onChange={(v) => setState(v as FlagState)} options={STATE_OPTIONS} required disabled={pending} />
      </SettingRow>
      {state === "users" && (
        <SettingRow title="Accounts" hint={accounts.length ? "Tick who has it besides the owner." : "There is no other active account."} stack>
          <div className="flex flex-wrap gap-1.5" role="group" aria-label={`Accounts with ${flag.label}`}>
            {accounts.map((a) => (
              <label key={a.id} className={`chip ${picked.has(a.id) ? "chip-on" : ""}`}>
                <input type="checkbox" className="sr-only" checked={picked.has(a.id)} onChange={() => toggle(a.id)} disabled={pending} />
                {a.name}
              </label>
            ))}
          </div>
        </SettingRow>
      )}
      <SettingRow title="Note" hint="Why it is in this state — kept in Change history." stack>
        <input type="text" value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} aria-label={`Note on ${flag.label}`} className="w-full px-2.5 py-1.5 text-base sm:text-sm" disabled={pending} />
      </SettingRow>
      <div className="flex flex-wrap items-center gap-3 pt-3">
        <span className="text-xs text-muted">
          {flag.updatedBy ? `Last change by ${flag.updatedBy}${flag.updatedAt ? `, ${formatDateTime(flag.updatedAt)}` : ""}` : "Never set — off"}
        </span>
        <Note msg={msg} />
        <button type="button" className="btn btn-primary btn-sm ms-auto" onClick={save} disabled={!dirty || pending}>
          <Save size={14} aria-hidden /> {pending ? "Saving…" : "Save"}
        </button>
      </div>
    </SectionCard>
  );
}
