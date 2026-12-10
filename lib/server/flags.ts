import "server-only";
import { cache } from "react";
import { prisma } from "@/lib/db";
import { flagOn, resolveFlags, type FlagKey } from "@/lib/domain/flags";

// The feature flags as stored (ADR 0029): read once per request, whatever asks.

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
