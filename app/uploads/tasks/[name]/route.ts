import { serveUpload } from "@/lib/server/uploads";

// A task's photos and files kept without Vercel Blob (local / self-hosted) —
// for the task's giver and people only (lib/server/uploads.ts).

export const dynamic = "force-dynamic";

export async function GET(_request: Request, { params }: { params: Promise<{ name: string }> }) {
  return serveUpload("tasks", (await params).name);
}
