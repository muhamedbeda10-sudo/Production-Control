import { servePaperPreview } from "@/lib/server/paperPreview";

// A kept sheet paper's preview for the Log's paper viewer (its sheets as text), for whom may open the paper itself
// (lib/server/paperPreview.ts → readUpload).

export const dynamic = "force-dynamic";

export async function GET(_request: Request, { params }: { params: Promise<{ name: string }> }) {
  return servePaperPreview((await params).name);
}
