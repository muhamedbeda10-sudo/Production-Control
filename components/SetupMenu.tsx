"use client";

import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { Camera, LogOut, MonitorSmartphone, SlidersHorizontal, Trash2 } from "lucide-react";
import { NAV_ICON } from "@/components/NavBits";
import type { NavPage } from "@/lib/domain/appNav";
import { ThemeToggle } from "@/components/ThemeToggle";
import { Popover } from "@/components/Popover";
import { useConfirm } from "@/components/dialogs";
import { InstallApp } from "@/components/InstallApp";
import { Avatar } from "@/components/Avatar";
import { AVATAR_PX } from "@/lib/domain/avatar";
import { signOut, signOutEverywhere } from "@/lib/signOut";
import { removeAvatar, setAvatar } from "@/app/profile/actions";
import type { Result } from "@/lib/domain/result";

// The Setup button at the end of the top bar (ADR 0130): the plant's own pages (parts maps, factory settings, forms,
// users, change history), then the account: the photo, dark mode, installing the app and signing out.

/** The picked photo, cropped to its middle square and made AVATAR_PX wide —
 *  a phone's 5 MB picture leaves as a few dozen KB of JPEG. */
async function shrink(file: File): Promise<File> {
  const src = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = src;
    await img.decode();
    const side = Math.min(img.naturalWidth, img.naturalHeight);
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = AVATAR_PX;
    const ctx = canvas.getContext("2d");
    if (!ctx || side <= 0) throw new Error("This file cannot be read as a picture.");
    ctx.drawImage(img, (img.naturalWidth - side) / 2, (img.naturalHeight - side) / 2, side, side, 0, 0, AVATAR_PX, AVATAR_PX);
    const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, "image/jpeg", 0.85));
    if (!blob) throw new Error("This file cannot be read as a picture.");
    return new File([blob], "photo.jpg", { type: "image/jpeg" });
  } finally {
    URL.revokeObjectURL(src);
  }
}

export function SetupMenu({ user, links }: {
  links: readonly NavPage[];
  user: { id: number; name: string; avatarUrl?: string | null; isAdmin: boolean; isOwner?: boolean };
}) {
  const router = useRouter();
  const [err, setErr] = useState("");
  const [pending, start] = useTransition();
  const fileRef = useRef<HTMLInputElement>(null);
  const [confirm, confirmDialog] = useConfirm();

  const run = (work: () => Promise<Result<void>>) => {
    setErr("");
    start(async () => {
      try {
        const res = await work();
        if (res.ok) router.refresh();
        else setErr(res.error);
      } catch (e) {
        setErr(e instanceof Error ? e.message : "Failed.");
      }
    });
  };
  const pick = (file: File | undefined) => {
    if (!file) return;
    run(async () => {
      const fd = new FormData();
      fd.set("photo", await shrink(file));
      return setAvatar(fd);
    });
  };

  const role = user.isOwner ? "Owner" : user.isAdmin ? "Administrator" : "Signed in";
  return (
    <>
    {confirmDialog}
    <Popover
      className="relative shrink-0"
      role="menu"
      panelClassName="menu-panel setup-menu"
      trigger={(props, open) => (
        <button
          {...props}
          aria-label="Setup and account"
          title="Setup and account"
          className="top-setup"
          data-on={open || links.some((l) => l.on) || undefined}
        >
          <SlidersHorizontal size={18} aria-hidden />
        </button>
      )}
    >
      {(close) => (
        <>
          {links.map((l) => {
            const Icon = NAV_ICON[l.icon];
            return (
              <Link key={l.id} href={l.href} role="menuitem" className={`menu-row ${l.on ? "menu-row-on" : ""}`} aria-current={l.on ? "page" : undefined} title={l.title} onClick={close}>
                <Icon size={16} aria-hidden /> {l.label}
              </Link>
            );
          })}
          <div className="border-t my-1" />
          <div className="flex items-center gap-3 px-3 py-2.5">
            <Avatar id={user.id} name={user.name} url={user.avatarUrl} size={44} />
            <div className="min-w-0">
              <div className="text-sm font-bold truncate">{user.name}</div>
              <div className="text-xs text-muted">{role}</div>
            </div>
          </div>
          <input ref={fileRef} type="file" accept="image/*" className="hidden" onChange={(e) => { pick(e.target.files?.[0]); e.target.value = ""; }} />
          <button type="button" role="menuitem" className="menu-row" disabled={pending} onClick={() => fileRef.current?.click()}>
            <Camera size={16} aria-hidden />
            {pending ? "Saving…" : user.avatarUrl ? "Change photo" : "Add your photo"}
          </button>
          {user.avatarUrl && (
            <button type="button" role="menuitem" className="menu-row" disabled={pending} onClick={() => run(() => removeAvatar())}>
              <Trash2 size={16} aria-hidden />
              Remove photo
            </button>
          )}
          {err && <div className="px-3 pb-1 text-xs text-bad-fg">{err}</div>}
          <div className="border-t my-1" />
          <ThemeToggle />
          <InstallApp />
          <div className="border-t my-1" />
          <form action={signOut}>
            <button type="submit" role="menuitem" className="menu-row menu-row-danger">
              <LogOut size={16} aria-hidden />
              Sign out
            </button>
          </form>
          {/* asked in the app's own dialog, the menu closed under it; the answer signs out from here */}
          <button
            type="button" role="menuitem" className="menu-row menu-row-danger" disabled={pending}
            onClick={async () => {
              close();
              if (await confirm({ title: "Sign out everywhere?", body: "Every phone and computer this account is signed in on is signed out, this one too.", confirmLabel: "Sign out everywhere", danger: true })) start(() => signOutEverywhere());
            }}
          >
            <MonitorSmartphone size={16} aria-hidden />
            Sign out everywhere
          </button>
        </>
      )}
    </Popover>
    </>
  );
}
