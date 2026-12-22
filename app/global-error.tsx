"use client";

import { useEffect } from "react";
import { Archivo } from "next/font/google";
import { ErrorState } from "@/components/ErrorState";
import { THEME_INIT_SCRIPT } from "@/components/themeInit";
import { isStaleDeployError, reloadForNewBuild } from "@/lib/domain/staleDeploy";
import "./globals.css";

// When the root layout itself fails (a data load behind the navigation threw):
// Next replaces the whole layout with this file, so it carries its own <html>
// and <body>, the stylesheet, the font and the theme class the layout would
// have applied. Same words as app/error.tsx — plain, the digest to quote, the
// retry. The detail stays in the server log.

const archivo = Archivo({
  variable: "--font-sans-latin",
  subsets: ["latin"],
  display: "swap",
});

export default function GlobalError({ error, unstable_retry }: { error: Error & { digest?: string }; unstable_retry: () => void }) {
  const stale = isStaleDeployError(error);
  useEffect(() => {
    if (stale) reloadForNewBuild();
    else console.error(error);
  }, [error, stale]);
  return (
    <html lang="en" dir="ltr" className={`${archivo.variable} h-full`} suppressHydrationWarning>
      <head>
        <title>Steel Fabrication</title>
        {/* The layout's theme script, repeated because the layout is gone. */}
        <script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
      </head>
      <body className="min-h-full flex flex-col antialiased">
        <main className="flex-1 w-full px-3 py-3 md:px-5 md:py-4">
          <div className="bg-surface border border-frame rounded-[10px]">
            {stale ? (
              <ErrorState title="A new version of the app was installed" detail="Nothing was changed. Reload the page to continue." onRetry={() => window.location.reload()} />
            ) : (
              <ErrorState
                detail={<>Nothing was changed. Try again; if it keeps failing, send the admin this reference: <code className="ltr">{error.digest ?? "—"}</code></>}
                onRetry={unstable_retry}
              />
            )}
          </div>
        </main>
      </body>
    </html>
  );
}
