"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import type { ApiToken } from "@prisma/client";
import { Copy, KeyRound, Plus, ShieldCheck, Trash2, UserCheck, UserX } from "lucide-react";
import { Badge, Button, Checkbox, DataTable, Dialog, Empty, Facts, Field, IconButton, Notice, Permissions, Section, Select, SidePanel, Status, TextInput, useConfirm, useToast, type Column } from "hadi-ui";
import { DataPage } from "hadi-ui/templates";
import { createUser, deleteUser, makeUserApiToken, resetUserPassword, revokeUserApiToken, setUserActive, updateUserPerms } from "@/app/admin/users/actions";
import { useAddress } from "@/components/pages/useAddress";
import { useLinksAsk } from "@/components/pages/useLinksAsk";
import { useUnsaved } from "@/components/useUnsaved";
import { ACCESS_AREAS, AREA_PERM_KEYS, accessItemHint, rightsHeld, unplacedArea } from "@/lib/domain/accessAreas";
import { API_TOKEN_DAYS, apiTokenState, type ApiTokenState } from "@/lib/domain/apiTokens";
import { formatDate, formatDateTime, formatFigure } from "@/lib/domain/format";
import { parsePerms } from "@/lib/domain/permissions";
import { TABS, parseHiddenTabs } from "@/lib/domain/tabs";
import { useSteps } from "@/components/pages/useSteps";
import { PartSign } from "@/components/pages/PartSign";
import { Strip } from "@/components/pages/strip/Strip";

/** A token as Users lists it: never its hash. */
export type TokenRow = Omit<ApiToken, "hash" | "userId">;
export interface Account { id: number; email: string; name: string; isAdmin: boolean; isOwner: boolean; perms: string; hiddenTabs: string; active: boolean; createdAt: Date; tokens: TokenRow[]; apiActive: boolean }

const MIN_PASSWORD = 8, LOST = "Not saved: check your connection and try again.";
const OTHER = unplacedArea(), AREAS = OTHER ? [...ACCESS_AREAS, OTHER] : ACCESS_AREAS; // every page and right has a box
const standingOf = (u: Account) => (u.isOwner ? "Owner" : u.isAdmin ? "Admin" : "Person");
const pagesOf = (u: Account) => TABS.length - parseHiddenTabs(u.hiddenTabs).size;
const rightsOf = (u: Account) => (u.isOwner ? AREA_PERM_KEYS.length : rightsHeld(parsePerms(u.perms)));
const TOKEN: Record<ApiTokenState, { tone: "success" | "unknown" | "danger"; word: string }> = { active: { tone: "success", word: "Works" }, expired: { tone: "unknown", word: "Ended" }, revoked: { tone: "danger", word: "Stopped" } };
type Answer = { ok: true } | { ok: false; error: string };
const formOf = (o: Record<string, string | readonly string[]>) => { const fd = new FormData(); for (const [k, v] of Object.entries(o)) for (const x of Array.isArray(v) ? v : [v as string]) fd.append(k, x); return fd; };

/** The accounts (the owner's page alone): what each sees and may change, its password and its API tokens. An account is
 *  ticked on its own: there are no roles. */
export function UsersView({ users, me, now }: { users: Account[]; me: number; now: string }) {
  const router = useRouter(), toast = useToast(), [confirm, dialog] = useConfirm(), [busy, start] = useTransition(), [error, setError] = useState("");
  const [q, setQ] = useAddress("q"), [openId, setOpenId] = useAddress("account"), [form, setForm] = useState<"add" | "access" | "password" | null>(null), [fresh, setFresh] = useState(false);
  const needle = q.trim().toLowerCase(), rows = users.filter((u) => !needle || `${u.name} ${u.email}`.toLowerCase().includes(needle)), open = users.find((u) => String(u.id) === openId);
  const run = (act: () => Promise<Answer>, said: string, after?: () => void) => start(async () => {
    const r = await act().catch(() => ({ ok: false as const, error: LOST }));
    setError(r.ok ? "" : r.error);
    if (r.ok) { toast(said); after?.(); router.refresh(); }
  });
  const remove = async (u: Account) => {
    if (await confirm({ title: `Delete ${u.name} for good?`, body: `${u.email} is signed out at once and its settings go with it; it cannot come back. An account with changes behind it is refused: close it instead.`, confirm: "Delete the account", danger: true })) run(() => deleteUser(formOf({ id: String(u.id) })), "The account is deleted", () => setOpenId(""));
  };
  const close = async (u: Account) => {
    if (!u.active || await confirm({ title: `Close the account of ${u.name}?`, body: "They are signed out and cannot sign in; the account and its rights stay, and it can be opened again.", confirm: "Close it" })) run(() => setUserActive(formOf({ id: String(u.id), active: u.active ? "false" : "true" })), u.active ? "The account is closed" : "The account is open again");
  };
  // a new token is shown once: leaving its account asks first
  const show = async (id: string) => {
    if (fresh && id !== openId && !(await confirm({ title: "Leave the new token?", body: "It is not shown again. Copy it first, or stop it and make another.", confirm: "Leave it", danger: true }))) return;
    setFresh(false); setError(""); setOpenId(id);
  };
  const columns: Column<Account>[] = [
    { id: "name", header: "Who", mark: () => <PartSign of="people" size={30} />, width: 260, pinned: true, value: (u) => u.name, cell: (u) => <span className="new-two"><b>{u.name}{u.id === me && <> <Badge>You</Badge></>}</b><span className="hd-muted">{u.email}</span></span> },
    { id: "standing", header: "Standing", width: 100, value: standingOf },
    { id: "status", header: "Account", width: 110, value: (u) => (u.active ? "Open" : "Closed"), cell: (u) => <Status tone={u.active ? "success" : "unknown"}>{u.active ? "Open" : "Closed"}</Status> },
    { id: "pages", header: "Pages it sees", kind: "number", width: 130, of: () => TABS.length, value: pagesOf, cell: (u) => `${pagesOf(u)} of ${TABS.length}` },
    { id: "rights", header: "Rights it holds", kind: "number", width: 135, of: () => AREA_PERM_KEYS.length, value: rightsOf, cell: (u) => `${rightsOf(u)} of ${AREA_PERM_KEYS.length}` },
    { id: "api", header: "API", width: 120, value: (u) => (u.apiActive ? "Has a token" : null) },
    { id: "added", header: "Added", kind: "date", width: 115, value: (u) => new Date(u.createdAt).toISOString(), cell: (u) => formatDate(u.createdAt) },
  ];
  const { onShown, steps } = useSteps(open && String(open.id), (id) => void show(id));
  return (
    <>
      {dialog}
      <DataPage title="Users"
        strip={<><Strip label="Users" views={<b className="new-name">Users</b>} find={{ label: "Search the accounts", placeholder: "Name or email", value: q, onChange: setQ }} on={needle ? 1 : 0} onClear={() => setQ("")}
          actions={<Button variant="main" icon={<Plus size={16} aria-hidden />} onClick={() => setForm("add")}>Add an account</Button>} />
          {error && <div className="new-says"><Notice tone="danger">{error}</Notice></div>}</>}
        table={<div className="new-list"><DataTable fill full phone="cards" name="setup-users" label="Accounts" noun={{ one: "account", other: "accounts" }} columns={columns} rows={rows} rowKey={(u) => String(u.id)} onOpen={(u) => void show(String(u.id))} onShown={onShown} openKey={open ? String(open.id) : null} empty={<Empty title="No account matches" action={<Button onClick={() => setQ("")}>Clear the search</Button>}>Another word may find it.</Empty>} /></div>}
        panel={open && <SidePanel panelKey={String(open.id)} steps={steps} title={open.name} sub={open.email} onClose={() => void show("")}>
          <div className="new-change">
            <Facts items={[{ label: "Standing", value: standingOf(open) }, { label: "Account", value: open.active ? "Open" : "Closed: cannot sign in" }, { label: "Sees", value: `${pagesOf(open)} of ${TABS.length} pages` }, { label: "May change", value: `${rightsOf(open)} of ${AREA_PERM_KEYS.length} rights` }]} />
            <div className="new-answers">
              <Button variant="main" icon={<ShieldCheck size={16} aria-hidden />} onClick={() => setForm("access")}>What it sees and may change</Button>
              <Button icon={<KeyRound size={16} aria-hidden />} onClick={() => setForm("password")}>New password</Button>
              {open.id !== me && <Button disabled={busy} icon={open.active ? <UserX size={16} aria-hidden /> : <UserCheck size={16} aria-hidden />} onClick={() => void close(open)}>{open.active ? "Close the account" : "Open it again"}</Button>}
              {open.id !== me && <Button variant="quiet" disabled={busy} icon={<Trash2 size={16} aria-hidden />} onClick={() => void remove(open)}>Delete</Button>}
            </div>
            <Tokens key={open.id} of={open} now={new Date(now)} onNew={setFresh} />
          </div>
        </SidePanel>} />
      {form === "add" && <AccountForm others={users} onClose={() => setForm(null)} onSaved={(said) => { setForm(null); toast(said); router.refresh(); }} />}
      {form === "access" && open && <AccountForm of={open} others={users.filter((u) => u.id !== open.id)} onClose={() => setForm(null)} onSaved={(said) => { setForm(null); toast(said); router.refresh(); }} />}
      {form === "password" && open && <PasswordForm of={open} onClose={() => setForm(null)} onSaved={(said) => { setForm(null); toast(said); router.refresh(); }} />}
    </>
  );
}

const sees = (id: string) => `see:${id}`, may = (id: string) => `may:${id}`;

/** An account made, or what it sees and may change. A page not ticked is hidden; the owner holds every right, so for the
 *  owner only the pages are ticked. */
function AccountForm({ of, others, onClose, onSaved }: { of?: Account; others: Account[]; onClose: () => void; onSaved: (said: string) => void }) {
  const [first] = useState(() => ({ name: "", email: "", password: "", admin: of?.isAdmin ?? false, perms: [...parsePerms(of?.perms ?? "")], hidden: [...parseHiddenTabs(of ? of.hiddenTabs : TABS.map((t) => t.id).join(","))] }));
  const [v, setV] = useState(first), [error, setError] = useState(""), [busy, start] = useTransition(), dirty = JSON.stringify(v) !== JSON.stringify(first);
  useUnsaved(dirty && "The account typed here");
  const set = (part: Partial<typeof first>) => setV((o) => ({ ...o, ...part }));
  const name = of?.name ?? (v.name.trim() || "New account"), shown = TABS.length - v.hidden.length;
  const copy = (id: string) => {
    const from = others.find((u) => String(u.id) === id);
    if (!from) return;
    const theirs = parsePerms(from.perms);
    set({ perms: [...v.perms.filter((k) => !AREA_PERM_KEYS.includes(k)), ...AREA_PERM_KEYS.filter((k) => from.isOwner || theirs.has(k))], hidden: [...parseHiddenTabs(from.hiddenTabs)] });
  };
  const tick = (act: string, on: boolean) => {
    const id = act.slice(4), without = (l: string[]) => l.filter((x) => x !== id);
    if (act.startsWith("see:")) set({ hidden: on ? without(v.hidden) : [...without(v.hidden), id] }); else set({ perms: on ? [...without(v.perms), id] : without(v.perms) });
  };
  const need = of ? (dirty ? "" : "Nothing is changed yet") : !v.name.trim() ? "Give the name" : !v.email.trim() ? "Give the email" : v.password.length < MIN_PASSWORD ? `A password of ${MIN_PASSWORD} letters or more` : "";
  const save = () => start(async () => {
    const access = { ...(v.admin ? { isAdmin: "on" } : {}), perms: v.perms, tabsForm: "1", tabs: TABS.map((t) => t.id).filter((t) => !v.hidden.includes(t)) };
    const r = await (of ? updateUserPerms(formOf({ id: String(of.id), ...access })) : createUser(formOf({ name: v.name, email: v.email, password: v.password, ...access }))).catch(() => ({ ok: false as const, error: LOST }));
    if (r.ok) onSaved(of ? `What ${of.name} sees and may change is saved` : `The account of ${v.name.trim()} is made`); else setError(r.error);
  });
  return (
    <Dialog open wide title={of ? `What ${of.name} sees and may change` : "Add an account"} dirty={dirty} onClose={() => { if (!busy) onClose(); }}
      actions={<><Button disabled={busy} onClick={onClose}>Cancel</Button><Button variant="main" busy={busy} disabled={!!need} title={need || undefined} onClick={save}>{of ? "Save" : "Add the account"}</Button></>}>
      <div className="new-change">
        {!of && <div className="new-fix">
          <Field label="Name"><TextInput value={v.name} maxLength={200} onChange={(e) => set({ name: e.target.value })} /></Field>
          <Field label="Email"><TextInput type="email" value={v.email} maxLength={320} onChange={(e) => set({ email: e.target.value })} /></Field>
          <Field label="Password" hint={`${MIN_PASSWORD} letters or more; give it to them`}><TextInput autoComplete="new-password" autoCapitalize="none" spellCheck={false} value={v.password} maxLength={200} onChange={(e) => set({ password: e.target.value })} /></Field>
        </div>}
        {!of?.isOwner && <div className="new-fix">
          <Checkbox label="Admin" hint="The history and the settings; starts with every right ticked" checked={v.admin} onChange={(e) => set(e.target.checked ? { admin: true, perms: [...new Set([...v.perms, ...AREA_PERM_KEYS])] } : { admin: false })} />
          {others.length > 0 && <Field label="Start from another account" optional hint="Its rights and pages as they are now; nothing stays linked"><Select value="" options={[{ value: "", label: "None" }, ...others.map((u) => ({ value: String(u.id), label: u.name }))]} onChange={(e) => copy(e.target.value)} /></Field>}
        </div>}
        <div className="new-day-head"><span>{shown === 0 ? <Status tone="warning">No page is open: it sees nothing</Status> : `Sees ${shown} of ${TABS.length} pages`}{!of?.isOwner && `, holds ${rightsHeld(new Set(v.perms))} of ${AREA_PERM_KEYS.length} rights`}</span>
          <span className="new-answers"><Button variant="quiet" onClick={() => set({ hidden: [] })}>Show every page</Button><Button variant="quiet" onClick={() => set({ hidden: TABS.map((t) => t.id) })}>Hide every page</Button>{!of?.isOwner && <><Button variant="quiet" onClick={() => set({ perms: [...new Set([...v.perms, ...AREA_PERM_KEYS])] })}>Give every right</Button><Button variant="quiet" onClick={() => set({ perms: v.perms.filter((k) => !AREA_PERM_KEYS.includes(k)) })}>Take every right</Button></>}</span></div>
        {of?.isOwner && <p className="hd-muted">The owner holds every right; the pages it sees are its own choice.</p>}
        <Permissions label={`What ${name} sees and may change`} roles={[{ id: "one", name: "Given" }]}
          groups={AREAS.map((a) => ({ name: a.title, acts: [...a.see.map((i) => ({ id: sees(i.id), name: `Sees: ${i.label}` })), ...(of?.isOwner ? [] : a.edit.map((i) => ({ id: may(i.id), name: `May change: ${i.label}`, note: accessItemHint(i, "edit") })))] })).filter((g) => g.acts.length)}
          has={(_, act) => (act.startsWith("see:") ? !v.hidden.includes(act.slice(4)) : v.perms.includes(act.slice(4)))} onChange={(_, act, on) => tick(act, on)} />
        {error && <Notice tone="danger">{error}</Notice>}
      </div>
    </Dialog>
  );
}

function PasswordForm({ of, onClose, onSaved }: { of: Account; onClose: () => void; onSaved: (said: string) => void }) {
  const [password, setPassword] = useState(""), [error, setError] = useState(""), [busy, start] = useTransition(), short = password.length < MIN_PASSWORD;
  const save = () => start(async () => { const r = await resetUserPassword(formOf({ id: String(of.id), password })).catch(() => ({ ok: false as const, error: LOST })); if (r.ok) onSaved(`The password of ${of.name} is changed, and it is signed out everywhere`); else setError(r.error); });
  return (
    <Dialog open title={`New password for ${of.name}`} dirty={!!password} onClose={() => { if (!busy) onClose(); }} actions={<><Button disabled={busy} onClick={onClose}>Cancel</Button><Button variant="main" busy={busy} disabled={short} title={short ? `${MIN_PASSWORD} letters or more` : undefined} onClick={save}>Change it</Button></>}>
      <form className="new-change" onSubmit={(e) => { e.preventDefault(); if (!short && !busy) save(); }}>
        <Field label="New password" hint={`${MIN_PASSWORD} letters or more. They are signed out everywhere and sign in with it.`}><TextInput autoComplete="new-password" autoCapitalize="none" spellCheck={false} maxLength={200} value={password} onChange={(e) => setPassword(e.target.value)} /></Field>
        {error && <Notice tone="danger">{error}</Notice>}
      </form>
    </Dialog>
  );
}

/** An account's API tokens (ADR 0076): a program works the app as this account with one. The token is shown once. */
function Tokens({ of, now, onNew }: { of: Account; now: Date; /** A token not copied yet is on screen, or no more. */ onNew: (on: boolean) => void }) {
  const router = useRouter(), toast = useToast(), [confirm, dialog] = useConfirm(), [name, setName] = useState(""), [days, setDays] = useState("90"), [made, setMade] = useState(""), [error, setError] = useState(""), [busy, start] = useTransition();
  const leave = useLinksAsk(!!made && "The new token, not shown again,");
  const make = () => start(async () => {
    const r = await makeUserApiToken(formOf({ userId: String(of.id), name, days })).catch(() => ({ ok: false as const, error: "No answer came back: refresh the page to see whether the token was made." }));
    if (r.ok) { setMade(r.data); onNew(true); setName(""); setError(""); router.refresh(); } else setError(r.error);
  });
  const stop = async (t: TokenRow) => {
    if (!(await confirm({ title: `Stop the token "${t.name}"?`, body: `The one ending in ${t.hint}. Whatever uses it is refused from its next call, and it cannot be started again.`, confirm: "Stop it", danger: true }))) return;
    start(async () => { const r = await revokeUserApiToken(formOf({ id: String(t.id) })).catch(() => ({ ok: false as const, error: LOST })); setError(r.ok ? "" : r.error); if (r.ok) { toast("The token is stopped"); if (made.endsWith(t.hint)) { setMade(""); onNew(false); } router.refresh(); } });
  };
  const copy = () => { void navigator.clipboard?.writeText(made).then(() => toast("Copied. Keep it as a secret, never in a file or a chat"), () => setError("It did not copy: select it and copy it by hand.")); };
  return (
    <Section title="API tokens" note="A program with one works the app as this account, with its rights; what it changes is in the history under this name.">
      {dialog}{leave}
      <div className="new-change">
        {made && <Notice tone="warning"><b>Copy the new token now: it is not shown again.</b><span className="new-token"><code>{made}</code><IconButton label="Copy the token" icon={<Copy size={16} aria-hidden />} onClick={copy} /></span></Notice>}
        {of.tokens.length > 0 && <ul className="new-moved">{of.tokens.map((t) => { const s = apiTokenState(t, now); return (
          <li key={t.id}><span className="new-ask"><span><b>{t.name}</b> <span className="hd-muted">ends in {t.hint}</span></span><span className="new-answers"><Status tone={TOKEN[s].tone}>{TOKEN[s].word}</Status>{s === "active" && <Button variant="quiet" disabled={busy} onClick={() => void stop(t)}>Stop</Button>}</span></span>
            <span className="hd-muted">Made {formatDate(t.createdAt, now)}{t.createdBy ? ` by ${t.createdBy}` : ""}, until {formatDate(t.expiresAt, now)}, {t.lastUsedAt ? `last used ${formatDateTime(t.lastUsedAt, now)}` : "never used"}</span></li>); })}</ul>}
        {of.active ? <form className="new-fix" onSubmit={(e) => { e.preventDefault(); if (name.trim() && !busy) make(); }}>
          <Field label="What will use it"><TextInput maxLength={80} value={name} onChange={(e) => setName(e.target.value)} /></Field>
          <Field label="Works for"><Select value={days} options={API_TOKEN_DAYS.map((d) => ({ value: String(d), label: `${formatFigure(d)} days` }))} onChange={(e) => setDays(e.target.value)} /></Field>
          <Button type="submit" busy={busy} disabled={!name.trim()} title={name.trim() ? undefined : "Say what will use it"}>Make a token</Button>
        </form> : <p className="hd-muted">The account is closed: its tokens do not work, and no new one can be made.</p>}
        {error && <Notice tone="danger">{error}</Notice>}
      </div>
    </Section>
  );
}
