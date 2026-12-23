"use client";

import { CornerCard } from "@/components/primitives";
import { useNewVersion } from "@/components/newVersion";

/** The corner card that offers a new version (components/newVersion.ts says when there is one). */
export function UpdateNotice() {
  const ready = useNewVersion();
  if (!ready) return null;
  return (
    // under the bar (z-30) like the assistant's button: the phone drawer and
    // the assistant's and inbox panels cover it
    <CornerCard
      role="status"
      title="A new version of the app is ready"
      className="z-[29]"
      actions={
        <>
          <button type="button" className="hd-btn hd-btn-main" onClick={ready.reload}>Reload now</button>
          <button type="button" className="hd-btn hd-btn-quiet" onClick={ready.later}>Later</button>
        </>
      }
    >
      It also updates by itself when you open another page or leave the app alone for 10 minutes, but not while you are typing.
    </CornerCard>
  );
}
