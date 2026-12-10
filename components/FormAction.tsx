"use client";

// A save through a server action (ADR 0035): the pending state, and the message it leaves — on a form with
// `ActionNote` (components/ActionNote.tsx: a success as a note, a refusal as <FormError>), on a Closing row with `Msg`.
// A rejected call (network cut, server fault) stays a message here: thrown, React would hand it to the route's error
// boundary, which replaces the whole page and says nothing was changed when it may have been.

import { useCallback, useState, useTransition } from "react";
import { SAVE_UNCONFIRMED } from "@/components/ui";
import type { Result } from "@/lib/domain/result";

export function useAction() {
  const [pending, startTransition] = useTransition();
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const run = useCallback((fn: (fd: FormData) => Promise<Result<unknown, unknown>>, fd: FormData, okText: string, after?: () => void) => {
    startTransition(async () => {
      try {
        const res = await fn(fd);
        setMsg(res.ok ? { ok: true, text: okText } : { ok: false, text: res.error });
        if (res.ok) after?.();
      } catch {
        setMsg({ ok: false, text: SAVE_UNCONFIRMED });
      }
    });
  }, []);
  return { pending, msg, run };
}

export function Msg({ msg }: { msg: { ok: boolean; text: string } | null }) {
  if (!msg) return null;
  // read out as it comes: a failure at once, a success politely (audit UI-10)
  return <p role={msg.ok ? "status" : "alert"} className={`text-sm font-semibold ${msg.ok ? "text-ok-fg" : "text-bad-fg"}`}>{msg.text}</p>;
}
