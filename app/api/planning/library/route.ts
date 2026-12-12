import { planningKeyOk } from "@/lib/server/planningKey";
import { libraryFiles } from "@/lib/server/planLibrary";

// The planning library as the planner's files (ADR 0043, #418): the models, cut parts, gaps, sheet cut times and fin
// rates kept here, each as the CSV the planner's engine reads, cell for cell (lib/domain/planLibrary.ts). The planner
// writes them over its library files before every engine run and capacity read (planner/97_App/core/main_app.py
// sync_library). Behind the planner's key (lib/server/planningKey.ts).

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  if (!planningKeyOk(request.headers.get("x-planning-key"))) return Response.json({ error: "Not allowed." }, { status: 401 });
  return Response.json({ files: await libraryFiles() }, { headers: { "Cache-Control": "no-store" } });
}
