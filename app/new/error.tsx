"use client";

import { useEffect } from "react";
import { Failed, Page } from "@/components/new/kit";
import { isStaleDeployError, reloadForNewBuild } from "@/lib/domain/staleDeploy";

/** A new page that failed to load: what happened, what is safe, a way on (as app/(now)/error.tsx). */
export default function Error({ error, unstable_retry }: { error: Error & { digest?: string }; unstable_retry: () => void }) {
  const stale = isStaleDeployError(error);
  useEffect(() => {
    if (stale) reloadForNewBuild();
    else console.error(error);
  }, [error, stale]);
  return <Page>{stale
    ? <Failed title="A new version of the app was installed" onRetry={() => window.location.reload()}>Nothing was changed. Reload the page to continue.</Failed>
    : <Failed title="This page did not load" onRetry={unstable_retry}>Nothing was changed. Try again; if it keeps failing, send this reference: <code>{error.digest ?? "–"}</code></Failed>}</Page>;
}
