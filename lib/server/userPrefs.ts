import { prisma } from "@/lib/db";
import type { UserPrefKey, UserPrefs } from "@/lib/domain/userPrefs";

/** The account's saved values for these keys — null for one never set. */
export async function getUserPrefs(userId: number | null | undefined, keys: readonly UserPrefKey[]): Promise<UserPrefs> {
  const out: UserPrefs = Object.fromEntries(keys.map((k) => [k, null]));
  if (!userId) return out;
  const rows = await prisma.userPref.findMany({ where: { userId, key: { in: [...keys] } }, select: { key: true, value: true } });
  for (const r of rows) out[r.key as UserPrefKey] = r.value;
  return out;
}

/** The account's saved settings whose key starts with this prefix — the
 *  latest changed first, at most `take` of them. */
export async function getUserPrefsByPrefix(userId: number, prefix: string, take: number): Promise<{ key: string; value: string }[]> {
  return prisma.userPref.findMany({
    where: { userId, key: { startsWith: prefix }, NOT: { value: "" } },
    orderBy: { updatedAt: "desc" },
    take,
    select: { key: true, value: true },
  });
}
