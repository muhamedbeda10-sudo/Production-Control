"use client";

import { FormError, Note } from "@/components/primitives";

/** What a form's save left (`useAction`, components/FormAction.tsx): a success as a note, a refusal as the one
 *  <FormError> (ADR 0035). Its own module, so only the screens that show it load it. */
export function ActionNote({ msg, className = "" }: { msg: { ok: boolean; text: string } | null; className?: string }) {
  return msg && !msg.ok ? <FormError error={msg.text} className={className} /> : <Note msg={msg} className={className} />;
}
