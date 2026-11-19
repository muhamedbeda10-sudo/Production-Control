"use client";

import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { useCanSee, useIsAdmin } from "@/components/TabAccess";

/** The first step out of an empty screen: a button to the page where the
 *  missing thing is made (the import, the day's attendance, a setting).
 *  Nothing is drawn for an account that cannot open that page — one that has
 *  the screen switched off, or is not an admin where the page is the admins'
 *  (`admin`) — and the hint beside it still says where the step is taken. */
export function PageLink({ href, admin = false, children }: { href: string; admin?: boolean; children: React.ReactNode }) {
  const canSee = useCanSee();
  const isAdmin = useIsAdmin();
  if ((admin && !isAdmin) || !canSee(href.split("?")[0])) return null;
  return (
    <Link href={href} className="btn btn-sm btn-secondary">
      {children}
      <ArrowRight size={13} aria-hidden />
    </Link>
  );
}
