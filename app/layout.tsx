import type { Metadata, Viewport } from "next";
import { Archivo } from "next/font/google";
import "./globals.css";
import "./operations.css";
import "./workspace.css";
import "./flow.css";
import { AppNav } from "@/components/AppNav";
import { SIDE_PANEL_ID } from "@/components/SidePanel";
import { TableFill } from "@/components/TableFill";
import { TableCards } from "@/components/TableCards";
import { TableAlign } from "@/components/TableAlign";
import { TouchLongPress } from "@/components/TouchLongPress";
import { UpdateNotice } from "@/components/UpdateNotice";
import { AccessRefresh } from "@/components/AccessRefresh";
import { TabAccessProvider } from "@/components/TabAccess";
import { LineProvider } from "@/components/LineContext";
import { getCurrentUser, hiddenTabsOf, userPerms } from "@/lib/server/auth";
import { accessStamp } from "@/lib/domain/permissions";
import { getUserPrefsByPrefix } from "@/lib/server/userPrefs";
import { MAX_TABLE_ORDERS, TABLE_ORDER_PREFIX } from "@/lib/domain/columnOrder";
import { MAX_TABLE_WIDTHS, TABLE_WIDTH_PREFIX } from "@/lib/domain/columnWidths";
import { ColumnOrder } from "@/components/ColumnOrder";
import { ViewSettingsProvider } from "@/components/ViewSettings";
import { readViewSettings } from "@/lib/server/viewSettings";
import { NO_VIEW_SETTINGS } from "@/lib/domain/viewSettings";
import { ownLine } from "@/lib/server/line";
import { THEME_INIT_SCRIPT } from "@/components/themeInit";

// Archivo with its width axis (#1256): text at its normal width, the large figures condensed (font-stretch 75 %)
const archivo = Archivo({
  axes: ["wdth"],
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
  const [tableOrders, tableWidths, views] = user
    ? await Promise.all([getUserPrefsByPrefix(user.id, TABLE_ORDER_PREFIX, MAX_TABLE_ORDERS), getUserPrefsByPrefix(user.id, TABLE_WIDTH_PREFIX, MAX_TABLE_WIDTHS), readViewSettings()])
    : [[], [], NO_VIEW_SETTINGS];

  return (
    <html lang="en" dir="ltr" className={`${archivo.variable} h-full ${user ? "has-side has-bottom" : ""}`} suppressHydrationWarning>
      <head>
        {/* Applied before paint so there is no light/dark flash on load: the
            choice made on the toggle and remembered, else the device's own
            light or dark. */}
        <script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
      </head>
      <body className="min-h-full flex flex-col antialiased">
        {/* the keyboard's first stop: past the menu, straight to the page (audit UI-24) */}
        {user && <a href="#main" className="skip-link">Skip to the page</a>}
        <TouchLongPress />
        <LineProvider line={line}>
        <TabAccessProvider hidden={[...hiddenTabs]}>
        <ViewSettingsProvider value={views}>
        {user && (
          <AppNav
            user={{ id: user.id, name: user.name, isAdmin: user.isAdmin, isOwner: user.isOwner, perms: [...userPerms(user)], avatarUrl: user.avatarUrl }}
          />
        )}
        {user && <UpdateNotice />}
        {user && <AccessRefresh stamp={accessStamp(user)} />}
        <main id="main" className="flex-1 w-full px-3 py-3 md:px-5 md:py-4">
          {/* the page, and beside it the details of one of its rows (components/SidePanel) */}
          <div className="page-split">
            <div className="page-main">{children}</div>
            <div id={SIDE_PANEL_ID} className="page-side" />
          </div>
          {user && <TableFill />}
          {user && <TableCards />}
          {user && <TableAlign />}
          {user && <ColumnOrder saved={tableOrders} widths={tableWidths} />}
        </main>
        </ViewSettingsProvider>
        </TabAccessProvider>
        </LineProvider>
      </body>
    </html>
  );
}
