import type { Metadata, Viewport } from "next";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import "hadi-ui/fonts.css";
import "hadi-ui/styles.css";
import "@/components/charts/charts.css";
import "./pages.css";
import "./ahead.css";
import { AccessRefresh } from "@/components/AccessRefresh";
import { LineProvider } from "@/components/LineContext";
import { TabAccessProvider } from "@/components/TabAccess";
import { Frame } from "@/components/pages/Frame";
import { accessStamp } from "@/lib/domain/permissions";
import { OPENED_COOKIE } from "@/lib/domain/opened";
import { PHONE_PATH, isPhone } from "@/lib/domain/phone";
import { THEME_KEY, themeChoice } from "@/lib/domain/theme";
import { MAX_NEW_PREFS, NEW_PREFIX } from "@/lib/domain/userPrefs";
import { userCan } from "@/lib/server/access";
import { connected } from "@/lib/server/assistant/provider";
import { cardsHeld } from "@/lib/domain/cardPieces";
import { cardLists } from "@/lib/server/cardPieces";
import { getCurrentUser, hiddenTabsOf } from "@/lib/server/auth";
import { ownLine } from "@/lib/server/line";
import { getUserPrefsByPrefix } from "@/lib/server/userPrefs";

// The document of every page behind the sign-in, on Hadi (ADR 0137); the way in has its own (app/(door)/layout.tsx).

export const metadata: Metadata = {
  title: "Steel Fabrication",
  applicationName: "Steel Fabrication",
  appleWebApp: { capable: true, title: "Steel Fabrication", statusBarStyle: "default" },
  icons: { apple: "/icons/apple-touch-icon.png" },
};
export const viewport: Viewport = { width: "device-width", initialScale: 1, viewportFit: "cover" };

export default async function AppLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  const asks = connected() && userCan(user, "assistant.use");
  // on a phone the app is the assistant alone (#1375); until it is connected the pages stand there as before
  if (asks && isPhone(await headers())) redirect(PHONE_PATH);
  const [jar, kept, cards] = await Promise.all([cookies(), getUserPrefsByPrefix(user.id, NEW_PREFIX, MAX_NEW_PREFS), cardLists()]);
  return (
    <html lang="en-GB" dir="ltr" suppressHydrationWarning>
      <body>
        <LineProvider line={ownLine(user)}>
          <TabAccessProvider hidden={[...hiddenTabsOf(user)]}>
            <AccessRefresh stamp={accessStamp(user)} />
            <Frame user={{ id: user.id, name: user.name, isAdmin: user.isAdmin, isOwner: user.isOwner, asks }} theme={themeChoice(jar.get(THEME_KEY)?.value)} opens={!jar.has(OPENED_COOKIE)} kept={kept} cards={cardsHeld(cards)}>{children}</Frame>
          </TabAccessProvider>
        </LineProvider>
      </body>
    </html>
  );
}
