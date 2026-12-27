import type { Metadata, Viewport } from "next";
import { cookies } from "next/headers";
import "hadi-ui/fonts.css";
import "hadi-ui/styles.css";
import "@/app/dark.css";
import "@/app/(app)/pages.css";
import { Door } from "@/components/pages/Door";
import { THEME_KEY, themeChoice } from "@/lib/domain/theme";

// The way in, for whoever is not signed in yet: a document of its own, with no menu and nothing of the factory on it.

export const metadata: Metadata = { title: "Sign in — ATC", applicationName: "Steel Fabrication", icons: { apple: "/icons/apple-touch-icon.png" } };
export const viewport: Viewport = { width: "device-width", initialScale: 1, viewportFit: "cover" };

export default async function DoorLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  const jar = await cookies();
  return (
    <html lang="en-GB" dir="ltr" suppressHydrationWarning>
      <body><Door theme={themeChoice(jar.get(THEME_KEY)?.value)}>{children}</Door></body>
    </html>
  );
}
