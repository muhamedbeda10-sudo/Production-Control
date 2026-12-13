"use client";

import { useState, useTransition } from "react";
import { KeyRound, Plug, Plus, ShieldCheck, Trash2, UserCheck, UserX, UserPlus } from "lucide-react";
import { PERM_ALERTS, parsePerms, permDef } from "@/lib/domain/permissions";
import { TABS, parseHiddenTabs } from "@/lib/domain/tabs";
import { ACCESS_AREAS, AREA_PERM_KEYS, accessItemHint, areaCount, rightsHeld, unplacedArea, type AccessArea, type AccessItem } from "@/lib/domain/accessAreas";
import { createUser, updateUserPerms, setUserActive, resetUserPassword, deleteUser } from "./actions";
import { Modal, ModalSection } from "@/components/Modal";
import { PageHead } from "@/components/ui";
import { IconButton, Input, Note, Select, Checkbox } from "@/components/primitives";
import { SheetButton, TableFrame, useSheet } from "@/components/DataTable";
import { useConfirm } from "@/components/dialogs";
import type { SheetCols } from "@/lib/domain/sheet";
import { Avatar } from "@/components/UserMenu";
import { usdText } from "@/lib/domain/ai";
import { whatsappText } from "@/lib/domain/whatsapp";
import { formatDate } from "@/lib/domain/format";
import { Badge, IconTag } from "@/components/Badge";
import { ApiTokensModal, type TokenRow } from "./ApiTokens";

// The accounts as one table: who, their standing, the rights and screens
// they have, the assistant, and what to do with each — the permissions (a
// popup of their own), a new password, deactivating, deleting.
// Each account is ticked on its own — there are no roles. Its permissions
// are laid out area by area (lib/domain/accessAreas.ts): a card per part of
// the app, what the person sees there beside what they may change there.

interface Row {
  id: number;
  email: string;
  name: string;
  isAdmin: boolean;
  isOwner: boolean;
  perms: string;
  hiddenTabs: string;
  active: boolean;
  createdAt: Date;
  /** Their WhatsApp number (digits with the country code): its messages reach the assistant as them (ADR 0064). */
  whatsapp: string | null;
  /** The AI assistant: may they use it, their monthly allowance, this month's spend. */
  ai: { enabled: boolean; monthlyUsd: number; spent: number };
  /** Its API tokens (ADR 0076), newest first. */
  tokens: TokenRow[];
  /** One of them works now. */
  apiActive: boolean;
}

/** One account's ticks while the form is open. */
interface Access {
  perms: Set<string>;
  hidden: Set<string>;
}

const fromStored = (a: { perms: string; hiddenTabs: string }): Access => ({ perms: parsePerms(a.perms), hidden: parseHiddenTabs(a.hiddenTabs) });
const toggled = <T,>(set: Set<T>, v: T): Set<T> => {
  const next = new Set(set);
  if (!next.delete(v)) next.add(v);
  return next;
};

const standingOf = (u: Pick<Row, "isOwner" | "isAdmin">) => (u.isOwner ? "Owner" : u.isAdmin ? "Admin" : "Standard");
/** How many screens are switched off for an account. */
const hiddenOf = (u: Pick<Row, "hiddenTabs">) => parseHiddenTabs(u.hiddenTabs).size;
/** The rights an account holds — the owner holds every one, ticked or not. */
const rightsOf = (u: Pick<Row, "isOwner" | "perms">) => (u.isOwner ? AREA_PERM_KEYS.length : rightsHeld(parsePerms(u.perms)));

// the accounts' heads sort and filter like a spreadsheet's
const USER_COLS: SheetCols<Row> = {
  person: (u) => `${u.name} ${u.email}`,
  standing: standingOf,
  rights: { get: rightsOf, text: (v) => `${v}` },
  status: (u) => (u.active ? "Active" : "Deactivated"),
  screens: { get: hiddenOf, text: (v) => (v ? `${v} hidden` : "All") },
  ai: (u) => `${u.isOwner ? "Always" : u.ai.enabled ? "On" : "Off"}${u.whatsapp ? " · WhatsApp" : ""}${u.apiActive ? " · API" : ""}`,
  added: { get: (u) => u.createdAt, text: (v) => (v instanceof Date ? formatDate(v) : "") },
};

// every screen and key has a box: what no area holds yet shows in a card of its own
const OTHER = unplacedArea();
const AREAS: AccessArea[] = OTHER ? [...ACCESS_AREAS, OTHER] : ACCESS_AREAS;

/** One column of a card's boxes: the screens (name "tabs") or the keys (name "perms"). */
function Boxes({ items, name, kind, isOn, onToggle }: { items: AccessItem[]; name: "tabs" | "perms"; kind: "see" | "edit"; isOn: (id: string) => boolean; onToggle: (id: string) => void }) {
  return (
    <div className="space-y-1.5">
      {items.map((i) => (
        <Checkbox key={i.id} title={accessItemHint(i, kind)} label={<span className="font-semibold">{i.label}</span>} name={name} value={i.id} checked={isOn(i.id)} onChange={() => onToggle(i.id)} />
      ))}
    </div>
  );
}

/** One area's card: the screens the person sees there (ticked is shown)
 *  beside the keys they hold there (ticked may change it). */
function AreaCard({ area, access, setAccess }: { area: AccessArea; access: Access; setAccess: (fn: (a: Access) => Access) => void }) {
  const n = areaCount(area, access.perms, access.hidden);
  const setSee = (on: boolean) => setAccess((a) => {
    const hidden = new Set(a.hidden);
    for (const i of area.see) { if (on) hidden.delete(i.id); else hidden.add(i.id); }
    return { ...a, hidden };
  });
  return (
    <fieldset className="border rounded-lg px-3 pb-3 pt-1 min-w-0">
      <legend className="px-1.5 filter-label">{area.title}</legend>
      {area.hint && <p className="text-xs text-muted mb-1.5">{area.hint}</p>}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-3">
        <div role="group" aria-label={`${area.title} — sees`}>
          <div className="flex items-center justify-between gap-2 mb-1">
            <span className="field-label">Sees <span className="tabnum">· {n.see}/{area.see.length}</span></span>
            <span className="flex gap-1">
              <button type="button" className="btn btn-sm btn-ghost" onClick={() => setSee(true)} aria-label={`All — show every ${area.title} screen`}>All</button>
              <button type="button" className="btn btn-sm btn-ghost" onClick={() => setSee(false)} aria-label={`None — hide every ${area.title} screen`}>None</button>
            </span>
          </div>
          <Boxes items={area.see} name="tabs" kind="see" isOn={(id) => !access.hidden.has(id)} onToggle={(id) => setAccess((a) => ({ ...a, hidden: toggled(a.hidden, id) }))} />
        </div>
        <div role="group" aria-label={`${area.title} — can change`}>
          <div className="flex items-center min-h-7 mb-1">
            <span className="field-label">Can change <span className="tabnum">· {n.edit}/{area.edit.length}</span></span>
          </div>
          <Boxes items={area.edit} name="perms" kind="edit" isOn={(id) => access.perms.has(id)} onToggle={(id) => setAccess((a) => ({ ...a, perms: toggled(a.perms, id) }))} />
        </div>
      </div>
    </fieldset>
  );
}

/** The notifications — a person's own alerts, not access rights. */
function AlertsCard({ perms, onToggle }: { perms: Set<string>; onToggle: (k: string) => void }) {
  return (
    <fieldset className="border rounded-lg px-3 pb-3 pt-1 min-w-0 lg:col-span-2">
      <legend className="px-1.5 filter-label">Notifications</legend>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-2">
        {PERM_ALERTS.map((k) => (
          <Checkbox key={k} label={<span className="font-semibold">{permDef(k)?.label ?? k}</span>} hint={permDef(k)?.desc} name="perms" value={k} checked={perms.has(k)} onChange={() => onToggle(k)} />
        ))}
      </div>
    </fieldset>
  );
}

/** A popup form's last row, kept in sight at the bottom however long the form. */
function FormFooter({ msg, children }: { msg: { ok: boolean; text: string } | null; children: React.ReactNode }) {
  return (
    <div className="modal-actions">
      <Note msg={msg} />
      {children}
    </div>
  );
}

/** An account's whole access on its form: Admin and the assistant on one
 *  row with "Copy from" (another account's rights and screens as a start),
 *  then a card per area and the notifications. */
function AccessFields({ initial, others, owner, ai, whatsapp, admin: adminDefault = false }: {
  initial: Access;
  /** The account's WhatsApp number as kept (null = none). */
  whatsapp: string | null;
  /** The other accounts, to copy rights and screens from. */
  others: Row[];
  owner?: boolean;
  ai: Row["ai"] | null;
  admin?: boolean;
}) {
  const [access, setAccess] = useState<Access>(initial);
  // another account's rights and screens as this one's — its notifications stay its own
  const copyFrom = (id: number) => {
    const from = others.find((u) => u.id === id);
    if (!from) return;
    const theirs = fromStored(from);
    setAccess((a) => ({
      perms: new Set([...[...a.perms].filter((k) => !AREA_PERM_KEYS.includes(k)), ...AREA_PERM_KEYS.filter((k) => from.isOwner || theirs.perms.has(k))]),
      hidden: theirs.hidden,
    }));
  };
  const seen = TABS.filter((t) => !access.hidden.has(t.id)).length;
  return (
    <div className="space-y-3">
      <input type="hidden" name="tabsForm" value="1" />
      <div className="flex flex-wrap items-start gap-x-8 gap-y-3 border rounded-lg p-3 bg-surface-2">
        {owner ? (
          <p className="text-sm flex-1 min-w-60 self-center"><span className="font-bold">Owner</span> <span className="text-muted">— holds every right; the screens and notifications are yours to tick.</span></p>
        ) : (
          <>
            <div className="text-sm">
              <span className="field-label">Standing</span>
              <AdminCheck
                defaultChecked={adminDefault}
                label="Admin"
                // an admin starts with every access right; untick what this one does not do
                onTick={() => setAccess((a) => ({ ...a, perms: new Set([...a.perms, ...AREA_PERM_KEYS]) }))}
              />
            </div>
            {others.length > 0 && (
              <label className="block text-sm flex-1 min-w-52 max-w-xs">
                <span className="field-label">Copy from</span>
                <Select
                  value=""
                  title="Start from another account's rights and screens — then tick what differs. Nothing is linked: a later change to that account does not follow here."
                  onChange={(e) => { if (e.currentTarget.value) copyFrom(Number(e.currentTarget.value)); }}
                >
                  <option value="">Another account&apos;s rights and screens…</option>
                  {others.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
                </Select>
              </label>
            )}
          </>
        )}
        <AiNote ai={ai} owner={owner} />
        <WhatsappField number={whatsapp} />
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
        <span className="text-muted tabnum">
          {rightsHeld(access.perms)} of {AREA_PERM_KEYS.length} rights · {seen === 0 ? <span className="text-warn-fg font-semibold">no screen open</span> : `${seen} of ${TABS.length} screens`}
        </span>
        <span className="flex flex-wrap items-center gap-1 text-xs">
          <span className="text-muted me-1">All screens:</span>
          <button type="button" className="btn btn-sm btn-ghost" onClick={() => setAccess((a) => ({ ...a, hidden: new Set() }))}>Show all</button>
          <button type="button" className="btn btn-sm btn-ghost" onClick={() => setAccess((a) => ({ ...a, hidden: new Set(TABS.map((t) => t.id)) }))}>Hide all</button>
        </span>
      </div>
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3 items-start">
        {AREAS.map((area) => <AreaCard key={area.id} area={area} access={access} setAccess={setAccess} />)}
        {PERM_ALERTS.length > 0 && <AlertsCard perms={access.perms} onToggle={(k) => setAccess((a) => ({ ...a, perms: toggled(a.perms, k) }))} />}
      </div>
    </div>
  );
}

/** The assistant is managed on its own page — access, caps and what it may
 *  do for this person. */
function AiNote({ ai, owner }: { ai: Row["ai"] | null; owner?: boolean }) {
  return (
    <div className="text-sm">
      <span className="field-label">AI assistant</span>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 py-1.5">
        <span className={ai?.enabled || owner ? "text-ok-fg font-semibold" : "text-muted"}>
          {owner ? "Always on" : ai?.enabled ? `On${ai.monthlyUsd > 0 ? ` · ${usdText(ai.monthlyUsd)}/month` : ""}` : "Off"}
        </span>
        <a href="/admin/ai#people" className="underline text-brand-ink font-semibold">Manage on AI settings</a>
      </div>
    </div>
  );
}

/** The account's WhatsApp number: a message from it to the factory's number reaches the assistant as this person,
 *  with their rights (ADR 0064). Saved with the permissions. */
function WhatsappField({ number }: { number: string | null }) {
  return (
    <label className="block text-sm min-w-52 max-w-xs">
      <span className="field-label">WhatsApp number</span>
      <Input
        name="whatsapp"
        type="tel"
        inputMode="tel"
        autoComplete="off"
        defaultValue={number ? whatsappText(number) : ""}
        placeholder="+966 5x xxx xxxx"
        className="ltr"
        title="With the country code. Their messages to the factory's WhatsApp number reach the assistant as them, with their rights. Empty = none."
      />
    </label>
  );
}

/** The admin switch: user management, Settings and the admin pages. Ticking
 *  it ticks every access right (not the notifications) — an admin starts
 *  with everything and the owner unticks what this one does not do. */
function AdminCheck({ defaultChecked, label, onTick }: { defaultChecked?: boolean; label: string; onTick: () => void }) {
  return (
    <label className="flex items-center gap-2 text-sm cursor-pointer py-1.5" title="Manages accounts, Settings and the admin pages. Everything else follows the ticks below.">
      <input
        type="checkbox"
        name="isAdmin"
        defaultChecked={defaultChecked}
        onChange={(e) => { if (e.currentTarget.checked) onTick(); }}
      />
      <span className="font-bold">{label}</span>
      <span className="text-muted text-xs">accounts, Settings, admin pages</span>
    </label>
  );
}

function useAction() {
  const [pending, startTransition] = useTransition();
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  /** `okText` may read the action's answer. */
  function run<R extends { ok: boolean; error?: string }>(fn: (fd: FormData) => Promise<R>, fd: FormData, okText: string | ((res: R) => string), after?: () => void) {
    startTransition(async () => {
      const res = await fn(fd);
      const text = res.ok ? (typeof okText === "string" ? okText : okText(res)) : res.error ?? "Failed.";
      setMsg({ ok: res.ok, text });
      if (res.ok) after?.();
    });
  }
  return { pending, msg, run, setMsg };
}

function UserRow({ user, myId, others }: { user: Row; myId: number; others: Row[] }) {
  const [expanded, setExpanded] = useState(false);
  const [showReset, setShowReset] = useState(false);
  const [showTokens, setShowTokens] = useState(false);
  const perms = useAction();
  const pw = useAction();
  const act = useAction();
  const del = useAction();
  const [confirm, confirmDialog] = useConfirm();
  const hidden = hiddenOf(user);
  const me = user.id === myId;
  const rights = rightsOf(user);

  const toggleActive = () => {
    const fd = new FormData();
    fd.set("id", String(user.id));
    fd.set("active", user.active ? "false" : "true");
    act.run(setUserActive, fd, user.active ? "Deactivated." : "Reactivated.");
  };
  const remove = async () => {
    if (!(await confirm({
      title: `Delete ${user.name} permanently?`,
      body: "They are signed out at once; their settings and assistant conversations go with the account, and it cannot be recovered. An account with assistant changes behind it is refused: deactivate it instead.",
      items: [user.email],
      confirmLabel: "Delete account",
      danger: true,
    }))) return;
    const fd = new FormData();
    fd.set("id", String(user.id));
    del.run(deleteUser, fd, "Account deleted.");
  };

  return (
    <>
      <tr className={user.active ? "" : "opacity-60"}>
        <td className="ps-4">
          <div className="flex items-center gap-3 min-w-0">
            <Avatar id={user.id} name={user.name} size={32} />
            <div className="min-w-0">
              <div className="font-semibold flex flex-wrap items-center gap-x-1.5">
                <span className="truncate">{user.name}</span>
                {me && <IconTag kind="you" />}
              </div>
              <div className="text-xs text-muted ltr truncate">{user.email}</div>
            </div>
          </div>
          <Note msg={act.msg} className="mt-1" />
          <Note msg={del.msg} className="mt-1" />
        </td>
        <td data-label="Standing" className="text-sm">
          {user.isOwner || user.isAdmin ? <span className="font-semibold">{standingOf(user)}</span> : <span className="text-muted">Standard</span>}
        </td>
        <td data-label="Rights" className="text-sm tabnum whitespace-nowrap" title={user.isOwner ? "The owner holds every right" : `${rights} of ${AREA_PERM_KEYS.length} rights ticked`}>
          {rights} / {AREA_PERM_KEYS.length}
        </td>
        <td data-label="Screens" className="text-sm tabnum whitespace-nowrap" title={hidden >= TABS.length ? "Every screen is closed: the account sees nothing until screens are ticked" : hidden ? `${hidden} screen${hidden === 1 ? "" : "s"} switched off` : "Every screen"}>
          {hidden >= TABS.length ? <span className="text-warn-fg font-semibold">None open</span> : <>{TABS.length - hidden} / {TABS.length}</>}
        </td>
        <td data-label="AI assistant" className="text-sm whitespace-nowrap" title={user.ai.enabled && !user.isOwner ? `Spent ${usdText(user.ai.spent)} this month` : undefined}>
          {user.isOwner ? (
            <span className="text-muted">Always</span>
          ) : user.ai.enabled ? (
            <span className="text-ok-fg font-semibold">On{user.ai.monthlyUsd > 0 ? <span className="text-muted font-normal"> · {usdText(user.ai.monthlyUsd)}/mo</span> : null}</span>
          ) : (
            <span className="text-muted">Off</span>
          )}
          {user.whatsapp && <span className="block text-xs text-muted ltr" title="Their WhatsApp messages reach the assistant as them">WhatsApp {whatsappText(user.whatsapp)}</span>}
          {user.apiActive && <span className="block text-xs text-muted" title="A program works the app as them through its API">API token</span>}
        </td>
        <td data-label="Status">{user.active ? <Badge tone="success">Active</Badge> : <Badge tone="danger">Deactivated</Badge>}</td>
        <td data-label="Added" className="text-sm text-muted tabnum whitespace-nowrap">{formatDate(user.createdAt)}</td>
        <td className="text-end pe-4">
          <div className="inline-flex items-center gap-1">
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => setExpanded(true)}>
              <ShieldCheck size={14} aria-hidden /> Permissions
            </button>
            <button type="button" className="icon-btn icon-btn-md" onClick={() => setShowReset(true)} title="Reset the password" aria-label={`Reset ${user.name}'s password`}>
              <KeyRound size={16} />
            </button>
            <button type="button" className="icon-btn icon-btn-md" onClick={() => setShowTokens(true)} title="API tokens: a program works the app as this account" aria-label={`${user.name}'s API tokens`}>
              <Plug size={16} />
            </button>
            {!me && (
              <button
                type="button"
                className="icon-btn icon-btn-md"
                disabled={act.pending}
                onClick={toggleActive}
                title={user.active ? "Deactivate — they can no longer sign in" : "Reactivate"}
                aria-label={user.active ? `Deactivate ${user.name}` : `Reactivate ${user.name}`}
              >
                {user.active ? <UserX size={16} /> : <UserCheck size={16} />}
              </button>
            )}
            {!me && (
              <IconButton icon={Trash2} label={`Delete ${user.name}`} size="md" danger disabled={del.pending} onClick={remove} />
            )}
            {confirmDialog}
          </div>
        </td>
      </tr>

      {showReset && (
        <Modal icon={KeyRound} tone="people" title="Reset password" sub={`${user.name} · ${user.email}`} onClose={() => setShowReset(false)} busy={pw.pending} width="max-w-lg">
          <form
            className="flex flex-wrap items-center gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              pw.run(resetUserPassword, new FormData(e.currentTarget), "Password changed — their old sessions were signed out.", () => setShowReset(false));
            }}
          >
            <input type="hidden" name="id" value={user.id} />
            <ModalSection title="New password">
            <Input name="password" type="text" autoComplete="new-password" autoCapitalize="none" spellCheck={false} required minLength={8} placeholder="New password (min 8 chars)" className="max-w-xs ltr" />
            </ModalSection>
            <button type="submit" disabled={pw.pending} className="btn btn-primary btn-sm">Save password</button>
            <Note msg={pw.msg} />
          </form>
        </Modal>
      )}

      {showTokens && <ApiTokensModal user={user} tokens={user.tokens} onClose={() => setShowTokens(false)} />}

      {expanded && (
        <Modal icon={ShieldCheck} tone="people" title={`Permissions — ${user.name}`} sub={user.email} onClose={() => setExpanded(false)} busy={perms.pending} width="max-w-5xl">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              perms.run(updateUserPerms, new FormData(e.currentTarget), "Permissions saved.");
            }}
          >
            <input type="hidden" name="id" value={user.id} />
            {/* read as the server reads them: an old key shows as the one it became */}
            <ModalSection title="What they see and may change">
            <AccessFields initial={fromStored(user)} others={others} owner={user.isOwner} ai={user.ai} whatsapp={user.whatsapp} admin={user.isAdmin} />
            </ModalSection>
            <FormFooter msg={perms.msg}>
              <button type="button" className="btn btn-sm btn-ghost" onClick={() => setExpanded(false)} disabled={perms.pending}>Close</button>
              <button type="submit" disabled={perms.pending} className="btn btn-primary btn-sm">Save permissions</button>
            </FormFooter>
          </form>
        </Modal>
      )}
    </>
  );
}

export function UsersManager({ users, myId }: { users: Row[]; myId: number }) {
  const create = useAction();
  const [showCreate, setShowCreate] = useState(false);
  const active = users.filter((u) => u.active).length;

  return (
    <div>
      <PageHead
        title="Users & Permissions"
        sub={`${active} active account${active === 1 ? "" : "s"}${users.length > active ? ` · ${users.length - active} deactivated` : ""}`}
        actions={
          <button type="button" className="btn btn-primary btn-sm" onClick={() => setShowCreate(true)}>
            <Plus size={14} aria-hidden /> Add account
          </button>
        }
      >
        <span className="text-sm text-muted tabnum">
          {`${active} active${users.length > active ? ` · ${users.length - active} deactivated` : ""}`}
        </span>
      </PageHead>

      {showCreate && (
        <Modal icon={UserPlus} tone="people" title="Add account" onClose={() => setShowCreate(false)} busy={create.pending} width="max-w-5xl">
          <form
            className="space-y-3"
            onSubmit={(e) => {
              e.preventDefault();
              create.run(createUser, new FormData(e.currentTarget), "Account created.", () => setShowCreate(false));
            }}
          >
            <ModalSection title="The account">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <label className="block text-sm">
                <span className="field-label">Name</span>
                <Input name="name" required placeholder="e.g. Ahmed — Welding" />
              </label>
              <label className="block text-sm">
                <span className="field-label">Email (Gmail)</span>
                <Input name="email" type="email" required className="ltr" placeholder="person@gmail.com" />
              </label>
              <label className="block text-sm">
                <span className="field-label">Password (min 8)</span>
                <Input name="password" type="text" autoComplete="new-password" autoCapitalize="none" spellCheck={false} required minLength={8} className="ltr" placeholder="give them this password" />
              </label>
            </div>
            </ModalSection>
            <ModalSection
              title="What they see and may change"
              hint="A new account starts closed: every screen off and no rights. Tick the screens and rights this person needs (or copy them from another account); with none ticked they see only a “No screens open to your account” page."
            >
            <AccessFields initial={{ perms: new Set(), hidden: new Set(TABS.map((t) => t.id)) }} others={users} ai={null} whatsapp={null} />
            </ModalSection>
            <FormFooter msg={create.msg}>
              <button type="button" className="btn btn-sm btn-ghost" onClick={() => setShowCreate(false)} disabled={create.pending}>Cancel</button>
              <button type="submit" disabled={create.pending} className="btn btn-primary btn-sm">Create account</button>
            </FormFooter>
          </form>
        </Modal>
      )}

      <AccountsTable users={users} myId={myId} />
    </div>
  );
}

function AccountsTable({ users, myId }: { users: Row[]; myId: number }) {
  const sheet = useSheet(users, USER_COLS);
  return (
    <TableFrame sheet={sheet}>
        <table className="table-cards w-full min-w-[960px]">
          <thead>
            <tr>
              <th className="text-start ps-4">Person<SheetButton col="person" name="Person" /></th>
              <th className="text-start">Standing<SheetButton col="standing" name="Standing" /></th>
              <th className="text-start">Rights<SheetButton col="rights" name="Rights" /></th>
              <th className="text-start">Screens<SheetButton col="screens" name="Screens" /></th>
              <th className="text-start">AI assistant<SheetButton col="ai" name="AI assistant" /></th>
              <th className="text-start">Status<SheetButton col="status" name="Status" /></th>
              <th className="text-start">Added<SheetButton col="added" name="Added" /></th>
              <th className="text-end pe-4">Actions</th>
            </tr>
          </thead>
          <tbody>
            {sheet.rows.map((u) => <UserRow key={u.id} user={u} myId={myId} others={users.filter((o) => o.id !== u.id)} />)}
          </tbody>
        </table>
    </TableFrame>
  );
}
