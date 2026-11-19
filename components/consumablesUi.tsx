"use client";

import { useRouter } from "next/navigation";
import { useCallback, useState, useTransition } from "react";
import { SAVE_UNCONFIRMED } from "@/components/ui";

// What the CONSUMABLES screens share: running a server action with its message.

export type ConsumableActionResultLike = { ok: boolean; error?: string; department?: string; needsReason?: boolean; breaches?: string[] };
type ActionFn = (fd: FormData) => Promise<ConsumableActionResultLike>;

export function useConsumableAction() {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const run = useCallback(
    (fn: ActionFn, fd: FormData, okText: string, after?: (res: ConsumableActionResultLike) => void, onFail?: (res: ConsumableActionResultLike) => void) => {
      startTransition(async () => {
        // A rejected action must stay a message here, not reach the route's
        // error boundary — that replaces the whole log and claims nothing changed.
        try {
          const res = await fn(fd);
          setMsg(res.ok ? { ok: true, text: okText } : { ok: false, text: res.error ?? "Failed." });
          if (res.ok) {
            after?.(res);
            router.refresh();
          } else {
            onFail?.(res);
          }
        } catch {
          setMsg({ ok: false, text: SAVE_UNCONFIRMED });
        }
      });
    },
    [router]
  );
  return { pending, msg, run };
}

export function ActionMsg({ msg }: { msg: { ok: boolean; text: string } | null }) {
  if (!msg) return null;
  return <p className={`text-sm font-semibold ${msg.ok ? "text-ok-fg" : "text-bad-fg"}`} role="status">{msg.text}</p>;
}
