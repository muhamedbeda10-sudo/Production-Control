import "server-only";
import { createHash, timingSafeEqual } from "node:crypto";

// The planner (the planning app beside this one) reads this app's data —
// the machines of Plant setup, the week's plan — over the server's own
// network, with no person signed in: it shows this key (PLANNING_SHARED_KEY,
// the same on both) in the X-Planning-Key header. Unset, nothing is served.

const sha256 = (s: string) => createHash("sha256").update(s).digest();

export function planningKeyOk(header: string | null): boolean {
  const key = (process.env.PLANNING_SHARED_KEY ?? "").trim();
  const given = (header ?? "").trim();
  if (key.length < 20 || !given) return false;
  // compared as hashes: equal lengths, in constant time
  return timingSafeEqual(sha256(given), sha256(key));
}
