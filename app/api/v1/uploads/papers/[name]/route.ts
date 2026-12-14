import { apiCall } from "@/lib/server/apiTokens";
import { serveUpload } from "@/lib/server/uploads";

// GET /api/v1/uploads/papers/<name> — a kept paper (a recording's `files[].url` is /uploads/papers/<name>) read with the
// account's token (#651): the token is the gate (apiCall), then the screen's own check (serveUpload: log.read or
// papers.record) as that account.

export const dynamic = "force-dynamic";

export async function GET(request: Request, { params }: { params: Promise<{ name: string }> }) {
  const { name } = await params;
  return apiCall(request, () => serveUpload("papers", name));
}
