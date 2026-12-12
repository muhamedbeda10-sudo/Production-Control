import { redirect } from "next/navigation";
import { getCurrentUser, hiddenTabsOf } from "@/lib/server/auth";
import { aiVisibleFor, hasApiKey } from "@/lib/server/ai/access";
import { firstVisiblePath } from "@/lib/domain/tabs";

export const dynamic = "force-dynamic";

// The home page has no screen of its own: "/" opens the assistant, the app's
// front door (ADR 0058), for whom it is open and while the server has its key
// (the owner sees it without one, to set it up); else the first screen the person sees.
export default async function Home() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (hasApiKey() && (await aiVisibleFor(user))) redirect("/ai");
  redirect(firstVisiblePath(hiddenTabsOf(user)) ?? "/no-access");
}
