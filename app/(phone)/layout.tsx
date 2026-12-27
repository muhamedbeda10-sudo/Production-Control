import type { Metadata, Viewport } from "next";
import { cookies } from "next/headers";
import "hadi-ui/fonts.css";
import "hadi-ui/styles.css";
import "@/app/dark.css";
import "@/app/(app)/pages.css";
import "@/app/(app)/ahead.css";
import "./phone.css";
import { THEME_KEY, themeChoice } from "@/lib/domain/theme";

// The app as it is on a phone (#1375): the assistant alone, a document of its own with no menu and no page.

export const metadata: Metadata = {
  title: "ATC",
  applicationName: "Steel Fabrication",
  appleWebApp: { capable: true, title: "Steel Fabrication", statusBarStyle: "default" },
  icons: { apple: "/icons/apple-touch-icon.png" },
};

/** The page is as high as what the keyboard leaves of the screen, so the box stands above it. The bar of the phone takes
 *  the page's colour; the page sets it again when the person changes the look. */
export async function generateViewport(): Promise<Viewport> {
  const theme = themeChoice((await cookies()).get(THEME_KEY)?.value), light = "#ffffff", dark = "#1f1f1f";
  return {
    width: "device-width", initialScale: 1, viewportFit: "cover", interactiveWidget: "resizes-content",
    themeColor: theme ? (theme === "dark" ? dark : light) : [{ media: "(prefers-color-scheme: light)", color: light }, { media: "(prefers-color-scheme: dark)", color: dark }],
  };
}

export default function PhoneLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="en-GB" dir="ltr" suppressHydrationWarning><body>{children}</body></html>;
}
