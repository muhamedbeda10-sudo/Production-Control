import { getCurrentUser } from "@/lib/server/auth";
import { aiFileFor } from "@/lib/server/ai/fileAccess";
import { storedFileHeaders } from "@/lib/domain/download";

// A file someone attached in the assistant's chat, or that the assistant made
// for them, back to that person — the photo shown on their question, a sheet
// or PDF to download — and a file an automation's report carries, to the
// people the report went to (aiFileFor). A file is never changed once
// kept, so it can be cached by the browser; nothing else may open it (no
// other account, no frame, no script in it).

export const dynamic = "force-dynamic";

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await getCurrentUser();
  if (!user) return new Response("Not found", { status: 404 });
  const id = Number((await params).id);
  if (!Number.isInteger(id) || id <= 0) return new Response("Not found", { status: 404 });
  const f = await aiFileFor(user.id, id, { name: true, kind: true, type: true, data: true });
  if (!f) return new Response("Not found", { status: 404 });
  return new Response(new Uint8Array(f.data), { headers: storedFileHeaders({ name: f.name, type: f.type }, f.kind === "image") });
}
