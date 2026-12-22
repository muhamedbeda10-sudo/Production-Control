"use client";

import { useState } from "react";
import { avatarColor, initials } from "@/lib/domain/avatar";

/** A person's photo in a circle, or their initials on their colour — also
 *  when the photo cannot be loaded (an address left from the old Blob store). */
export function Avatar({ id, name, url, size = 32 }: { id: number; name: string; url?: string | null; size?: number }) {
  const box = { width: size, height: size };
  const [failed, setFailed] = useState<string | null>(null);
  if (url && failed !== url) {
    // eslint-disable-next-line @next/next/no-img-element -- runtime uploads
    return <img src={url} alt={name} style={box} onError={() => setFailed(url)} className="shrink-0 rounded-full object-cover bg-surface-2" />;
  }
  return (
    // the initials are drawn by the stylesheet (.avatar-initials): a picture, so a button around it is named by its
    // label alone, not "MB" plus the label (WCAG 2.5.3)
    <span
      aria-hidden
      data-initials={initials(name)}
      style={{ ...box, background: avatarColor(id), fontSize: Math.round(size * 0.38) }}
      className="avatar-initials shrink-0 rounded-full grid place-items-center font-extrabold text-white select-none"
    />
  );
}
