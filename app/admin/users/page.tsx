import { redirect } from "next/navigation";
import { prisma } from "@/lib/db";
import { getCurrentUser, denyScreen } from "@/lib/server/auth";
import { apiTokenState } from "@/lib/domain/apiTokens";
import { UsersManager } from "./UsersManager";

export const metadata = { title: "Users & Permissions — ATC" };
export const dynamic = "force-dynamic";

export default async function UsersPage() {
  const me = await getCurrentUser();
  if (!me) redirect("/login");
  // the owner's page alone — admins included out
  if (!me.isOwner) denyScreen("/admin/users");

  const users = await prisma.user.findMany({
    orderBy: [{ isOwner: "desc" }, { isAdmin: "desc" }, { name: "asc" }],
    select: {
      id: true, email: true, name: true, isAdmin: true, isOwner: true, perms: true, hiddenTabs: true, active: true, createdAt: true, whatsapp: true,
      // its API tokens (ADR 0076), newest first, never their hashes
      apiTokens: { orderBy: { id: "desc" }, omit: { hash: true, userId: true } },
    },
    });
  const now = new Date();
  const rows = users.map(({ apiTokens, ...u }) => ({
    ...u,
    tokens: apiTokens,
    apiActive: apiTokens.some((t) => apiTokenState(t, now) === "active"),
  }));

  return <UsersManager users={rows} myId={me.id} />;
}
