import { getCurrentUser, hiddenTabsOf } from "@/lib/server/auth";
import { canSeePath } from "@/lib/domain/tabs";
import { reportFor } from "@/lib/server/tracking";
import { linkNote } from "@/lib/tracking/notes";

// The popup of a number on the production report (D202, the sheet's cell notes): ?day=&shift=&gid=&k= names the
// Sources block or the Details MO the number links to; the answer is its short card as text. Served to an account that
// sees the report.

export const dynamic = "force-dynamic";
const NO_STORE = { "Cache-Control": "no-store" };

export async function GET(request: Request) {
  const user = await getCurrentUser();
  if (!user) return Response.json({ error: "Sign in to read the report." }, { status: 401, headers: NO_STORE });
  if (!canSeePath(hiddenTabsOf(user), "/report")) return Response.json({ error: "The report is not among your screens." }, { status: 403, headers: NO_STORE });
  const q = new URL(request.url).searchParams;
  const gid = Number(q.get("gid")), k = Number(q.get("k"));
  if (!Number.isInteger(gid) || !Number.isInteger(k) || k < 0) return Response.json({ error: "Which number?" }, { status: 400, headers: NO_STORE });
  const rep = await reportFor(q.get("day"), q.get("shift"));
  if (!rep) return Response.json({ text: "" }, { headers: NO_STORE });
  const text = linkNote(gid, k, rep.out.src?.rows ?? null, rep.out.det?.rows ?? null);
  return Response.json({ text }, { headers: NO_STORE });
}
