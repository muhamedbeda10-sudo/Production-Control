import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { PhoneApp } from "@/components/pages/phone/PhoneApp";
import { OPENED_COOKIE } from "@/lib/domain/opened";
import { THEME_KEY, themeChoice } from "@/lib/domain/theme";
import { MAX_NEW_PREFS, NEW_PREFIX } from "@/lib/domain/userPrefs";
import { userCan } from "@/lib/server/access";
import { connected } from "@/lib/server/assistant/provider";
import { getCurrentUser } from "@/lib/server/auth";
import { cardsHeld } from "@/lib/domain/cardPieces";
import { cardLists } from "@/lib/server/cardPieces";
import { getUserPrefsByPrefix } from "@/lib/server/userPrefs";

export const dynamic = "force-dynamic";

export default async function Ask() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  // without the assistant a phone has the pages, as before
  if (!connected() || !userCan(user, "assistant.use")) redirect("/");
  const [jar, kept, cards] = await Promise.all([cookies(), getUserPrefsByPrefix(user.id, NEW_PREFIX, MAX_NEW_PREFS), cardLists()]);
  return <PhoneApp name={user.name} theme={themeChoice(jar.get(THEME_KEY)?.value)} opens={!jar.has(OPENED_COOKIE)} kept={kept} cards={cardsHeld(cards)} />;
}
