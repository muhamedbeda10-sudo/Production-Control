import "server-only";
import { cache } from "react";
import { revalidatePath } from "next/cache";
import type { User } from "@prisma/client";
import { prisma } from "@/lib/db";
import { UserError } from "@/lib/server/errors";
import { FLAGS, FLAG_KEYS, FLAG_STATE_LABEL, flagOn, isFlagState, resolveFlags, type FlagAdminRow, type FlagKey, type FlagState } from "@/lib/domain/flags";

// The feature flags as stored (ADR 0031): read once per request, whatever asks; set by the owner on Admin → Feature
// flags or on the owner's card through the API (ADR 0080), the one write below (in Change history by its trigger).

/** Every stored flag, once per request. */
const flagRows = cache(() => prisma.featureFlag.findMany({ select: { key: true, state: true, userIds: true } }));

/** Whether `key` is on for this account (off with no row, or nobody signed in below "all"). */
export async function flag(user: { id: number; isOwner: boolean } | null, key: FlagKey): Promise<boolean> {
  return flagOn((await flagRows()).find((r) => r.key === key), user);
}

/** Every registered flag for this account: what the layout hands the client (useFlag). */
export async function flagsFor(user: { id: number; isOwner: boolean } | null): Promise<Record<FlagKey, boolean>> {
  return resolveFlags(await flagRows(), user);
}

/** The registered flags as Admin → Feature flags shows them (a stored row with no registration is not shown). */
export async function flagsAdminView(): Promise<FlagAdminRow[]> {
  const byKey = new Map((await prisma.featureFlag.findMany()).map((r) => [r.key, r]));
  return FLAG_KEYS.map((key) => {
    const def = FLAGS[key], r = byKey.get(key);
    return {
      key, label: def.label, description: def.description, issue: def.issue, kind: def.kind,
      removeBy: "removeBy" in def ? (def.removeBy as string) : null,
      state: r && isFlagState(r.state) ? r.state : "off",
      userIds: r?.userIds ?? [], note: r?.note ?? "", updatedBy: r?.updatedBy ?? null, updatedAt: r?.updatedAt.toISOString() ?? null,
    };
  });
}

/** One registered flag as Admin → Feature flags shows it. */
export async function flagRowOf(key: FlagKey): Promise<FlagAdminRow> {
  return (await flagsAdminView()).find((f) => f.key === key)!;
}

/** Sets one flag: its state, the accounts it is on for (state "users") and a note. Answers the sentence to show. */
export async function saveFeatureFlag(by: Pick<User, "name">, f: { key: FlagKey; state: FlagState; userIds: number[]; note: string }): Promise<string> {
  // only active accounts are kept (a closed one is not silently back on when it is opened again); the list is
  // kept when the state is not "users", for the next time
  const userIds = f.userIds.length
    ? (await prisma.user.findMany({ where: { id: { in: f.userIds }, active: true }, select: { id: true }, orderBy: { id: "asc" } })).map((u) => u.id)
    : [];
  if (f.state === "users" && !userIds.length) throw new UserError("Tick at least one account, or pick Owner only.");
  const data = { state: f.state, userIds, note: f.note, updatedBy: by.name };
  await prisma.featureFlag.upsert({ where: { key: f.key }, create: { key: f.key, ...data }, update: data });
  // a flag can change any screen and the menu: every page is read again
  revalidatePath("/", "layout");
  return `${FLAGS[f.key].label}: ${FLAG_STATE_LABEL[f.state]}.`;
}
