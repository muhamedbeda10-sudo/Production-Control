import Link from "next/link";
import { redirect } from "next/navigation";
import { Lock } from "lucide-react";
import { getCurrentUser, hiddenTabsOf } from "@/lib/server/auth";
import { firstVisiblePath, screenLabel, tabForPath } from "@/lib/domain/tabs";

export const metadata = { title: "No access — ATC" };
export const dynamic = "force-dynamic";

/** A screen this account may not open (`?from=` names it), or every screen closed for it (a new account before the
 *  owner opens any): said plainly, with the way to the first screen it does see (audit LIVE-5). */
export default async function NoAccessPage({ searchParams }: { searchParams: Promise<{ from?: string }> }) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  const hidden = hiddenTabsOf(user);
  const next = firstVisiblePath(hidden);
  const from = (await searchParams).from;
  const asked = typeof from === "string" ? screenLabel(from) : null;
  // opened by its own address with screens to see: nothing to say, the first one opens
  if (next && !asked) redirect(next);
  const nextLabel = next ? tabForPath(next)?.label ?? "your first screen" : null;
  return (
    <div className="max-w-lg mx-auto mt-10 sm:mt-16 px-4">
      <div className="rounded-xl border bg-surface p-6 text-center space-y-3">
        <span className="tone-tile tone-8 mx-auto" aria-hidden><Lock size={18} /></span>
        <h1 className="text-lg font-bold">{asked ? "No access to this screen" : "No screens open to your account"}</h1>
        <p className="text-sm text-muted">
          {asked
            ? <><span className="font-semibold text-foreground">{asked}</span> is not open to {user.name}.</>
            : <>The owner has not opened any screen for {user.name} yet.</>}
          {" "}Ask the owner to open {asked ? "it" : "the screens you need"} on Users &amp; Permissions.
        </p>
        {next && nextLabel && (
          <Link href={next} className="btn btn-primary btn-sm inline-flex">Go to {nextLabel}</Link>
        )}
      </div>
    </div>
  );
}
