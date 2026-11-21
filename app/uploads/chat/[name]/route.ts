import { serveUpload } from "@/lib/server/uploads";

// Chat attachments kept without Vercel Blob (local / self-hosted) — for the
// people of the message only (lib/server/uploads.ts).

export const dynamic = "force-dynamic";

export async function GET(_request: Request, { params }: { params: Promise<{ name: string }> }) {
  return serveUpload("chat", (await params).name);
}
