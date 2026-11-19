import { getCurrentUser } from "@/lib/server/auth";
import { aiVisibleFor } from "@/lib/server/ai/access";
import { reportFormFor } from "@/lib/server/ai/reports";
import { XLSX_TYPE } from "@/lib/domain/aiFiles";
import { storedFileHeaders } from "@/lib/domain/download";

// The form a saved report keeps, as it was saved — blank, to check or to
// print — back to someone who may run the report: its owner, or anyone the
// assistant is opened to when it is shared. A report's form can be replaced,
// so it is never cached; nothing else may open it (no frame, no script).

export const dynamic = "force-dynamic";

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await getCurrentUser();
  if (!user || !(await aiVisibleFor(user))) return new Response("Not found", { status: 404 });
  const id = Number((await params).id);
  if (!Number.isInteger(id) || id <= 0) return new Response("Not found", { status: 404 });
  const form = await reportFormFor(user.id, id);
  if ("error" in form) return new Response("Not found", { status: 404 });
  return new Response(form.data, { headers: { ...storedFileHeaders({ name: form.name, type: XLSX_TYPE }), "Cache-Control": "private, no-store" } });
}
