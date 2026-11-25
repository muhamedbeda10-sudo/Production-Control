import { serveUpload } from "@/lib/server/uploads";

// People's photos on their round button, kept in the app's own uploads
// folder — for someone signed in (lib/server/uploads.ts).

export const dynamic = "force-dynamic";

export async function GET(_request: Request, { params }: { params: Promise<{ name: string }> }) {
  return serveUpload("avatars", (await params).name);
}
