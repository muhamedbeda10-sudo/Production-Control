import { serveUpload } from "@/lib/server/uploads";

// Worklist note photos kept without Vercel Blob (local / self-hosted) — for
// someone signed in (lib/server/uploads.ts).

export const dynamic = "force-dynamic";

export async function GET(_request: Request, { params }: { params: Promise<{ name: string }> }) {
  return serveUpload("notes", (await params).name);
}
