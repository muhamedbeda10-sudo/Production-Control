import type { Metadata, Viewport } from "next";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import "hadi-next/fonts.css";
import "hadi-next/styles.css";
import "@/components/charts/charts.css";
import "./new.css";
import { AccessRefresh } from "@/components/AccessRefresh";
import { LineProvider } from "@/components/LineContext";
import { TabAccessProvider } from "@/components/TabAccess";
import { ViewSettingsProvider } from "@/components/ViewSettings";
import { Frame } from "@/components/new/Frame";
import { accessStamp } from "@/lib/domain/permissions";
import { THEME_KEY, themeChoice } from "@/lib/domain/theme";
import { MAX_NEW_PREFS, NEW_PREFIX } from "@/lib/domain/userPrefs";
import { getCurrentUser, hiddenTabsOf } from "@/lib/server/auth";
import { ownLine } from "@/lib/server/line";
import { getUserPrefsByPrefix } from "@/lib/server/userPrefs";
import { readViewSettings } from "@/lib/server/viewSettings";

// The pages built anew on Hadi (ADR 0134): a document of their own beside today's (app/(now)/layout.tsx), so neither
// one's styles reach the other. Same data, same rights, same addresses after /new.

export const metadata: Metadata = {
  title: "Steel Fabrication",
  applicationName: "Steel Fabrication",
  icons: { apple: "/icons/apple-touch-icon.png" },
};
export const viewport: Viewport = { width: "device-width", initialScale: 1, viewportFit: "cover" };

export default async function NewLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  const [views, jar, kept] = await Promise.all([readViewSettings(), cookies(), getUserPrefsByPrefix(user.id, NEW_PREFIX, MAX_NEW_PREFS)]);
  return (
    <html lang="en-GB" dir="ltr" suppressHydrationWarning>
      <body>
        <LineProvider line={ownLine(user)}>
          <TabAccessProvider hidden={[...hiddenTabsOf(user)]}>
            <ViewSettingsProvider value={views}>
              <AccessRefresh stamp={accessStamp(user)} />
              <Frame user={{ id: user.id, name: user.name, isAdmin: user.isAdmin, isOwner: user.isOwner }} theme={themeChoice(jar.get(THEME_KEY)?.value)} kept={kept}>{children}</Frame>
            </ViewSettingsProvider>
          </TabAccessProvider>
        </LineProvider>
      </body>
    </html>
  );
}
