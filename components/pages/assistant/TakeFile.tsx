"use client";

import { useRef, useState, useSyncExternalStore } from "react";
import { Download, Share2 } from "lucide-react";
import { IconButton, useToast } from "hadi-ui";
import { canSend, saveFile, sendFile } from "@/components/shareFile";

export interface Taken { file: Blob; name: string }
const never = () => () => undefined;

/** The two ways out of the chat for a picture or a file, the same under each, as icons (#1408): Download, and Send where
 *  the device has a way of its own. `get` answers the file, or why it did not come; `sample` = a file of its kind, to ask the device by. */
export function TakeFile({ get, sample, what, moves }: { get: () => Promise<Taken | string>; sample: readonly [name: string, type: string]; what: string; /** `get` keeps it itself, as long as it holds. */ moves?: boolean }) {
  const [busy, setBusy] = useState<"save" | "send" | null>(null), toast = useToast(), got = useRef<Taken | null>(null), [name, type] = sample;
  const sends = useSyncExternalStore(never, () => canSend(name, type), () => false);
  const take = async (how: "save" | "send") => {
    setBusy(how);
    // kept for a second press: a device opens its list only right after the press, and a slow file comes too late for it
    const file = got.current ?? await get().catch(() => "It could not be made. Try again.");
    let why: string | null = null;
    if (typeof file === "string") why = file;
    else { if (!moves) got.current = file; if (how === "save") saveFile(file.file, file.name); else why = await sendFile(file.file, file.name); }
    setBusy(null);
    if (why) toast(why);
  };
  return <span className="new-actions">
    <IconButton label="Download" aria-label={`Download ${what}`} icon={<Download size={16} aria-hidden />} busy={busy === "save"} disabled={busy === "send"} onClick={() => void take("save")} />
    {sends && <IconButton label="Send it" aria-label={`Send it: ${what}`} icon={<Share2 size={16} aria-hidden />} busy={busy === "send"} disabled={busy === "save"} onClick={() => void take("send")} />}
  </span>;
}

/** A name for the file on the person's device: the words of its title, in any language. */
export const fileName = (title: string, end: string): string => `${title.replace(/[^\p{L}\p{M}\p{N}]+/gu, " ").trim().slice(0, 80) || "file"}.${end}`;
