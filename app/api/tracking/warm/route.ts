import { warmTracking } from "@/lib/server/tracking";

// Called by the server itself right after it starts (instrumentation.ts), so the first screen opened after a deploy
// finds the tracking inputs loaded and the newest day's run made. It returns nothing and reads nothing out; with the
// inputs already loaded it does nothing, so it is open (no sign-in) like the health check.
export const dynamic = "force-dynamic";

export async function GET() {
  await warmTracking();
  return new Response(null, { status: 204 });
}
