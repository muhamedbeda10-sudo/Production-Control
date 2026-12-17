"use client";

import { useEffect } from "react";
import { ErrorState } from "@/components/ErrorState";
import { isStaleDeployError, reloadForNewBuild } from "@/lib/domain/staleDeploy";

// When a page fails to load: say so plainly, keep the navigation, offer the
// retry. The detail stays in the server log (production hides the message);
// the digest is what to quote when reporting it. A page opened before a
// deploy fails on the old build's actions and chunks: it reloads itself into
// the new one (once), and its retry is a reload.
export default function Error({ error, unstable_retry }: { error: Error & { digest?: string }; unstable_retry: () => void }) {
  const stale = isStaleDeployError(error);
  useEffect(() => {
    if (stale) reloadForNewBuild();
    else console.error(error);
  }, [error, stale]);
  if (stale) {
    return (
      <div className="bg-surface border border-frame rounded-[10px]">
        <ErrorState title="A new version of the app was installed" detail="Nothing was changed. Reload the page to continue." onRetry={() => window.location.reload()} />
      </div>
    );
  }
  return (
    <div className="bg-surface border border-frame rounded-[10px]">
      <ErrorState
        detail={<>Nothing was changed. Try again; if it keeps failing, send the admin this reference: <code className="ltr">{error.digest ?? "—"}</code></>}
        onRetry={unstable_retry}
      />
    </div>
  );
}
