"use client";

import { useEffect } from "react";
import { Failed, HadiProvider } from "hadi-ui";
import { Page } from "@/components/pages/Page";
import "hadi-ui/fonts.css";
import "hadi-ui/styles.css";
import "@/app/dark.css";
import { useThemeChoice } from "@/components/themeChoice";
import { isStaleDeployError, reloadForNewBuild } from "@/lib/domain/staleDeploy";

// When the root layout itself fails (a data load behind the navigation threw): Next replaces the whole layout with this
// file, so it carries its own document and look. Same words as app/(app)/error.tsx. The detail stays in the server log.

export default function GlobalError({ error, unstable_retry }: { error: Error & { digest?: string }; unstable_retry: () => void }) {
  const stale = isStaleDeployError(error), theme = useThemeChoice(null);
  useEffect(() => {
    if (stale) reloadForNewBuild();
    else console.error(error);
  }, [error, stale]);
  return (
    <html lang="en-GB" dir="ltr" suppressHydrationWarning>
      <head><title>Steel Fabrication</title></head>
      <body>
        <HadiProvider fullPage density="compact" locale="en-GB" theme={theme}>
          <Page>{stale
            ? <Failed title="A new version of the app was installed" onRetry={() => window.location.reload()}>Nothing was changed. Reload the page to continue.</Failed>
            : <Failed title="This page did not load" onRetry={unstable_retry}>Nothing was changed. Try again; if it keeps failing, send this reference: <code>{error.digest ?? "–"}</code></Failed>}</Page>
        </HadiProvider>
      </body>
    </html>
  );
}
