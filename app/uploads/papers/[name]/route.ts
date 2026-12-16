import { serveUpload } from "@/lib/server/uploads";

// The production papers Record papers read (H4), kept in the app's own uploads folder — for whom sees the Log or records
// papers (lib/server/uploads.ts).

export const dynamic = "force-dynamic";

// `?as=` = the name it is saved under (a form's own name, not its stored hash)
export async function GET(request: Request, { params }: { params: Promise<{ name: string }> }) {
  return serveUpload("papers", (await params).name, new URL(request.url).searchParams.get("as"));
}
