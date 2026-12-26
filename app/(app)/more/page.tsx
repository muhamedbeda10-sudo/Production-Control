import { redirect } from "next/navigation";
import { MorePage } from "@/components/pages/MorePage";
import { NewCounts } from "@/components/pages/NewCounts";
import { getCurrentUser } from "@/lib/server/auth";
import { pageDay } from "@/lib/server/pageDay";

export const metadata = { title: "More — ATC" };
export const dynamic = "force-dynamic";

/** What a phone's bar has no room for (ADR 0140): the rest of the pages, and Setup. */
export default async function More({ searchParams }: { searchParams: Promise<{ day?: string; shift?: string }> }) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  return <><NewCounts d={await pageDay(await searchParams)} /><MorePage isAdmin={user.isAdmin} isOwner={user.isOwner} /></>;
}
