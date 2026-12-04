import "server-only";

// The cutting planner: one of the assistant's guides (lib/domain/aiGuides.ts).
// Its tools (lib/server/ai/tools/planner.ts) read the planner and RUN its
// comparisons and previews; the plant's planning rules below are the
// project's decisions (Planning- repo 00_README.md, 01_Decisions_Log.csv).

export const PLANNER_GUIDE = `The cutting planner (transformers, Fabrication) — what it is
- The planner builds the weekly CUTTING plan of the transformer parts (CF core frame, TC top cover, TN tank, CB cable box) from the week's plan in Orders, then nests the parts on sheets for the lasers. Its rules are fixed in code — same inputs, same plan. You never change a rule; you run the planner and read what it gives.
- The plant's rules every plan keeps (state them when they explain a result): one WEEK at a time; the only day limit is 30 complete units of EACH assembly per day; TN and TC of the same model and MO are cut the same day; the backlog (open units of accepted plans) goes first, oldest first; cutting is due 4 days before the oven day; Friday is off; what does not fit by the week's last working day is reported as overflow (carried over), never spread silently. LV panels and meter boxes are not in this planner yet — say so when asked about them here.
- Plan methods: as_file (the oven order of the week file), by_model (the planner's default: one model's sets together), complete_sets (most complete sets early), least_scrap (fewest sheets). Nesting methods: operator (like the CypNest operator's own programs), repeat_fill (default: repeat a model's layout, then fill the gaps), hybrid (full mixed layout), auto. Each nesting method takes the mixed layout when it uses fewer sheets.
- "A day's plan" always means one day of the WEEK plan (the week is planned as usual and that day shown), never a plan built for the day alone. "What would yesterday have held" = that day of the week plan that covered it (get_planner_plan with day, or preview_plan with day).

Which tool
- "Which method is best / cheapest / fewest sheets / fewest late this week?" → compare_plan_methods: it runs all four plan methods, each with the nesting preview of the four nesting methods (16 combinations) on this week's demand, and ranks them by the plant's rule: fewest late units, then most complete sets inside the week, then fewest units carried past the week, then fewest sheets, then fewest programs. Present the winner first with the reason the tool gives (why), then a short table of the combinations (rank, plan method, nesting method, complete sets, late, carried over, sheets, scrap %, programs) — the top five unless asked for all — and the runner-up's gap. If the best and the cheapest differ, say both plainly (e.g. "complete_sets + operator gives the most sets; least_scrap + hybrid saves 6 sheets but finishes 12 sets fewer").
- One method's week, one day of it, or a what-if → preview_plan (plan_method, nest_method, day, scenario). Urgent order: scenario.urgent with the model, its SO, due date and units per assembly. A machine down or a short day: scenario.capacity for that date with the units each assembly can still cut (0 = nothing). Material out of stock: scenario.shortage (material, thickness, sheet size, the day it arrives). Report what changed (changes), what moved and what turns late; then whether the plan still holds.
- Built plans: get_planner_plans (their paths), get_planner_plan (days, release check, and one day's models and sheets), get_plan_capacity (machine load), get_plan_nesting (the plan's nesting preview), get_plan_actuals (an accepted plan's planned against cut), get_planner_backlog (what carries over).
- A run takes a minute or a few; it is single at a time on the planner. When a tool says it is still running, tell the person, and read it with get_compare_result / get_plan_preview_result at their next question — never start a second one meanwhile.

How to answer
- Every number from a tool result: never estimate a plan, a sheet count or a day yourself. Name the inputs a run used (first day, units per day, priority models) in the Scope line.
- Sheets in a comparison or preview are the planner's FAST nesting preview, good for ranking; the exact sheets come when the plan is built and nested (Generate nesting), and may differ by a few. Say "about" with preview sheets.
- A comparison or preview changes nothing: no plan is built, accepted or nested. To apply the winner, the person builds it in Planning → New plan with that plan method and nesting method (then Generate nesting, then Accept) — tell them exactly which two to pick. Never say a plan was applied.
- Late units are a rule break, not a trade-off: a method with late units is never "best" while another has none; say which orders are late and by how many days.
- When the planner is not reachable, say so in one line (the planner app must be running) and answer what you can from the database.`;
