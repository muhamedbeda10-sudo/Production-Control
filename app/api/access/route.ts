import { getCurrentUser } from "@/lib/server/auth";
import { accessStamp } from "@/lib/domain/permissions";

// The fingerprint of the signed-in account's access (lib/domain/permissions
// accessStamp) — an open page asks now and then (components/AccessRefresh)
// and redraws its bar when the owner changed what the account sees. Nothing
// but the fingerprint goes out.

export const dynamic = "force-dynamic";

export async function GET() {
  const user = await getCurrentUser();
  const stamp = user ? accessStamp(user) : null;
  return Response.json({ stamp }, { status: user ? 200 : 401, headers: { "Cache-Control": "no-store" } });
}
