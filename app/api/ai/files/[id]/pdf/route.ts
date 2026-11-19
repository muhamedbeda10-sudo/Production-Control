import { getCurrentUser } from "@/lib/server/auth";
import { filePdf } from "@/lib/server/ai/filePdf";
import { storedFileHeaders } from "@/lib/domain/download";

// A sheet of the person's own in the assistant's chat — one it made, or one
// an inbox report of theirs carries — as a PDF report to download: the
// company header, each sheet as a table, the company art at the foot of the
// pages (lib/pdf/report.ts). Made on the way out from the file as it is kept;
// the same people may open it as the file itself (aiFileFor), and a file that
// is not a sheet has none.

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await getCurrentUser();
  if (!user) return new Response("Not found", { status: 404 });
  const id = Number((await params).id);
  if (!Number.isInteger(id) || id <= 0) return new Response("Not found", { status: 404 });
  const pdf = await filePdf(user.id, id);
  if (!pdf) return new Response("Not found", { status: 404 });
  return new Response(pdf.data, { headers: storedFileHeaders({ name: pdf.name, type: "application/pdf" }) });
}
