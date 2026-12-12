import { redirect } from "next/navigation";
import { getCurrentUser, hiddenTabsOf } from "@/lib/server/auth";
import { aiVisibleFor, hasApiKey } from "@/lib/server/ai/access";
import { homePath } from "@/lib/domain/tabs";

export const dynamic = "force-dynamic";

// The home page has no screen of its own (lib/domain/tabs homePath, ADR 0059): the
// assistant while the server has its key (the owner sees it without one, to set
// it up, but does not land there), else the first screen the person sees.
export default async function Home() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  const assistant = hasApiKey() && (await aiVisibleFor(user));
  redirect(homePath(assistant, hiddenTabsOf(user)) ?? "/no-access");
}
