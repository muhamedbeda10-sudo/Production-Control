"use client";

import type { ReactNode } from "react";
import { PhoneCall } from "lucide-react";
import type { Push } from "@/lib/tracking/panelSays";

/** The first thing on a panel: what to do now and whom to call. `more` stands beside the call, such as a button that
 *  sends the same words on. */
export function PushCard({ push, more }: { push: Push; more?: ReactNode }) {
  return (
    <section className="thing-push" data-tone={push.tone} aria-label="What to push now">
      <div><b>{push.title}</b>{push.says && <p>{push.says}</p>}</div>
      {(push.call || more) && <span>{push.call && <span className="thing-call"><PhoneCall size={18} aria-hidden />Call {push.call}</span>}{more}</span>}
    </section>
  );
}
