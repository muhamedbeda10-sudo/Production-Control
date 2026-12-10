import type { Metadata, Viewport } from "next";
import { Inter } from "next/font/google";
import "./globals.css";
import { AppNav } from "@/components/AppNav";
import { AppClockTicker } from "@/components/AppClockTicker";
import { AiPanel, AiPanelProvider } from "@/components/AiPanel";
import { TableFill } from "@/components/TableFill";
import { TableCards } from "@/components/TableCards";
import { AskAiAnywhere } from "@/components/AskAi";
import { InboxAlerts } from "@/components/InboxAlerts";
import { InboxPanel, InboxPanelProvider } from "@/components/InboxPanel";
import { TouchLongPress } from "@/components/TouchLongPress";
import { UpdateNotice } from "@/components/UpdateNotice";
import { AccessRefresh } from "@/components/AccessRefresh";
import { TabAccessProvider } from "@/components/TabAccess";
import { LineProvider } from "@/components/LineContext";
import { FlagsProvider } from "@/components/FlagsContext";
import { flagsFor } from "@/lib/server/flags";
import { getCurrentUser, hiddenTabsOf, userPerms } from "@/lib/server/auth";
import { accessStamp } from "@/lib/domain/permissions";
import { getUserPrefsByPrefix } from "@/lib/server/userPrefs";
import { MAX_TABLE_ORDERS, TABLE_ORDER_PREFIX } from "@/lib/domain/columnOrder";
import { ColumnOrder } from "@/components/ColumnOrder";
import { ownLine } from "@/lib/server/line";
import { aiVisibleFor } from "@/lib/server/ai/access";
import { inboxState } from "@/lib/server/inbox";
import { NO_INBOX_HEAD } from "@/lib/domain/inbox";
import { SPLASH_INIT_SCRIPT, THEME_INIT_SCRIPT } from "@/components/themeInit";
import { AiSplash } from "@/components/AiSplash";

const inter = Inter({
  variable: "--font-sans-latin",
  subsets: ["latin"],
  display: "swap",
});

export const metadata: Metadata = {
  title: "Steel Fabrication",
  description: "Arabian Transformers Co. — steel fabrication ERP system",
  applicationName: "Steel Fabrication",
  // installed from Safari's "Add to Home Screen" on an iPhone or iPad
  appleWebApp: { capable: true, title: "Steel Fabrication", statusBarStyle: "black" },
  icons: { apple: "/icons/apple-touch-icon.png" },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  // an iPhone's notch and home bar: the page runs under them, and the bars
  // keep clear with env(safe-area-inset-*)
  viewportFit: "cover",
  // no themeColor: the theme script (components/themeInit.ts) owns that meta,
  // so the bar follows the app's light / dark choice and not only the device's
};

export default async function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  const user = await getCurrentUser(); // null on /login (proxy guards the rest)
  // where a screen whose address names no line opens for this person
  const line = ownLine(user);
  // the keyed tabs hidden from whom lacks their key too
  const hiddenTabs = hiddenTabsOf(user);
  // every read the bar needs, at once
  const [ai, inbox, tableOrders, flags] = user
    ? await Promise.all([
        aiVisibleFor(user), inboxState(user.id),
        getUserPrefsByPrefix(user.id, TABLE_ORDER_PREFIX, MAX_TABLE_ORDERS),
        flagsFor(user),
      ])
    : [false, { ...NO_INBOX_HEAD, any: false }, [], await flagsFor(null)];

  return (
    <html lang="en" dir="ltr" className={`${inter.variable} h-full ${user ? "has-side has-bottom" : ""}`} suppressHydrationWarning>
      <head>
        {/* Applied before paint so there is no light/dark flash on load: the
            choice made on the toggle and remembered, else the device's own
            light or dark. */}
        <script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
        {/* in the head signed in or not: added by the client render that follows the sign-in, a script is never run
            and React reports it in the console (audit LIVE-2). Without an account no splash is drawn at all. */}
        <script dangerouslySetInnerHTML={{ __html: SPLASH_INIT_SCRIPT }} />
      </head>
      <body className="min-h-full flex flex-col antialiased">
        {/* the keyboard's first stop: past the menu, straight to the page (audit UI-24) */}
        {user && <a href="#main" className="skip-link">Skip to the page</a>}
        <TouchLongPress />
        {user && <AiSplash />}
        <LineProvider line={line}>
        <TabAccessProvider hidden={[...hiddenTabs]}>
        <FlagsProvider flags={flags}>
        <AiPanelProvider config={{ ai, isOwner: !!user?.isOwner }}>
        <InboxPanelProvider>
        {user && (
          <AppNav
            user={{ id: user.id, name: user.name, isAdmin: user.isAdmin, isOwner: user.isOwner, perms: [...userPerms(user)], avatarUrl: user.avatarUrl }}
            ai={ai}
            inbox={inbox}
          />
        )}
        {user && <AppClockTicker />}
        {user && <UpdateNotice />}
        {user && <AccessRefresh stamp={accessStamp(user)} />}
        <main id="main" className="flex-1 w-full px-3 py-3 md:px-5 md:py-4">
          {children}
          {user && <TableFill />}
          {user && <TableCards />}
          {user && <ColumnOrder saved={tableOrders} />}
          {user && <AiPanel isOwner={user.isOwner} />}
          {user && <AskAiAnywhere />}
          {user && <InboxPanel />}
          {user && <InboxAlerts initial={{ unread: inbox.unread, latestId: inbox.latestId }} />}
        </main>
        </InboxPanelProvider>
        </AiPanelProvider>
        </FlagsProvider>
        </TabAccessProvider>
        </LineProvider>
      </body>
    </html>
  );
}
