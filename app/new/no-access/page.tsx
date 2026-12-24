import { redirect } from "next/navigation";
import { NewCounts } from "@/components/new/NewCounts";
import { Empty, Link, Page } from "@/components/new/kit";
import { firstVisiblePath, screenLabel, tabForPath } from "@/lib/domain/tabs";
import { newHref } from "@/lib/domain/newPages";
import { getCurrentUser, hiddenTabsOf } from "@/lib/server/auth";
import { pageDay } from "@/lib/server/pageDay";

export const metadata = { title: "No access — ATC" };
export const dynamic = "force-dynamic";

/** A page this account may not open (`?from=` names it), or an account with no page open yet: said plainly, with the way
 *  to the first page it does see. */
export default async function NewNoAccessPage({ searchParams }: { searchParams: Promise<{ from?: string }> }) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  const next = firstVisiblePath(hiddenTabsOf(user)), from = (await searchParams).from, asked = typeof from === "string" ? screenLabel(from) : null;
  if (next && !asked) redirect(newHref(next));
  return (
    <><NewCounts d={await pageDay({})} /><Page><Empty title={asked ? `${asked} is not open to you` : "No page is open to you yet"} action={next ? <Link href={newHref(next)}>Go to {tabForPath(next)?.label ?? "your first page"}</Link> : undefined}>
      Ask the owner to open {asked ? "it" : "the pages you need"} for {user.name} in Setup, Users.
    </Empty></Page></>
  );
}
