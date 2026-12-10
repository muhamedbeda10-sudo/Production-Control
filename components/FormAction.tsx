"use client";

// A form's save through a server action (ADR 0035) on the admin screens (Users, Plant setup, Workers): the pending
// state, and what the save left — a success as a note, a refusal as the one <FormError> (`ActionNote`). A rejected
// call (network cut, server fault) stays a message here: thrown, React would hand it to the route's error boundary,
// which replaces the whole page. (The Closing log's rows have their own, components/CloseoutAction.tsx: one chunk
// fewer on that page.)

import { useCallback, useState, useTransition } from "react";
import { SAVE_UNCONFIRMED } from "@/components/ui";
import { FormError, Note } from "@/components/primitives";
import type { Result } from "@/lib/domain/result";

type Said = { ok: boolean; text: string } | null;

export function useAction() {
  const [pending, startTransition] = useTransition();
  const [msg, setMsg] = useState<Said>(null);
  const run = useCallback((fn: (fd: FormData) => Promise<Result<unknown>>, fd: FormData, okText: string, after?: () => void) => {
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
export function ActionNote({ msg, className = "" }: { msg: Said; className?: string }) {
  return msg && !msg.ok ? <FormError error={msg.text} className={className} /> : <Note msg={msg} className={className} />;
}
