import { servePrivateBlob } from "@/lib/server/uploads";

// A photo or file kept in the PRIVATE Blob store (lib/server/uploads.ts) —
// read with the store's token for someone signed in who may open it; anyone
// else is told it is not there.

export const dynamic = "force-dynamic";

export async function GET(_request: Request, { params }: { params: Promise<{ path: string[] }> }) {
  return servePrivateBlob((await params).path);
}
