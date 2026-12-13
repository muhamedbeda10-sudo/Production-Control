import { redirect } from "next/navigation";
import { prisma } from "@/lib/db";
import { getCurrentUser, denyScreen } from "@/lib/server/auth";
import { flagsAdminView } from "@/lib/server/flags";
import { FlagsAdmin } from "@/components/FlagsAdmin";

export const metadata = { title: "Feature flags — ATC" };
export const dynamic = "force-dynamic";

// Admin → Feature flags (ADR 0031): the owner's alone, like Users & Permissions. The registered flags only
// (lib/domain/flags.ts); a stored row with no registration is not shown (tests/flags.test.ts fails on one).
export default async function FlagsPage() {
  const me = await getCurrentUser();
  if (!me) redirect("/login");
  if (!me.isOwner) denyScreen("/admin/flags");

  const [flags, accounts] = await Promise.all([
    flagsAdminView(),
    prisma.user.findMany({ where: { active: true, isOwner: false }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
  ]);
  return <FlagsAdmin flags={flags} accounts={accounts} />;
}
