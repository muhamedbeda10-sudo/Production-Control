"use client";

// A form's save through a server action (ADR 0035): the pending state and the message it leaves — the success in the
// ok tone, a refusal as <FormError> (`ActionNote`). A rejected call (network cut, server fault) stays a message here:
// thrown, React would hand it to the route's error boundary, which replaces the whole page.

import { useCallback, useState, useTransition } from "react";
import { SAVE_UNCONFIRMED } from "@/components/ui";
import { FormError, Note } from "@/components/primitives";
import type { Result } from "@/lib/domain/result";

export type ActionMsg = { ok: boolean; text: string } | null;

export function useAction() {
  const [pending, startTransition] = useTransition();
  const [msg, setMsg] = useState<ActionMsg>(null);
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

/** What a save left: a success as a note, a refusal as the one <FormError>. */
export function ActionNote({ msg, className = "" }: { msg: ActionMsg; className?: string }) {
  return msg && !msg.ok ? <FormError error={msg.text} className={className} /> : <Note msg={msg} className={className} />;
}
