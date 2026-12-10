"use client";

// The message a save on the Close-out log leaves on the row (the save itself: useAction, components/FormAction.tsx).

export function Msg({ msg }: { msg: { ok: boolean; text: string } | null }) {
  if (!msg) return null;
  // read out as it comes: a failure at once, a success politely (audit UI-10)
  return <p role={msg.ok ? "status" : "alert"} className={`text-sm font-semibold ${msg.ok ? "text-ok-fg" : "text-bad-fg"}`}>{msg.text}</p>;
}
