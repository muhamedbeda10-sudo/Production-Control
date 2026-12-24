import { redirect } from "next/navigation";
import { getCurrentUser, denyScreen } from "@/lib/server/auth";
import { accountsList } from "@/lib/server/users";
import { UsersManager } from "@/app/admin/users/UsersManager";

export const metadata = { title: "Users & Permissions — ATC" };
export const dynamic = "force-dynamic";

export default async function UsersPage() {
  const me = await getCurrentUser();
  if (!me) redirect("/login");
  // the owner's page alone — admins included out
  if (!me.isOwner) denyScreen("/admin/users");

  return <UsersManager users={await accountsList(new Date())} myId={me.id} />;
}
