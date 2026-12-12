import { planningKeyOk } from "@/lib/server/planningKey";
import { weekPlanFeed } from "@/lib/server/weekPlans";

// The week's plan as the planner reads it (lib/domain/planningFeed.ts, built by lib/server/weekPlans.ts): the
// WEEK-nn workbook imported here once — Import plans — is the planner's demand and due dates, so the planner keeps no
// upload of its own. The transformers' weekly plan; ?week=N names one, else the newest. Behind the planner's key
// (lib/server/planningKey.ts). Each MO's line, kVA and rating come from the engine (the Plan Tracker's rows), as the
// screens show them; so does the backlog the engine adds to the week (ADR 0049), carried as balance so the planner
// plans it first (ADR 0052).

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  if (!planningKeyOk(request.headers.get("x-planning-key"))) return Response.json({ error: "Not allowed." }, { status: 401 });
  const asked = Number(new URL(request.url).searchParams.get("week"));
  const feed = await weekPlanFeed(Number.isInteger(asked) && asked > 0 ? asked : null);
  if (typeof feed === "string") return Response.json({ error: feed }, { status: 404 });
  return Response.json(feed, { headers: { "Cache-Control": "no-store" } });
}
