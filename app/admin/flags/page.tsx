import { redirect } from "next/navigation";
import { prisma } from "@/lib/db";
import { getCurrentUser, denyScreen } from "@/lib/server/auth";
import { FLAGS, FLAG_KEYS, isFlagState } from "@/lib/domain/flags";
import { FlagsAdmin, type FlagAdminRow } from "@/components/FlagsAdmin";

export const metadata = { title: "Feature flags — ATC" };
export const dynamic = "force-dynamic";

// Admin → Feature flags (ADR 0031): the owner's alone, like Users & Permissions. The registered flags only
// (lib/domain/flags.ts); a stored row with no registration is not shown (tests/flags.test.ts fails on one).
export default async function FlagsPage() {
  const me = await getCurrentUser();
  if (!me) redirect("/login");
  if (!me.isOwner) denyScreen("/admin/flags");

  const [rows, accounts] = await Promise.all([
    prisma.featureFlag.findMany(),
    prisma.user.findMany({ where: { active: true, isOwner: false }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
  ]);
  const byKey = new Map(rows.map((r) => [r.key, r]));
  const flags: FlagAdminRow[] = FLAG_KEYS.map((key) => {
    const def = FLAGS[key], r = byKey.get(key);
    return {
      key,
      label: def.label,
      description: def.description,
      issue: def.issue,
      kind: def.kind,
      removeBy: "removeBy" in def ? (def.removeBy as string) : null,
      state: r && isFlagState(r.state) ? r.state : "off",
      userIds: r?.userIds ?? [],
      note: r?.note ?? "",
      updatedBy: r?.updatedBy ?? null,
      updatedAt: r?.updatedAt.toISOString() ?? null,
    };
  });
  return <FlagsAdmin flags={flags} accounts={accounts} />;
}
