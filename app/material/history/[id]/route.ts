import { storedFileHeaders } from "@/lib/domain/download";
import { materialImportFile, materialViewer } from "@/lib/server/materialHistory";

// An uploaded material sheet, as it came — the History's download. Anyone who
// sees the MATERIAL tab may take it; nobody else learns it exists.

export const dynamic = "force-dynamic";

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!(await materialViewer())) return new Response("Not found", { status: 404 });
  const id = Number((await params).id);
  if (!Number.isInteger(id) || id <= 0) return new Response("Not found", { status: 404 });
  const f = await materialImportFile(id);
  if (!f) return new Response("Not found", { status: 404 });
  return new Response(new Uint8Array(f.data), { headers: storedFileHeaders(f) });
}
