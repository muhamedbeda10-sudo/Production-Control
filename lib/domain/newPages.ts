// The pages being built anew on Hadi (ADR 0134) stand under /new, beside today's, on the same data. This file is the one
// place that knows which of them are made: a link inside /new opens the new page when it is there and today's when it is
// not. When the new pages take the place of today's, this file goes with the prefix. Pure.

const PREFIX = "/new";

/** The pages made so far, by today's address. */
export const NEW_PAGES: readonly string[] = ["/today", "/orders", "/trace", "/records", "/handover", "/reports", "/admin", "/login", "/no-access"];
/** Addresses under a page made so far that are not made yet. */
const NOT_YET: readonly string[] = ["/orders/find"];

const under = (path: string, base: string) => path === base || path.startsWith(`${base}/`);

/** Today's address of a new page ("/new/orders" -> "/orders"); any other address as it is. Rights and the menu read it. */
export const plainPath = (path: string): string => (under(path, PREFIX) ? path.slice(PREFIX.length) || "/" : path);

/** Where a link inside /new goes: the new page when it is made, else today's. */
export function newHref(href: string): string {
  const path = href.split(/[?#]/)[0];
  return NEW_PAGES.some((p) => under(path, p)) && !NOT_YET.some((p) => under(path, p)) ? `${PREFIX}${href}` : href;
}
