import { AiRing } from "@/components/AiRing";
import { aiRingFor } from "@/lib/server/aiRing";
import type { Metadata, Viewport } from "next";
import { Inter } from "next/font/google";
import { SpeedInsights } from "@vercel/speed-insights/next";
import "./globals.css";
import { AppNav } from "@/components/AppNav";
import { AutomationTicker } from "@/components/AutomationTicker";
import { parseAiHeadTools } from "@/lib/domain/aiHeadTools";
import { AiPanel, AiPanelProvider } from "@/components/AiPanel";
import { TableFill } from "@/components/TableFill";
import { TableCards } from "@/components/TableCards";
import { AskAiAnywhere } from "@/components/AskAi";
import { InboxAlerts } from "@/components/InboxAlerts";
import { FloorReminderAlerts } from "@/components/FloorReminders";
import { openRemindersSafe, receivingDepts } from "@/lib/server/floorReminders";
import { InboxPanel, InboxPanelProvider } from "@/components/InboxPanel";
import { TouchLongPress } from "@/components/TouchLongPress";
import { UpdateNotice } from "@/components/UpdateNotice";
import { AccessRefresh } from "@/components/AccessRefresh";
import { TabAccessProvider } from "@/components/TabAccess";
import { LineProvider } from "@/components/LineContext";
import { getCurrentUser, hiddenTabsOf, userPerms } from "@/lib/server/auth";
import { accessStamp } from "@/lib/domain/permissions";
import { getSettings } from "@/lib/server/data";
import { getUserPrefsByPrefix } from "@/lib/server/userPrefs";
import { MAX_TABLE_ORDERS, TABLE_ORDER_PREFIX } from "@/lib/domain/columnOrder";
import { ColumnOrder } from "@/components/ColumnOrder";
import { ownLine } from "@/lib/server/line";
import { aiVisibleFor } from "@/lib/server/ai/access";
import { inboxState } from "@/lib/server/inbox";
import { NO_INBOX_HEAD } from "@/lib/domain/inbox";
import { SIDE_INIT_SCRIPT, SPLASH_INIT_SCRIPT, THEME_INIT_SCRIPT } from "@/components/themeInit";
import { AiSplash } from "@/components/AiSplash";

const inter = Inter({
  variable: "--font-sans-latin",
  subsets: ["latin"],
  display: "swap",
});

export const metadata: Metadata = {
  title: "ATC — Steel Fabrication (ERP System)",
  description: "Arabian Transformers Co. — steel fabrication ERP system",
  applicationName: "ATC ERP",
  // installed from Safari's "Add to Home Screen" on an iPhone or iPad
  appleWebApp: { capable: true, title: "ATC ERP", statusBarStyle: "black" },
  icons: { apple: "/icons/apple-touch-icon.png" },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: [
    // = the top bar's surface (--surface), one per theme
    { media: "(prefers-color-scheme: dark)", color: "#1a1f26" },
    { media: "(prefers-color-scheme: light)", color: "#ffffff" },
  ],
};

export default async function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  const user = await getCurrentUser(); // null on /login (proxy guards the rest)
  const perms = user ? userPerms(user) : new Set<string>();
  // where a screen whose address names no line opens for this person
  const line = ownLine(user);
  // the keyed tabs hidden from whom lacks their key too
  const hiddenTabs = hiddenTabsOf(user);
  // every read the bar needs, at once
  // the Floor's reminders: for whoever records at a department the next one can remind
  const reminded = !!user && receivingDepts(user).length > 0;
  const [settings, ai, inbox, tableOrders, aiRing, reminders] = user
    ? await Promise.all([
        getSettings(), aiVisibleFor(user), inboxState(user.id),
        getUserPrefsByPrefix(user.id, TABLE_ORDER_PREFIX, MAX_TABLE_ORDERS),
        // the AI ring: for whoever holds its key — the assistant's tiles and the pages open to them
        aiRingFor(user),
        // the open reminders waiting on their departments — the popup's list
        reminded ? openRemindersSafe(user) : null,
      ])
    : [null, false, { ...NO_INBOX_HEAD, any: false }, [], null, null];

  return (
    <html lang="en" dir="ltr" className={`${inter.variable} h-full ${user ? "has-side" : ""}`} suppressHydrationWarning>
      <head>
        {/* Applied before paint so there is no light/dark flash on load: the
            choice made on the toggle and remembered, else the device's own
            light or dark. */}
        <script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
        {user && <script dangerouslySetInnerHTML={{ __html: SPLASH_INIT_SCRIPT }} />}
        {/* the sidebar folded or open, as last left — before paint, so the page does not jump */}
        {user && <script dangerouslySetInnerHTML={{ __html: SIDE_INIT_SCRIPT }} />}
      </head>
      <body className="min-h-full flex flex-col antialiased">
        <TouchLongPress />
        {user && <AiSplash />}
        <LineProvider line={line}>
        <TabAccessProvider hidden={[...hiddenTabs]} admin={!!user?.isAdmin}>
        <AiPanelProvider config={{ ai, automations: perms.has("ai.automations"), isOwner: !!user?.isOwner }}>
        <InboxPanelProvider>
        {user && (
          <AppNav
            user={{ id: user.id, name: user.name, isAdmin: user.isAdmin, isOwner: user.isOwner, perms: [...userPerms(user)], avatarUrl: user.avatarUrl }}
            ai={ai}
            inbox={inbox}
          />
        )}
        {user && <AutomationTicker />}
        {user && <UpdateNotice />}
        {user && <AccessRefresh stamp={accessStamp(user)} />}
        <main className="flex-1 w-full px-3 py-3 md:px-5 md:py-4">
          {children}
          {user && <TableFill />}
          {user && <TableCards />}
          {user && <ColumnOrder saved={tableOrders} />}
          {user && <AiPanel isOwner={user.isOwner} headTools={parseAiHeadTools(settings?.aiHeadTools)} />}
          {user && <AskAiAnywhere />}
          {aiRing && <AiRing tiles={aiRing.tiles} kept={aiRing.kept} allowed={aiRing.allowed} own={aiRing.own} look={aiRing.look} ownLook={aiRing.ownLook} />}
          {user && <InboxPanel />}
          {user && <InboxAlerts initial={{ unread: inbox.unread, latestId: inbox.latestId }} />}
          {/* what the next department holds and this person's has not recorded — the owner opens it from the Floor page */}
          {user && reminders && <FloorReminderAlerts initial={reminders} head={{ unread: inbox.unread, latestId: inbox.latestId }} auto={!user.isOwner} userId={user.id} />}
        </main>
        </InboxPanelProvider>
        </AiPanelProvider>
        <SpeedInsights />
        </TabAccessProvider>
        </LineProvider>
      </body>
    </html>
  );
}
