import { redirect } from "next/navigation";
import { getCurrentUser, hiddenTabsOf } from "@/lib/server/auth";
import { firstVisiblePath } from "@/lib/domain/tabs";

export const dynamic = "force-dynamic";

// The home page has no screen of its own: the dashboards were taken off to be
// built again from scratch, so "/" opens the first screen the person sees.
export default async function Home() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  redirect(firstVisiblePath(hiddenTabsOf(user)) ?? "/no-access");
}
