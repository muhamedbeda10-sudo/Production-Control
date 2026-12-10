import Link from "next/link";
import { MapPinOff } from "lucide-react";

export const metadata = { title: "Page not found — ATC" };

/** An address the app does not have (a typo, an old bookmark of a page that left): said plainly in the app's own look,
 *  inside its menu, with the way home (audit UI-12, LIVE-10). The home page opens the first screen the account sees. */
export default function NotFound() {
  return (
    <div className="max-w-lg mx-auto mt-10 sm:mt-16 px-4">
      <div className="rounded-xl border bg-surface p-6 text-center space-y-3">
        <span className="tone-tile tone-3 mx-auto" aria-hidden><MapPinOff size={18} /></span>
        <h1 className="text-lg font-bold">Page not found</h1>
        <p className="text-sm text-muted">
          There is no page at this address. It may have been typed wrong, or the page has left the app — use the menu,
          or go to your first screen.
        </p>
        <Link href="/" className="btn btn-primary btn-sm inline-flex">Go to your first screen</Link>
      </div>
    </div>
  );
}
