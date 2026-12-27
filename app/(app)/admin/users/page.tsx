import { opened } from "@/components/pages/opened";
import { redirect } from "next/navigation";
import { NewCounts } from "@/components/pages/NewCounts";
import { UsersView } from "@/components/pages/setup/UsersView";
import { denyScreen, getCurrentUser } from "@/lib/server/auth";
import { pageDay } from "@/lib/server/pageDay";
import { accountsList } from "@/lib/server/users";

export const metadata = { title: "Users — ATC" };
export const dynamic = "force-dynamic";

/** Users, built anew (#1289): the owner's page alone, admins left out too. */
export default function NewUsersPage() { return opened(page()); }

async function page() {
  const me = await getCurrentUser();
  if (!me) redirect("/login");
  if (!me.isOwner) denyScreen("/admin/users");
  const now = new Date(), [users, d] = await Promise.all([accountsList(now), pageDay({})]);
  return <><NewCounts d={d} /><UsersView me={me.id} now={now.toISOString()} users={users} /></>;
}
