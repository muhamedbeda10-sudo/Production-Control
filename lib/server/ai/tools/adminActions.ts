import "server-only";
import type { User } from "@prisma/client";
import { prisma } from "@/lib/db";
import { hashPasswordNow, PASSWORD_HASH_RE } from "@/lib/server/auth";
import { UserError } from "@/lib/server/errors";
import { flagRowOf, flagsAdminView, saveFeatureFlag } from "@/lib/server/flags";
import { getShiftHours } from "@/lib/server/data";
import { saveShiftHours } from "@/lib/server/settings";
import {
  accountOf, checkClosable, checkDeletable, createAccount, deleteAccount, saveAccountAccess, setAccountActive, setAccountPassword, whatsappOf,
} from "@/lib/server/users";
import { apiTokenState } from "@/lib/domain/apiTokens";
import { FLAG_KEYS, FLAG_STATES, FLAG_STATE_LABEL, type FlagKey, type FlagState } from "@/lib/domain/flags";
import { PERM_CATEGORIES, PERM_KEYS, parsePerms, permDef } from "@/lib/domain/permissions";
import { hiddenFromTicked, hiddenWithKeys, parseHiddenTabs, TAB_KEYS, TABS } from "@/lib/domain/tabs";
import { MIN_PASSWORD } from "@/lib/schemas/users";
import { shiftHoursSchema, type ShiftHoursInput } from "@/lib/schemas/settings";
import { WEEKDAYS, offDayNames, offDaysOf } from "@/lib/domain/shifts";
import { proposeTool } from "../actions";
import { sealed, sealOf } from "../secret";
import { TEXT } from "./recordActions";
import { capped, guarded, json } from "./result";
import type { ActionDef, ReadTool } from "./types";

// The app's own setup, for the owner (ADR 0080, Beda 13-12: "full rights, add members and users"): the accounts (their
// admin standing, keys, screens, WhatsApp number, open or closed, deleted, a new password), the feature flags and the
// shift hours. Read here; changed on a card made and saved by the screens' own functions (lib/server/users.ts,
// lib/server/flags.ts, lib/server/settings.ts), as the person, in Change history as made through the assistant. The
// matrix keeps the accounts and the flags to the owner and the shift hours to an admin, as their screens do; the
// owner's account keeps its standing (never closed, deleted, made no admin, its password changed only on Users), no
// card sets the owner, and none makes an API token. A password is hashed when the card is read (`parse`), so the
// card, its input and Change history never hold it as typed.

const ACCOUNT_SCREENS = ["/admin/users"];
const SCREEN_IDS = TABS.map((t) => t.id);
const ID = { type: "integer", minimum: 1, description: "The account's id (get_accounts)." } as const;
const KEY_LIST = (description: string) => ({ type: "array", maxItems: 100, items: { type: "string", maxLength: 60 }, description }) as const;
const SCREEN_LIST = (description: string) => ({ type: "array", maxItems: 50, items: { type: "string", enum: SCREEN_IDS }, description }) as const;
const WHATSAPP = TEXT("The account's WhatsApp number with its country code (+966…, +20…); empty = none. A paper sent from it is that person's.", 40);
/** A password once the card read it: "hash:" + its hash (the form hashPassword keeps) + ":" + the app's seal of it. */
const HASHED = "hash:";
const PASSWORD_MAX = 200;
const PASSWORD = { type: "string", maxLength: 300, description: `The password (${MIN_PASSWORD} to ${PASSWORD_MAX} characters). Hashed as the card is made: neither the card nor Change history keeps it; tell it to the person yourself.` } as const;

const yes = (b: boolean) => (b ? "yes" : "no");
const keyWords = (keys: Iterable<string>) => [...keys].map((k) => permDef(k)?.label ?? k).join(", ") || "none";
const screenWords = (ids: Iterable<string>) => [...ids].map((id) => TABS.find((t) => t.id === id)?.label ?? id).join(", ") || "none";
const seenOf = (hidden: ReadonlySet<string>) => SCREEN_IDS.filter((id) => !hidden.has(id));

/** The keys named, or what is wrong with them. */
function keysOrError(keys: readonly string[] | undefined): string | null {
  const bad = (keys ?? []).filter((k) => !PERM_KEYS.has(k));
  return bad.length ? `No such key: ${bad.join(", ")}. The keys are get_accounts' catalogue.keys.` : null;
}

/** The password as the card keeps it: hashed once and sealed, so the card reads the same at its tap while a hash sent
 *  from outside (a password chosen around the length rule) is refused. */
function passwordOrError(p: string): string | { error: string } {
  if (p.startsWith(HASHED)) {
    const body = p.slice(HASHED.length), cut = body.lastIndexOf(":");
    const hash = body.slice(0, cut);
    return PASSWORD_HASH_RE.test(hash) && sealed(hash, body.slice(cut + 1)) ? p : { error: "Send the password itself." };
  }
  if (p.length < MIN_PASSWORD || p.length > PASSWORD_MAX) return { error: `A password is ${MIN_PASSWORD} to ${PASSWORD_MAX} characters.` };
  const hash = hashPasswordNow(p);
  return `${HASHED}${hash}:${sealOf(hash)}`;
}
const hashOf = (p: string) => p.slice(HASHED.length, p.lastIndexOf(":"));

// ---------------------------------------------------------------- reads

const getAccounts: ReadTool<{ id?: number }> = {
  kind: "read", name: "get_accounts", title: "Reading the accounts", access: "accounts.manage",
  description: "The app's accounts as Admin › Users & Permissions shows them: each one's id, name, email, owner (who holds every key), admin, open or closed, WhatsApp number, the keys it holds, the screens it sees (a screen that opens only with a key counts with it) and its API tokens in use; with the catalogue: every key (its label and group) and every screen (its id and name). id: one account only. Read it before a propose_account_ card: keys and screens are named as here.",
  schema: { type: "object", additionalProperties: false, properties: { id: { ...ID, description: "One account only." } } },
  run: guarded(async (i) => {
    const now = new Date();
    const users = await prisma.user.findMany({
      where: i.id ? { id: i.id } : {}, orderBy: [{ isOwner: "desc" }, { isAdmin: "desc" }, { name: "asc" }],
      select: { id: true, name: true, email: true, isOwner: true, isAdmin: true, active: true, whatsapp: true, perms: true, hiddenTabs: true, createdAt: true, apiTokens: { select: { expiresAt: true, revokedAt: true } } },
    });
    if (i.id && !users.length) return { ok: false, text: `There is no account #${i.id}.` };
    return json({
      accounts: capped(users, (u) => {
        const keys = parsePerms(u.perms);
        return {
          id: u.id, name: u.name, email: u.email, owner: u.isOwner || undefined, admin: u.isAdmin, active: u.active, whatsapp: u.whatsapp,
          keys: [...keys], screens: seenOf(hiddenWithKeys(u.hiddenTabs, (k) => u.isOwner || keys.has(k))), apiTokensInUse: u.apiTokens.filter((t) => apiTokenState(t, now) === "active").length,
          since: u.createdAt.toISOString().slice(0, 10),
        };
      }),
      catalogue: {
        keys: PERM_CATEGORIES.flatMap((c) => c.perms.map((p) => ({ key: p.key, label: p.label, group: c.name }))),
        screens: TABS.map((t) => ({ id: t.id, name: t.label, ...(TAB_KEYS[t.id] ? { opensOnlyWithKey: TAB_KEYS[t.id] } : {}) })),
      },
    }, [{ label: "Users & Permissions", href: "/admin/users" }]);
  }, "read the accounts"),
};

const getFeatureFlags: ReadTool<Record<string, never>> = {
  kind: "read", name: "get_feature_flags", title: "Reading the feature flags", access: "flags.manage", cacheable: true,
  description: "The feature flags as Admin › Feature flags shows them: each registered flag's key, what it does, its issue, who it is on for (off, owner only, chosen accounts, everyone), the accounts it is on for, its note and who changed it last. Read it before propose_feature_flag.",
  schema: { type: "object", additionalProperties: false, properties: {} },
  run: guarded(async () => json({ flags: await flagsAdminView(), states: FLAG_STATE_LABEL }, [{ label: "Feature flags", href: "/admin/flags" }]), "read the feature flags"),
};

const getShiftHoursTool: ReadTool<Record<string, never>> = {
  kind: "read", name: "get_shift_hours", title: "Reading the shift hours", access: "settings.shiftHours", cacheable: true,
  description: "What the plant's shifts and the \"+OT\" button are worth in hours (Production workers › Shift hours): the day shift, the night shift, day overtime and night overtime; and the plant's days off, which every working-day count reads (the due-day warning, the paper gaps). Every man-hour the app counts is measured with them. Read it before propose_shift_hours.",
  schema: { type: "object", additionalProperties: false, properties: {} },
  run: guarded(async () => {
    const h = await getShiftHours();
    return json({ dayShift: h.short, nightShift: h.long, dayOvertime: h.overtime, nightOvertime: h.nightOvertime, daysOff: offDayNames(h.offDays) }, [{ label: "Production workers", href: "/admin/workers" }]);
  }, "read the shift hours"),
};

// ---------------------------------------------------------------- an account made

interface CreateIn { email: string; name: string; password: string; admin?: boolean; keys?: string[]; screens?: string[]; whatsapp?: string }

const createAccountCard: ActionDef<CreateIn> = {
  name: "propose_account_create", title: "Make an account", access: "accounts.manage", screens: ACCOUNT_SCREENS,
  description: "PROPOSE making an account, as Users & Permissions → Add user does: its email (the sign-in), name, password, admin or not, the keys it holds and the screens it sees (left out: none, as a new account starts) and its WhatsApp number. It changes nothing by itself: it shows the person an approval card with every field; the account is made only when they tap Approve, as them. Never an owner, never an API token.",
  schema: {
    type: "object", additionalProperties: false, required: ["email", "name", "password"],
    properties: {
      email: TEXT("The email the person signs in with.", 320), name: TEXT("The person's name.", 200), password: PASSWORD,
      admin: { type: "boolean", description: "An admin account (the shift hours, the admin pages); keys and screens still decide the rest." },
      keys: KEY_LIST("The keys it holds (get_accounts catalogue.keys)."), screens: SCREEN_LIST("The screens it sees (catalogue.screens); left out: none."), whatsapp: WHATSAPP,
    },
  },
  parse(raw) {
    const i = raw as unknown as CreateIn;
    const email = i.email.trim().toLowerCase(), name = i.name.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return "Enter a valid email.";
    if (!name) return "Enter the person's name.";
    const password = passwordOrError(i.password);
    if (typeof password !== "string") return password.error;
    return keysOrError(i.keys) ?? { ...i, email, name, password };
  },
  async prepare(i) {
    if (await prisma.user.findUnique({ where: { email: i.email }, select: { id: true } })) return `An account with ${i.email} already exists.`;
    const whatsapp = await whatsappOf(i.whatsapp, null);
    return {
      title: `Make the account of ${i.name}`,
      summary: `A new account for ${i.name} (${i.email}), made as Users & Permissions makes one, by the person through the assistant. The password is set as given (not shown).`,
      changes: [
        { label: "Email", after: i.email }, { label: "Name", after: i.name }, { label: "Admin", after: yes(!!i.admin) },
        { label: "Keys", after: keyWords(new Set(i.keys)) }, { label: "Screens", after: screenWords(new Set(i.screens)) },
        { label: "WhatsApp", after: whatsapp ?? "none" }, { label: "Password", after: "set (not shown)" },
      ],
      risk: i.admin ? "high" : "low",
      snapshot: {},
    };
  },
  async execute(i, by) {
    const made = await createAccount({
      email: i.email, name: i.name, passwordHash: hashOf(i.password), isAdmin: !!i.admin, perms: i.keys ?? [],
      hiddenTabs: i.screens ? hiddenFromTicked(i.screens) : undefined,
      whatsapp: await whatsappOf(i.whatsapp, null),
    });
    return `The account of ${made.name} (#${made.id}) made by ${by.name} through the assistant.`;
  },
};

// ---------------------------------------------------------------- an account's access

interface AccessIn {
  id: number; admin?: boolean; keys?: string[]; add_keys?: string[]; remove_keys?: string[];
  screens?: string[]; show_screens?: string[]; hide_screens?: string[]; whatsapp?: string;
}

/** The account's access after the card: what it names, the rest as it is. */
function accessAfter(t: User, i: AccessIn) {
  const keys = new Set(i.keys ?? parsePerms(t.perms));
  for (const k of i.add_keys ?? []) keys.add(k);
  for (const k of i.remove_keys ?? []) keys.delete(k);
  const seen = new Set(i.screens ?? seenOf(parseHiddenTabs(t.hiddenTabs)));
  for (const s of i.show_screens ?? []) seen.add(s);
  for (const s of i.hide_screens ?? []) seen.delete(s);
  return { isAdmin: t.isOwner ? t.isAdmin : i.admin ?? t.isAdmin, keys, seen, hiddenTabs: hiddenFromTicked(seen) };
}

const updatedStamp = (t: User) => ({ updatedAt: t.updatedAt.toISOString() });
const STALE = "The account changed since the card was made: ask again.";
async function sameAccount(id: number, snapshot: Record<string, unknown>): Promise<string | null> {
  const t = await prisma.user.findUnique({ where: { id }, select: { updatedAt: true } });
  return !t ? "The account is not there any more." : t.updatedAt.toISOString() === snapshot.updatedAt ? null : STALE;
}

const accessCard: ActionDef<AccessIn> = {
  name: "propose_account_access", title: "Change an account's access", access: "accounts.manage", screens: ACCOUNT_SCREENS,
  description: "PROPOSE changing an account's access, as Users & Permissions → Permissions does: admin or not, its keys (keys = the whole set, or add_keys / remove_keys), its screens (screens = the whole set seen, or show_screens / hide_screens) and its WhatsApp number (empty = none). What is not named stays. It changes nothing by itself: it shows the person an approval card with each change before → after; saved only when they tap Approve, as them, while the account stays as it was read. The owner's account keeps its admin standing.",
  schema: {
    type: "object", additionalProperties: false, required: ["id"],
    properties: {
      id: ID, admin: { type: "boolean", description: "Admin or not." },
      keys: KEY_LIST("Every key it will hold (replaces the set)."), add_keys: KEY_LIST("Keys to add."), remove_keys: KEY_LIST("Keys to take away."),
      screens: SCREEN_LIST("Every screen it will see (replaces the set)."), show_screens: SCREEN_LIST("Screens to open."), hide_screens: SCREEN_LIST("Screens to close."),
      whatsapp: WHATSAPP,
    },
  },
  parse(raw) {
    const i = raw as unknown as AccessIn;
    return keysOrError([...(i.keys ?? []), ...(i.add_keys ?? []), ...(i.remove_keys ?? [])]) ?? i;
  },
  async prepare(i) {
    const t = await accountOf(i.id);
    if (t.isOwner && i.admin === false) return "The owner's account keeps its admin standing.";
    // a message from it acts as the owner (ADR 0079): the owner writes it on Users
    if (t.isOwner && i.whatsapp !== undefined) return "The owner's WhatsApp number is set by the owner on Users & Permissions, not on a card.";
    const a = accessAfter(t, i);
    const keysBefore = parsePerms(t.perms), seenBefore = new Set(seenOf(parseHiddenTabs(t.hiddenTabs)));
    const whatsapp = i.whatsapp === undefined ? t.whatsapp : await whatsappOf(i.whatsapp, t.id);
    const diff = <T>(a: Set<T>, b: Set<T>) => [...a].filter((x) => !b.has(x));
    const added = diff(a.keys, keysBefore), removed = diff(keysBefore, a.keys), opened = diff(a.seen, seenBefore), closed = diff(seenBefore, a.seen);
    const changes = [
      ...(a.isAdmin !== t.isAdmin ? [{ label: "Admin", before: yes(t.isAdmin), after: yes(a.isAdmin) }] : []),
      ...(added.length ? [{ label: "Keys added", after: keyWords(added) }] : []),
      ...(removed.length ? [{ label: "Keys taken away", after: keyWords(removed) }] : []),
      ...(opened.length ? [{ label: "Screens opened", after: screenWords(opened) }] : []),
      ...(closed.length ? [{ label: "Screens closed", after: screenWords(closed) }] : []),
      ...(whatsapp !== t.whatsapp ? [{ label: "WhatsApp", before: t.whatsapp ?? "none", after: whatsapp ?? "none" }] : []),
    ];
    if (!changes.length) return `Nothing changes on the account of ${t.name}: it already reads so.`;
    // a screen that opens only with a key stays shut without it: said on the card, not left for the person to find
    for (const id of opened) {
      const key = TAB_KEYS[id];
      if (key && !a.keys.has(key)) changes.push({ label: "Still closed", after: `${screenWords([id])} opens only with the key ${keyWords([key])}` });
    }
    return {
      title: `Change the access of ${t.name}`,
      summary: `${t.name}'s access (#${t.id}), saved as Users & Permissions saves it, by the person through the assistant; the rest stays.`,
      changes, risk: a.isAdmin !== t.isAdmin || added.length || removed.length ? "high" : "low", snapshot: updatedStamp(t),
    };
  },
  recheck: (i, snapshot) => sameAccount(i.id, snapshot),
  async execute(i, by) {
    const t = await accountOf(i.id);
    const a = accessAfter(t, i);
    const whatsapp = i.whatsapp === undefined || t.isOwner ? t.whatsapp : await whatsappOf(i.whatsapp, t.id);
    await saveAccountAccess(t, { isAdmin: a.isAdmin, perms: a.keys, hiddenTabs: a.hiddenTabs, whatsapp });
    return `The access of ${t.name} changed by ${by.name} through the assistant.`;
  },
};

// ---------------------------------------------------------------- open / close, delete, password

const activeCard: ActionDef<{ id: number; active: boolean }> = {
  name: "propose_account_active", title: "Open or close an account", access: "accounts.manage", screens: ACCOUNT_SCREENS,
  description: "PROPOSE closing an account (it cannot sign in, and is signed out now; its API tokens stop) or opening it again, as Users & Permissions does. It changes nothing by itself: it shows the person an approval card; done only when they tap Approve, as them. Never the owner's account or the person's own.",
  schema: { type: "object", additionalProperties: false, required: ["id", "active"], properties: { id: ID, active: { type: "boolean", description: "true opens it, false closes it." } } },
  async prepare(i, ctx) {
    const t = await accountOf(i.id);
    checkClosable(ctx.user, t, "deactivated");
    if (t.active === i.active) return `The account of ${t.name} is already ${i.active ? "open" : "closed"}.`;
    return {
      title: `${i.active ? "Open" : "Close"} the account of ${t.name}`,
      summary: i.active ? `${t.name} can sign in again.` : `${t.name} cannot sign in any more and is signed out now; their papers and history stay.`,
      changes: [{ label: "Active", before: yes(t.active), after: yes(i.active) }], risk: i.active ? "low" : "high", snapshot: updatedStamp(t),
    };
  },
  recheck: (i, snapshot) => sameAccount(i.id, snapshot),
  async execute(i, by) {
    const t = await setAccountActive(by, i.id, i.active);
    return `The account of ${t.name} ${i.active ? "opened" : "closed"} by ${by.name} through the assistant.`;
  },
};

const deleteCard: ActionDef<{ id: number }> = {
  name: "propose_account_delete", title: "Delete an account", access: "accounts.manage", screens: ACCOUNT_SCREENS,
  description: "PROPOSE deleting an account, as Users & Permissions does: refused for the owner's account, the person's own, and one the assistant's log names (close it instead, propose_account_active). It changes nothing by itself: it shows the person an approval card; deleted only when they tap Approve, as them. Change history keeps what it was.",
  schema: { type: "object", additionalProperties: false, required: ["id"], properties: { id: ID } },
  async prepare(i, ctx) {
    const t = await accountOf(i.id);
    await checkDeletable(ctx.user, t);
    return {
      title: `Delete the account of ${t.name}`, summary: `${t.name} (${t.email}) is deleted with their sessions and preferences; Change history keeps what the account was.`,
      changes: [{ label: "Account", before: `${t.name} (${t.email})`, after: "deleted" }], risk: "high", snapshot: updatedStamp(t),
    };
  },
  recheck: (i, snapshot) => sameAccount(i.id, snapshot),
  async execute(i, by) {
    const t = await deleteAccount(by, i.id);
    return `The account of ${t.name} deleted by ${by.name} through the assistant.`;
  },
};

const passwordCard: ActionDef<{ id: number; password: string }> = {
  name: "propose_account_password", title: "Set an account's password", access: "accounts.manage", screens: ACCOUNT_SCREENS,
  description: "PROPOSE setting a new password on an account, as Users & Permissions → Reset password does: the account is signed out everywhere. Not the owner's account (the owner sets it on Users). It changes nothing by itself: it shows the person an approval card (the password not shown); set only when they tap Approve, as them.",
  schema: { type: "object", additionalProperties: false, required: ["id", "password"], properties: { id: ID, password: PASSWORD } },
  parse(raw) {
    const password = passwordOrError(String(raw.password));
    return typeof password === "string" ? { id: raw.id as number, password } : password.error;
  },
  async prepare(i) {
    const t = await accountOf(i.id);
    if (t.isOwner) return "The owner's password is set by the owner on Users & Permissions, not on a card.";
    return {
      title: `Set the password of ${t.name}`, summary: `${t.name}'s password is set as given (not shown) and they are signed out everywhere.`,
      changes: [{ label: "Password", after: "set anew (not shown)" }], risk: "high", snapshot: updatedStamp(t),
    };
  },
  recheck: (i, snapshot) => sameAccount(i.id, snapshot),
  async execute(i, by) {
    const t = await accountOf(i.id);
    if (t.isOwner) throw new UserError("The owner's password is set by the owner on Users & Permissions.", "forbidden");
    await setAccountPassword(i.id, hashOf(i.password));
    return `The password of ${t.name} set by ${by.name} through the assistant.`;
  },
};

// ---------------------------------------------------------------- a feature flag

interface FlagIn { key: FlagKey; state: FlagState; user_ids?: number[]; note?: string }

const flagCard: ActionDef<FlagIn> = {
  name: "propose_feature_flag", title: "Switch a feature flag", access: "flags.manage", screens: ["/admin/flags"],
  description: "PROPOSE switching a feature flag, as Admin › Feature flags does: who it is on for (off, owner = the owner only, users = the accounts in user_ids, all = everyone), the accounts (left out: as they are) and a note (left out: as it is). It changes nothing by itself: it shows the person an approval card with the flag before → after; saved only when they tap Approve, as them, while the flag stays as it was read.",
  schema: {
    type: "object", additionalProperties: false, required: ["key", "state"],
    properties: {
      key: { type: "string", enum: FLAG_KEYS, description: "The flag (get_feature_flags)." }, state: { type: "string", enum: FLAG_STATES, description: "Who it is on for." },
      user_ids: { type: "array", maxItems: 100, items: { type: "integer", minimum: 1 }, description: "state users: the accounts' ids." }, note: TEXT("Why (kept with the flag).", 300),
    },
  },
  async prepare(i) {
    const f = await flagRowOf(i.key);
    const userIds = i.user_ids ?? f.userIds;
    const names = userIds.length ? (await prisma.user.findMany({ where: { id: { in: userIds }, active: true }, select: { name: true }, orderBy: { id: "asc" } })).map((u) => u.name) : [];
    if (i.state === "users" && !names.length) return "Name at least one open account (user_ids), or pick owner.";
    const sameIds = [...new Set(userIds)].sort().join() === [...f.userIds].sort().join();
    const changes = [
      ...(i.state !== f.state ? [{ label: "On for", before: FLAG_STATE_LABEL[f.state], after: FLAG_STATE_LABEL[i.state] }] : []),
      // the accounts are kept whatever the state (for the next "Chosen accounts"): shown whenever they change
      ...(i.state === "users" || !sameIds ? [{ label: "Accounts", after: names.join(", ") || "none" }] : []),
      ...(i.note !== undefined && i.note !== f.note ? [{ label: "Note", before: f.note || "none", after: i.note || "none" }] : []),
    ];
    if (i.state === f.state && sameIds && !changes.some((c) => c.label === "Note")) return `${f.label} already reads so.`;
    return {
      title: `${f.label}: ${FLAG_STATE_LABEL[i.state]}`, summary: `The flag ${f.label} (#${f.issue}) saved as Feature flags saves it, by the person through the assistant.`,
      changes,
      risk: i.state === "all" ? "high" : "low", snapshot: { updatedAt: f.updatedAt },
    };
  },
  async recheck(i, snapshot) {
    const f = await flagRowOf(i.key);
    return f.updatedAt === snapshot.updatedAt ? null : "The flag changed since the card was made: ask again.";
  },
  async execute(i, by) {
    const f = await flagRowOf(i.key);
    const said = await saveFeatureFlag(by, { key: i.key, state: i.state, userIds: i.user_ids ?? f.userIds, note: i.note ?? f.note });
    return `${said} Saved by ${by.name} through the assistant.`;
  },
};

// ---------------------------------------------------------------- the shift hours

interface HoursIn { day_shift: number; night_shift: number; day_overtime: number; night_overtime?: number; days_off?: string[] }
const HOURS = (description: string) => ({ type: "number", minimum: 0, maximum: 24, description }) as const;
const hoursOf = (i: HoursIn): ShiftHoursInput | string => {
  const r = shiftHoursSchema.safeParse({ shiftShortH: i.day_shift, shiftLongH: i.night_shift, overtimeH: i.day_overtime, nightOvertimeH: i.night_overtime, offDays: i.days_off && offDaysOf(i.days_off) });
  return r.success ? r.data : r.error.issues[0].message;
};

const hoursCard: ActionDef<HoursIn> = {
  name: "propose_shift_hours", title: "Set the shift hours", access: "settings.shiftHours", screens: ["/admin/workers", "/shifts"],
  description: "PROPOSE setting what the plant's shifts are worth in hours, as Production workers › Shift hours does: the day shift, the night shift, day overtime and night overtime (left out: as it is), and the plant's days off (days_off: every day off by name; left out: as they are). Every man-hour the app counts (the shift log, a machine's crew, the day's capacity) is measured with them. It changes nothing by itself: it shows the person an approval card with each figure before → after; saved only when they tap Approve, as them, while the hours stay as they were read.",
  schema: {
    type: "object", additionalProperties: false, required: ["day_shift", "night_shift", "day_overtime"],
    properties: { day_shift: HOURS("The day shift's hours."), night_shift: HOURS("The night shift's hours."), day_overtime: HOURS("Day overtime's hours (the \"+OT\" button)."), night_overtime: HOURS("Night overtime's hours."), days_off: { type: "array", maxItems: 6, items: { type: "string", enum: [...WEEKDAYS] }, description: "Every day the plant is off, by name (e.g. [\"Friday\"]); left out: as they are." } },
  },
  parse(raw) {
    const h = hoursOf(raw as unknown as HoursIn);
    return typeof h === "string" ? h : (raw as unknown as HoursIn);
  },
  async prepare(i) {
    const now = await getShiftHours(), h = hoursOf(i) as ShiftHoursInput;
    const rows: [string, number | undefined, number | undefined][] = [["Day shift", now.short, h.shiftShortH], ["Night shift", now.long, h.shiftLongH], ["Day overtime", now.overtime, h.overtimeH], ["Night overtime", now.nightOvertime, h.nightOvertimeH]];
    const changes = rows.filter(([, b, a]) => a !== undefined && a !== b).map(([label, b, a]) => ({ label, before: b === undefined ? "none" : `${b} h`, after: `${a} h` }));
    const off = (m: string) => offDayNames(m).join(", ") || "none";
    if (h.offDays !== undefined && h.offDays !== now.offDays) changes.push({ label: "Days off", before: off(now.offDays), after: off(h.offDays) });
    if (!changes.length) return "The shift hours already read so.";
    return { title: "Set the shift hours", summary: "What the shifts are worth, saved as Production workers saves it, by the person through the assistant: every man-hour the app counts moves with it.", changes, risk: "high", snapshot: { ...now } };
  },
  async recheck(_i, snapshot) {
    const now = await getShiftHours();
    return (Object.keys(now) as (keyof typeof now)[]).every((k) => now[k] === snapshot[k]) ? null : "The shift hours changed since the card was made: ask again.";
  },
  async execute(i, by) {
    await saveShiftHours(hoursOf(i) as ShiftHoursInput);
    return `The shift hours set by ${by.name} through the assistant.`;
  },
};

export const ADMIN_TOOLS = [
  getAccounts, getFeatureFlags, getShiftHoursTool,
  proposeTool(createAccountCard), proposeTool(accessCard), proposeTool(activeCard), proposeTool(deleteCard), proposeTool(passwordCard),
  proposeTool(flagCard), proposeTool(hoursCard),
];
